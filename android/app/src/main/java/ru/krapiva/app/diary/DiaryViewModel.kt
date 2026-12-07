package ru.krapiva.app.diary

import android.net.Uri
import androidx.core.net.toUri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.account.ApiFailure
import ru.krapiva.app.catalog.text
import java.util.UUID
import java.time.Instant
import java.time.ZoneId

fun JSONArray.objects(): List<JSONObject> = (0 until length()).map { getJSONObject(it) }
fun JSONArray.strings(): List<String> = (0 until length()).map { getString(it) }
enum class DiaryPage { HOME, DIARY, UNIQUE, WISHLIST, STATISTICS, DETAIL, EDITOR, PICK, DRAFTS, COLLECTIONS, TASTE, DISCOVERY, YEAR, NOTIFICATIONS }
data class DiaryFilters(
    val q: String = "", val styleId: String = "", val breweryId: String = "", val from: String = "", val to: String = "",
    val ratingMin: String = "", val ratingMax: String = "", val unrated: Boolean = false, val ratedOnly: Boolean = false,
    val photo: String = "", val venueId: String = "", val venue: String = "", val sort: String = "date_desc",
    val releaseId: String = "", val positionId: String = "", val fromInstant: String = "", val toInstant: String = "",
) {
    fun query(page: DiaryPage, cursor: String? = null): String {
        val params = linkedMapOf("limit" to "20", "q" to q, "styleId" to styleId, "breweryId" to breweryId)
        if (page == DiaryPage.DIARY || page == DiaryPage.UNIQUE) {
            params.putAll(mapOf(
                "from" to (if (from.isNotBlank()) DiaryDates.boundary(from, false) else fromInstant),
                "to" to (if (to.isNotBlank()) DiaryDates.boundary(to, true) else toInstant),
                "ratingMin" to (DiaryNumbers.quarters(ratingMin)?.toString() ?: ""),
                "ratingMax" to (DiaryNumbers.quarters(ratingMax)?.toString() ?: ""),
                "unrated" to if (unrated) "true" else "", "ratedOnly" to if (ratedOnly) "true" else "",
                "releaseId" to releaseId, "positionId" to positionId,
            ))
        }
        if (page == DiaryPage.DIARY) {
            params.putAll(mapOf("hasPhoto" to photo, "venueId" to venueId, "venue" to venue,
                "sort" to when (sort) { "latest", "name" -> "date_desc"; "rating" -> "rating_desc"; else -> sort }))
        } else {
            params["sort"] = when (sort) { "rating", "rating_desc", "rating_asc" -> "rating"; "latest", "date_desc", "date_asc" -> "latest"; else -> "name" }
            if (page == DiaryPage.UNIQUE) params["groupBy"] = "position"
        }
        cursor?.let { params["cursor"] = it }
        return params.filterValues { it.isNotBlank() }.entries.joinToString("&") { "${it.key}=${Uri.encode(it.value)}" }
    }
}

enum class StatisticsPeriod(val key: String, val label: String) { MONTH("month", "Месяц"), YEAR("year", "Год"), ALL("all", "Всё время") }

data class DiaryState(val page: DiaryPage = DiaryPage.HOME,val items: List<JSONObject> = emptyList(),val next: String? = null,val data: JSONObject? = null,val statistics: JSONObject? = null,val tags: List<JSONObject> = emptyList(),val filters: DiaryFilters = DiaryFilters(),val busy: Boolean = false,val offline: Boolean = false,val error: String? = null,val notice: String? = null,val editor: JSONObject? = null,val pickerQuery: String = "",val success: Boolean = false,val publishData: JSONObject? = null,val publishCandidates: List<JSONObject>? = null,
    val period: StatisticsPeriod = StatisticsPeriod.ALL, val appliedFilters: DiaryFilters = filters,
    val saveConfirmed: Boolean = false)
class DiaryViewModel(val api: AccountApi,private val upload: suspend (Uri) -> String,private val expired: () -> Unit): ViewModel() {
    private val mutable = MutableStateFlow(DiaryState())
    val state = mutable.asStateFlow()
    private var requestGeneration = 0
    private var requestJob: Job? = null
    private var lastRequest = -1
    private var loadedDiaryRevision = -1L
    private var beforeDetail: Pair<DiaryState, Long>? = null
    var editorSnapshot: JSONObject? = null
    private val draftLogin = api.sessionIdentity()
    private val draftMutex = Mutex()
    private val uploads = mutableMapOf<String,String>()
    private fun task(block: suspend () -> Unit) {
        if (mutable.value.busy) return
        val generation=++requestGeneration
        mutable.value = mutable.value.copy(busy = true,error = null,notice = null)
        requestJob = viewModelScope.launch { try { block() } catch(e: Exception) {
            if (e is CancellationException) throw e
            if (e is ApiFailure && e.status == 401) expired()
            mutable.value = mutable.value.copy(error = when(e) {
                is ApiFailure -> if(e.status == 409) "Конфликт версии или повторного запроса. Обновите запись; локальный черновик сохранён." else e.message
                is java.io.IOException -> "Нет связи. Чекин не подтверждён сервером. Сохраните черновик и повторите позже."
                is SecurityException -> "Нет доступа к выбранному фото. Выберите его ещё раз."
                is IllegalArgumentException -> e.message ?: "Проверьте поля"
                else -> "Не удалось выполнить действие. Повторите попытку."
            })
        } finally { if(generation==requestGeneration)mutable.value = mutable.value.copy(busy = false) } }
    }
    fun entry(token: Int,page: String,position: JSONObject?,venue: JSONObject?=null,filters: DiaryFilters = DiaryFilters()) {
        if (token == lastRequest) {
            if (loadedDiaryRevision != api.diaryRevision &&
                mutable.value.page in setOf(DiaryPage.HOME, DiaryPage.DIARY, DiaryPage.UNIQUE, DiaryPage.STATISTICS)) refresh()
            return
        }
        lastRequest = token
        beforeDetail = null
        if(page.startsWith("detail:")) detail(page.removePrefix("detail:"), retainList = false) else if(page == "new") new(position,venue) else open(runCatching { DiaryPage.valueOf(page) }.getOrDefault(DiaryPage.HOME), filters)
    }
    fun filters(value: DiaryFilters) { if(!mutable.value.busy) mutable.value = mutable.value.copy(filters = value) }
    fun pickerQuery(value: String) { mutable.value = mutable.value.copy(pickerQuery = value.take(120)) }
    fun open(page: DiaryPage,filters: DiaryFilters = DiaryFilters()) {
        val local = page in setOf(DiaryPage.COLLECTIONS,DiaryPage.TASTE,DiaryPage.DISCOVERY,DiaryPage.YEAR,DiaryPage.NOTIFICATIONS,DiaryPage.DRAFTS)
        if(mutable.value.busy) {
            if(local && mutable.value.page == DiaryPage.HOME) {requestGeneration++;requestJob?.cancel()} else return
        }
        beforeDetail = null
        mutable.value = DiaryState(page = page,filters = filters)
        if(!local || page==DiaryPage.DRAFTS)refresh()
    }
    fun changeStatisticsPeriod(period: StatisticsPeriod) {
        if (mutable.value.busy || mutable.value.period == period) return
        mutable.value = mutable.value.copy(period = period, statistics = null)
        refresh()
    }
    fun refresh(more: Boolean = false) = task { load(more) }
    private suspend fun load(more: Boolean = false) {
        val old = mutable.value
        if (more && (old.next == null || old.appliedFilters != old.filters)) return
        if(old.page in setOf(DiaryPage.COLLECTIONS,DiaryPage.TASTE,DiaryPage.DISCOVERY,DiaryPage.YEAR,DiaryPage.NOTIFICATIONS)) return
        if(old.page == DiaryPage.DRAFTS) { mutable.value = old.copy(items = api.drafts(draftLogin).objects()); return }
        val path = when(old.page) {
            DiaryPage.HOME -> "v1/me/home?groupBy=position"
            DiaryPage.DIARY -> "v1/checkins?${old.filters.query(old.page,if(more)old.next else null)}"
            DiaryPage.UNIQUE -> "v1/me/unique-positions?${old.filters.query(old.page,if(more)old.next else null)}"
            DiaryPage.WISHLIST -> "v1/me/wishlist?${old.filters.query(old.page,if(more)old.next else null)}"
            DiaryPage.STATISTICS -> "v1/me/statistics?groupBy=position&period=${old.period.key}&timeZone=${Uri.encode(ZoneId.systemDefault().id)}"
            DiaryPage.DETAIL -> "v1/checkins/${old.data!!.getString("id")}"
            DiaryPage.PICK -> "v1/positions?q=${Uri.encode(old.pickerQuery)}&limit=20" + (if(more)old.next?.let { "&cursor=${Uri.encode(it)}" } ?: "" else "")
            DiaryPage.EDITOR, DiaryPage.DRAFTS, DiaryPage.COLLECTIONS, DiaryPage.TASTE, DiaryPage.DISCOVERY, DiaryPage.YEAR, DiaryPage.NOTIFICATIONS -> return
        }
        val revision = api.diaryRevision
        val (data,offline) = api.catalogGet(path)
        if (!more && !offline) loadedDiaryRevision = revision
        when(old.page) {
            DiaryPage.HOME -> {
                val draftCount = runCatching { api.drafts(draftLogin).length() }.getOrDefault(0)
                mutable.value = mutable.value.copy(statistics = data.getJSONObject("statistics"),items = data.getJSONObject("recent").getJSONArray("items").objects(),offline = offline,
                    notice = draftCount.takeIf { it > 0 }?.let { "У вас $it неопубликованных чекина 🍺 · проверьте их в разделе «Черновики»" })
            }
            DiaryPage.STATISTICS -> mutable.value = mutable.value.copy(statistics = data,offline = offline)
            DiaryPage.DETAIL -> mutable.value = mutable.value.copy(data = data,offline = offline)
            else -> mutable.value = mutable.value.copy(items = ((if(more)old.items else emptyList()) + data.getJSONArray("items").objects()).distinctBy { it.optString("id") },next = data.text("nextCursor"),offline = offline,appliedFilters = old.filters)
        }
    }
    fun detail(id: String) = detail(id, retainList = true)

    private fun detail(id: String, retainList: Boolean) = task {
        val source = mutable.value
        val (data,offline) = api.catalogGet("v1/checkins/$id")
        if (retainList) beforeDetail = source.copy(busy = false) to api.diaryRevision
        mutable.value = DiaryState(page = DiaryPage.DETAIL,data = data,offline = offline)
    }
    fun backFromDetail(): Boolean {
        val (source, revision) = beforeDetail ?: return false
        if (mutable.value.busy) return true
        beforeDetail = null
        mutable.value = source
        if (revision != api.diaryRevision) refresh()
        return true
    }
    private fun blank(position: JSONObject? = null, visibility: String = CheckinVisibility.PRIVATE.value) = JSONObject().put("draftId",UUID.randomUUID().toString()).put("requestId",UUID.randomUUID().toString()).put("status","saved_offline").put("positionId",position?.optString("canonicalId",position.optString("id"))).put("positionName",position?.optString("name")).put("positionStatus",position?.text("status")).put("servingFormat",position?.text("servingFormat")).put("breweryName",position?.optString("breweryName")).put("styleName",position?.text("styleName")).put("imageAssetId",position?.text("imageAssetId")).put("body","").put("ratingQuarters",JSONObject.NULL).put("occurredAt",Instant.now().toString()).put("visibility",visibility).put("tagIds",JSONArray()).put("mediaIds",JSONArray()).put("localPhotos",JSONArray())
    fun new(position: JSONObject? = null,venue: JSONObject?=null) = task {
        val visibility = try {
            api.defaultCheckinVisibility()
        } catch (error: Exception) {
            if (error is CancellationException) throw error
            CheckinVisibility.PRIVATE
        }
        val editor = blank(position, if (position?.text("status") == "pending") "private" else visibility.value).apply {
            if (venue != null) {
                put("venueId", venue.getString("id"))
                put("venueName", venue.getString("name"))
            }
        }
        mutable.value = DiaryState(
            page = if (position == null) DiaryPage.PICK else DiaryPage.EDITOR,
            editor = editor, busy = true,
        )
        if (position == null) load() else loadTags()
    }
    fun select(position: JSONObject) {
        val previous = mutable.value.editor
        mutable.value = mutable.value.copy(page = DiaryPage.EDITOR,editor = blank(position).apply {
            for (key in listOf("venueId", "venueName", "visibility")) previous?.text(key)?.let { put(key, it) }
        },items = emptyList()); tags()
    }
    private fun tags() = task { loadTags() }

    private suspend fun loadTags() {
        val (data, _) = api.catalogGet("v1/taste-tags")
        mutable.value = mutable.value.copy(tags = data.getJSONArray("items").objects())
    }
    fun edit(data: JSONObject) {
        if(mutable.value.busy) return
        val value = JSONObject(data.toString()).put("draftId",data.optString("draftId",UUID.randomUUID().toString())).put("localPhotos",data.optJSONArray("localPhotos") ?: JSONArray())
        editorSnapshot = value
        mutable.value = DiaryState(page = DiaryPage.EDITOR,editor = value); tags()
    }
    fun saveDraft(data: JSONObject) = task {
        data.put("status","saved_offline")
        persistDraft(data); mutable.value = mutable.value.copy(notice = "Черновик сохранён на устройстве · не отправлено")
    }
    private suspend fun persistDraft(data: JSONObject) = draftMutex.withLock { api.saveDraft(data, draftLogin) }
    fun leaveEditor(action: () -> Unit) {
        if(mutable.value.busy)return
        mutable.value=mutable.value.copy(busy=true,error=null)
        viewModelScope.launch {
            try { editorSnapshot?.let { persistDraft(JSONObject(it.toString()).put("status","saved_offline")) } }
            catch(e: Exception) {
                if(e is CancellationException)throw e
                mutable.value=mutable.value.copy(error="Не удалось сохранить черновик. Освободите место и повторите попытку.")
                return@launch
            } finally { mutable.value=mutable.value.copy(busy=false) }
            action()
        }
    }
    /** Persist on each edit; leaving waits for the final snapshot and reports disk failures. */
    fun autosaveDraft(data: JSONObject) {
        data.put("status","saved_offline")
        val snapshot = JSONObject(data.toString())
        viewModelScope.launch {
            try { persistDraft(snapshot) }
            catch(e: Exception) {
                if(e is CancellationException) throw e
                mutable.value = mutable.value.copy(error = "Не удалось сохранить черновик на устройстве. Не закрывайте редактор; освободите место и повторите сохранение.")
            }
        }
    }
    fun removeDraft(id: String) = task { api.removeDraft(id, draftLogin); load() }
    fun dismissSuccess() { mutable.value = mutable.value.copy(success = false) }
    fun preparePublish(data: JSONObject) = task {
        if (data.text("id") != null) {
            publishChanges(data)
            return@task
        }
        persistDraft(JSONObject(data.toString()).put("status","saved_offline"))
        if (data.text("positionStatus") == "pending") {
            publishChanges(data)
            return@task
        }
        val name=data.text("positionName") ?: ""
        val brewery=data.text("breweryName") ?: ""
        require(name.isNotBlank() && brewery.isNotBlank()) { "Выберите позицию каталога перед публикацией" }
        val query=buildString {
            append("v1/positions/similar?name=").append(Uri.encode(name)).append("&breweryName=").append(Uri.encode(brewery))
            data.text("abv")?.let { append("&abv=").append(Uri.encode(it)) }
            data.text("packaging")?.let { append("&packaging=").append(Uri.encode(it)) }
            data.text("volumeMl")?.let { append("&volumeMl=").append(Uri.encode(it)) }
        }
        val result=api.json(query)
        val items=result.optJSONArray("items")?.objects().orEmpty()
        mutable.value=mutable.value.copy(publishData=JSONObject(data.toString()),publishCandidates=items,notice=null)
    }
    fun cancelPublishCheck() { mutable.value=mutable.value.copy(publishData=null,publishCandidates=null) }
    fun confirmPublish(candidateId: String? = null) {
        val data=mutable.value.publishData ?: return
        if (data.text("id") == null && candidateId != null) data.put("positionId", candidateId)
        mutable.value=mutable.value.copy(publishData=null,publishCandidates=null)
        task { publishChanges(data) }
    }
    private suspend fun publishChanges(data: JSONObject) {
        data.put("status","sending")
        api.saveDraft(data, draftLogin)
        try {
        val id = data.text("id")
        // Recover an acknowledged-or-lost create before applying an edited payload with its existing UUID.
        if(id == null) {
            val previous = api.json("v1/me/checkin-requests/${data.getString("requestId")}").text("checkinId")
            if(previous != null) {
                val row = api.json("v1/checkins/$previous"); api.invalidateDiary(); data.put("status","published"); api.saveDraft(data, draftLogin)
                mutable.value = DiaryState(page = DiaryPage.DETAIL,data = row,success = true,notice = "Этот запрос уже сохранён. Локальная копия оставлена в черновиках для сверки.")
                return
            }
        }
        val photos = data.optJSONArray("localPhotos") ?: JSONArray()
        val media = data.optJSONArray("mediaIds")?.strings()?.toMutableList() ?: mutableListOf()
        for(uri in photos.strings()) media.add(uploads[uri] ?: upload(uri.toUri()).also { uploads[uri] = it })
        require(media.size <= 4) { "Не более четырёх фото" }
        val body = JSONObject()
        for(key in listOf("ratingQuarters","body","occurredAt","visibility","servingFormat","venueId","venueText","tagIds")) if(data.has(key)) body.put(key,data.get(key))
        body.put("mediaIds",JSONArray(media))
        if (id == null) {
            body.put("positionId", data.getString("positionId"))
            data.optJSONArray("companionIds")?.takeIf { it.length() > 0 }?.let { body.put("companionIds", it) }
        } else body.put("version", data.getInt("version"))
        val result = api.json(if(id == null)"v1/checkins" else "v1/checkins/$id",if(id == null)"POST" else "PATCH",body,requestId = if(id == null)data.getString("requestId") else null)
        api.invalidateDiary(); api.removeDraft(data.getString("draftId"), draftLogin); uploads.clear()
        mutable.value = DiaryState(page = DiaryPage.DETAIL,data = result,success = id == null,notice = "Чекин сохранён на сервере",saveConfirmed = true)
        } catch (error: Exception) {
            if (error is CancellationException) throw error
            data.put("status","error")
            runCatching { api.saveDraft(data, draftLogin) }
            throw error
        }
    }
    fun delete() = task {
        val data = mutable.value.data ?: return@task
        api.json("v1/checkins/${data.getString("id")}","DELETE",JSONObject().put("version",data.getInt("version")))
        api.invalidateDiary(); mutable.value = DiaryState(page = DiaryPage.DIARY,busy = true,notice = "Чекин удалён"); load()
    }
}
