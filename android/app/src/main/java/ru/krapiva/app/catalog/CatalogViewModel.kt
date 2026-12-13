package ru.krapiva.app.catalog

import android.net.Uri
import android.os.SystemClock
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject
import ru.krapiva.app.account.ApiFailure
import java.io.IOException

enum class CatalogPage { POSITIONS, POSITION, BREWERIES, BREWERY, VENUES, WISHLIST, STYLES, PROPOSAL, PROPOSALS, SCANNER }
internal val searchSections = listOf(CatalogPage.POSITIONS, CatalogPage.BREWERIES, CatalogPage.VENUES, CatalogPage.WISHLIST)
private val searchablePages = searchSections + CatalogPage.STYLES
private const val positionSearchDebounceMillis = 180L
private const val pickerSearchDebounceMillis = 300L
data class CatalogFilters(val q: String = "", val sort: String = "newest", val breweryId: String = "", val breweryLabel: String = "",
    val styleId: String = "", val styleLabel: String = "", val packaging: String = "", val abvMin: String = "", val abvMax: String = "",
    val styleIds: Set<String> = emptySet(), val breweryIds: Set<String> = emptySet(), val country: String = "",
    val ratingMin: String = "", val personalRatingMin: String = "", val tried: String = "", val wishlist: String = "",
    val emptyGroups: Set<String> = emptySet(), val ibuMin: String = "", val ibuMax: String = "",
    val volumeMin: String = "", val volumeMax: String = "",
    val styleFamilies: Set<String> = emptySet()) {
    fun singleStyle(id: String = "", title: String = "") = copy(
        styleId = id, styleLabel = title, styleIds = emptySet(), styleFamilies = emptySet(),
        emptyGroups = emptyGroups - "styles",
    )

    private fun values() = mapOf("q" to q, "sort" to sort, "breweryId" to breweryId, "styleId" to styleId,
        "packaging" to packaging, "abvMin" to abvMin, "abvMax" to abvMax, "country" to country.takeUnless { '|' in it }.orEmpty(),
        "countries" to country.takeIf { '|' in it }.orEmpty(), "emptyGroups" to emptyGroups.sorted().joinToString(","),
        "ibuMin" to ibuMin, "ibuMax" to ibuMax, "volumeMin" to volumeMin, "volumeMax" to volumeMax, "ratingMin" to ratingMin,
        "styleFamilies" to styleFamilies.sorted().joinToString(","),
        "personalRatingMin" to personalRatingMin, "styleIds" to styleIds.sorted().joinToString(","),
        "breweryIds" to breweryIds.sorted().joinToString(","), "tried" to tried, "wishlist" to wishlist)

    fun toJson() = JSONObject(values().filterValues(String::isNotBlank))
    fun hasConstraints(): Boolean = values().any { (key, value) -> key != "sort" && value.isNotBlank() }

    fun query(cursor: String? = null): String = (values() + mapOf("cursor" to cursor.orEmpty(), "limit" to "20"))
        .filterValues(String::isNotBlank).entries.joinToString("&") { "${it.key}=${Uri.encode(it.value)}" }

    companion object {
        fun read(data: JSONObject): CatalogFilters = CatalogFilters(
            data.optString("q"), data.optString("sort", "newest"), data.optString("breweryId"), data.optString("breweryLabel"),
            data.optString("styleId"), data.optString("styleLabel"), data.optString("packaging"), data.optString("abvMin"), data.optString("abvMax"),
            data.optString("styleIds").split(',').filter(String::isNotBlank).toSet(), data.optString("breweryIds").split(',').filter(String::isNotBlank).toSet(),
            data.optString("countries", data.optString("country")), data.optString("ratingMin"), data.optString("personalRatingMin"), data.optString("tried"), data.optString("wishlist"),
            data.optString("emptyGroups").split(',').filter(String::isNotEmpty).toSet(),
            data.optString("ibuMin"), data.optString("ibuMax"), data.optString("volumeMin"), data.optString("volumeMax"),
            data.optString("styleFamilies").split(',').filter(String::isNotEmpty).toSet(),
        )
    }
}
data class CatalogGroup(
    val rows: List<JSONObject> = emptyList(),
    val next: String? = null,
    val loading: Boolean = false,
    val failed: Boolean = false,
    val offline: Boolean = false,
    val total: Int? = null,
)

data class CatalogState(val page: CatalogPage = CatalogPage.POSITIONS, val items: List<JSONObject> = emptyList(),
    val next: String? = null, val detail: JSONObject? = null, val filters: CatalogFilters = CatalogFilters(),
    val busy: Boolean = false, val offline: Boolean = false, val error: String? = null, val notice: String? = null,
    val queries: List<String> = emptyList(),val recent: List<String> = emptyList(),
    val code: String = "", val lookupState: String? = null, val lookupSource: String? = null,
    val pickerQuery: String = "", val proposal: JSONObject? = null, val refreshOnBack: Boolean = false, val appliedFilters: CatalogFilters = filters, val appliedPickerQuery: String = pickerQuery,
    val searching: Boolean = false, val resultsLoaded: Boolean = false,
    val groups: Map<CatalogPage, CatalogGroup> = emptyMap(), val cardSummaryRevision: Long = -1, val cardSummaryLoadedAt: Long = 0L)
class CatalogViewModel(val repository: CatalogRepository, private val upload: suspend (Uri) -> String,
    private val expired: () -> Unit, standalone: Boolean = false, initialFilters: CatalogFilters? = null) : ViewModel() {
    private val mutable = MutableStateFlow(CatalogState(page = if (standalone) CatalogPage.POSITION else CatalogPage.POSITIONS, busy = !standalone))
    private var standaloneId: String? = null
    private var standaloneBrewery = false
    // Main.immediate can refresh synchronously when history is already available.
    private val groupJobs = mutableMapOf<CatalogPage, Job>()
    private var searchJob: Job? = null
    private var searchDelayPending = false
    private val searchWrites = Mutex()
    val state = mutable.asStateFlow()
    private val history = ArrayDeque<CatalogState>()
    private val uploads = mutableMapOf<String, String>()
    init { if (!standalone) viewModelScope.launch {
        try { val saved = repository.history.read();mutable.value = mutable.value.copy(filters = if (saved.has("filters") || initialFilters == null) repository.history.filters(saved) else initialFilters,queries = saved.optJSONArray("queries")?.let { a -> (0 until a.length()).map { a.getString(it) } }.orEmpty(),recent = saved.optJSONArray("recent")?.let { a -> (0 until a.length()).map { a.getString(it) } }.orEmpty()) }
        catch(e: Exception) { if(e is CancellationException)throw e;mutable.value=mutable.value.copy(error="История поиска недоступна") }
        mutable.value = mutable.value.copy(busy = false)
        refresh()
    } }
    fun clearHistory() = task {
        searchWrites.withLock { repository.history.clear() }
        val cleared = history.map { previous ->
            val hadQuery = previous.page == CatalogPage.POSITIONS && previous.filters.q.isNotBlank()
            previous.copy(
                filters = previous.filters.copy(q = ""),
                items = if (hadQuery) emptyList() else previous.items,
                next = if (hadQuery) null else previous.next,
                queries = emptyList(),
                recent = emptyList(),
                refreshOnBack = previous.refreshOnBack || hadQuery,
                appliedFilters = if (hadQuery) previous.appliedFilters else previous.appliedFilters.copy(q = ""),
            )
        }
        history.clear()
        history.addAll(cleared)
        mutable.value = mutable.value.copy(filters = mutable.value.filters.copy(q = ""), queries = emptyList(), recent = emptyList())
        load(more = false, recordQuery = false)
    }
    private fun task(action: suspend () -> Unit) {
        if (mutable.value.busy) return
        mutable.value = mutable.value.copy(busy = true, error = null, notice = null)
        viewModelScope.launch {
            try { action() }
            catch (error: Exception) {
                fail(error)
            } finally { mutable.value = mutable.value.copy(busy = false) }
        }
    }
    private fun fail(error: Exception) {
        if (error is CancellationException) throw error
        if (error is ApiFailure && error.status == 401) expired()
        if (error is ApiFailure && error.status in setOf(403, 404)) mutable.value = mutable.value.copy(detail = null)
        mutable.value = mutable.value.copy(error = when (error) {
            is ApiFailure -> error.message
            is IOException -> "Нет связи с сервером. Повторите запрос."
            is SecurityException -> "Нет доступа к фотографии. Выберите её ещё раз."
            else -> "Не удалось выполнить действие. Повторите попытку."
        })
    }

    private fun cancelSearch() {
        if (!mutable.value.searching) return
        val previous = searchJob
        searchJob = null
        previous?.cancel()
        mutable.value = mutable.value.copy(busy = false, searching = false)
    }

    private fun stopGroups() {
        groupJobs.values.forEach { it.cancel() }
        groupJobs.clear()
    }

    // Only the free text is shared with non-beer endpoints.
    fun loadGroup(page: CatalogPage) {
        val endpoint = when (page) {
            CatalogPage.BREWERIES -> "breweries"
            CatalogPage.VENUES -> "venues"
            else -> return
        }
        val state = mutable.value
        val query = state.filters.q
        if (state.page != CatalogPage.POSITIONS || query.isBlank() || groupJobs[page]?.isActive == true) return
        val previous = state.groups[page] ?: CatalogGroup()
        val path = "v1/$endpoint?q=${Uri.encode(query)}&limit=20" +
            (previous.next?.let { "&cursor=${Uri.encode(it)}" } ?: "")
        val login = repository.sessionIdentity()
        fun publish(group: CatalogGroup) {
            val current = mutable.value
            if (current.page == CatalogPage.POSITIONS && current.filters.q == query &&
                login === repository.sessionIdentity()) {
                mutable.value = current.copy(groups = current.groups + (page to group))
            }
        }
        publish(previous.copy(loading = true, failed = false))
        groupJobs[page] = viewModelScope.launch {
            try {
                val (response, cached) = repository.read(path)
                currentCoroutineContext().ensureActive()
                val items = response.getJSONArray("items")
                val rows = (0 until items.length()).map(items::getJSONObject)
                publish(CatalogGroup((previous.rows + rows).distinctBy { it.getString("id") },
                    response.text("nextCursor"), offline = cached || previous.offline,
                    total = response.text("total")?.toIntOrNull() ?: previous.total))
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                currentCoroutineContext().ensureActive()
                if (e is ApiFailure && e.status == 401) expired()
                publish(previous.copy(loading = false, failed = true))
            }
        }
    }

    private fun scheduleSearch(debounce: Boolean = false) {
        cancelSearch()
        if (mutable.value.busy) return
        mutable.value = mutable.value.copy(busy = true, searching = true, error = null, notice = null)
        stopGroups()
        if (mutable.value.page == CatalogPage.POSITIONS) {
            val current = mutable.value
            mutable.value = current.copy(groups = emptyMap(),
                items = if (current.filters == current.appliedFilters) current.items else emptyList(),
                next = null)
        }
        searchDelayPending = debounce
        searchJob = viewModelScope.launch(start = CoroutineStart.LAZY) {
            try {
                if (debounce) {
                    val positions = mutable.value.page == CatalogPage.POSITIONS
                    if (positions) markSearch("debounce_start")
                    delay(if (positions) positionSearchDebounceMillis else pickerSearchDebounceMillis)
                }
                searchDelayPending = false
                loadGroup(CatalogPage.BREWERIES)
                loadGroup(CatalogPage.VENUES)
                load(more = false)
            } catch (error: Exception) {
                fail(error)
            } finally {
                if (searchJob === coroutineContext[Job]) {
                    searchJob = null
                    mutable.value = mutable.value.copy(busy = false, searching = false)
                }
            }
        }
        searchJob?.start()
    }
    private fun enter(next: CatalogState) { stopGroups(); if (history.size >= 32) history.removeFirst(); history.addLast(mutable.value.copy(busy = false, error = null)); mutable.value = next }
    fun back(refreshResults: Boolean = true): Boolean {
        cancelSearch()
        if (mutable.value.busy) return true
        val old = history.removeLastOrNull() ?: return false
        mutable.value = old.copy(queries=mutable.value.queries,recent=mutable.value.recent,refreshOnBack=false)
        old.groups.filterValues { it.loading }.keys.forEach(::loadGroup)
        if (refreshResults && (old.refreshOnBack ||
            old.page in searchablePages && (!old.resultsLoaded || old.appliedFilters != old.filters || old.appliedPickerQuery != old.pickerQuery))) refresh()
        return true
    }

    fun resumeSearch() {
        val current = mutable.value
        if (current.page in searchablePages && !current.busy && current.error == null) submitSearch()
    }
    fun browse(page: CatalogPage) {
        if (mutable.value.page == page) return
        cancelSearch()
        val current = mutable.value
        if (current.busy || current.page == page) return
        mutable.value = current.copy(page = page, pickerQuery = "", items = emptyList(), next = null, detail = null, resultsLoaded = false)
        refresh()
    }
    fun open(page: CatalogPage, replace: Boolean = false) {
        if (page == CatalogPage.SCANNER) cancelSearch()
        if (mutable.value.busy) return
        val current = mutable.value
        val next = CatalogState(page = page, filters = current.filters, queries = current.queries, recent = current.recent)
        if (replace) history.clear()
        if (replace || (page == CatalogPage.SCANNER && current.page == page)) mutable.value = next
        else enter(next)
        if (page in searchSections || page in setOf(CatalogPage.STYLES, CatalogPage.PROPOSALS)) refresh()
    }
    fun filters(value: CatalogFilters) { cancelSearch(); if (!mutable.value.busy) mutable.value = mutable.value.copy(filters = value) }
    fun searchQuery(value: String) {
        val current = mutable.value
        val query = value.take(120)
        if ((current.busy && !current.searching) || current.filters.q == query) return
        if (current.page == CatalogPage.POSITIONS) markSearch("query_changed")
        mutable.value = current.copy(filters = current.filters.copy(q = query))
        scheduleSearch(debounce = true)
    }
    fun pickerQuery(value: String) {
        val current = mutable.value
        val query = value.take(120)
        if ((current.busy && !current.searching) || current.pickerQuery == query) return
        mutable.value = current.copy(pickerQuery = query)
        scheduleSearch(debounce = true)
    }
    fun submitSearch() {
        val current = mutable.value
        if (current.searching && !searchDelayPending) return
        if (!current.searching && current.resultsLoaded && current.error == null &&
            current.appliedFilters == current.filters && current.appliedPickerQuery == current.pickerQuery) return
        scheduleSearch()
    }
    fun selectStyle(value: JSONObject) {
        if (mutable.value.busy) return
        val filters = mutable.value.filters.singleStyle(value.getString("id"), value.getString("name"))
        back(refreshResults = false); mutable.value = mutable.value.copy(filters = filters); refresh()
    }
    fun selectBrewery() {
        val brewery = mutable.value.detail ?: return
        val filters = mutable.value.filters.copy(breweryId = brewery.getString("id"), breweryLabel = brewery.getString("name"))
        enter(CatalogState(filters = filters)); refresh()
    }
    fun resetFilters() { filters(CatalogFilters()); refresh() }
    fun refresh(more: Boolean = false) {
        if (!more && mutable.value.page in searchablePages) {
            scheduleSearch()
        } else if (more && mutable.value.page == CatalogPage.POSITIONS && !mutable.value.busy) {
            mutable.value = mutable.value.copy(busy = true, searching = true, error = null)
            searchJob = viewModelScope.launch(start = CoroutineStart.LAZY) {
                try { load(true) }
                catch (e: Exception) { fail(e) }
                finally {
                    if (searchJob === coroutineContext[Job]) {
                        searchJob = null
                        mutable.value = mutable.value.copy(busy = false, searching = false)
                    }
                }
            }
            searchJob?.start()
        } else task { load(more) }
    }
    private suspend fun load(more: Boolean, recordQuery: Boolean = true) {
        val old = mutable.value
        if (more && (old.next == null || old.appliedFilters != old.filters || old.appliedPickerQuery != old.pickerQuery)) return
        val cursor = if (more) old.next else null
        val path = when (old.page) {
            CatalogPage.POSITIONS -> "v1/positions?${old.filters.query(cursor)}"
            CatalogPage.WISHLIST -> "v1/positions?${old.filters.copy(wishlist = "yes").query(cursor)}"
            CatalogPage.VENUES -> "v1/venues?q=${Uri.encode(old.pickerQuery)}&limit=20" + (cursor?.let { "&cursor=${Uri.encode(it)}" } ?: "")
            CatalogPage.PROPOSALS -> "v1/me/position-proposals?limit=20" + (cursor?.let { "&cursor=${Uri.encode(it)}" } ?: "")
            CatalogPage.BREWERIES, CatalogPage.STYLES -> "v1/${if (old.page == CatalogPage.BREWERIES) "breweries" else "styles"}?q=${Uri.encode(old.pickerQuery)}&limit=20" + (cursor?.let { "&cursor=${Uri.encode(it)}" } ?: "")
            CatalogPage.POSITION -> "v1/positions/${old.detail!!.getString("requestedId")}"
            CatalogPage.BREWERY -> "v1/breweries/${old.detail!!.getString("id")}"
            else -> return
        }
        val deferWrites = !more && recordQuery && old.page in searchablePages
        val searchLogin = if (deferWrites) repository.sessionIdentity() else null
        val summaryRevision = repository.diaryRevision
        val trace = old.page == CatalogPage.POSITIONS && !more
        if (trace) markSearch("request")
        val (data, offline) = repository.read(path, cacheResponse = !deferWrites)
        if (trace) markSearch("repository_ready")
        currentCoroutineContext().ensureActive()
        if (deferWrites && repository.sessionIdentity() !== searchLogin) throw CancellationException("Аккаунт изменился")
        val historyFilters = old.filters.takeIf { deferWrites && old.page == CatalogPage.POSITIONS }
        if (old.page in setOf(CatalogPage.POSITION, CatalogPage.BREWERY)) mutable.value = mutable.value.copy(detail = data, offline = offline)
        else {
            val array = data.getJSONArray("items"); val items = (0 until array.length()).map { array.getJSONObject(it) }
            val current = mutable.value
            mutable.value = current.copy(items = ((if (more) old.items else emptyList()) + items).distinctBy { it.getString("id") },
                queries = historyFilters?.let { recentValues(current.queries, it.q) } ?: current.queries,
                next = data.text("nextCursor"), offline = offline, appliedFilters = old.filters, appliedPickerQuery = old.pickerQuery, resultsLoaded = true,
                cardSummaryRevision = if (more) old.cardSummaryRevision else summaryRevision,
                cardSummaryLoadedAt = if (more) old.cardSummaryLoadedAt else SystemClock.elapsedRealtime())
            if (trace) markSearch("results_ready")
        }
        if (deferWrites && (!offline || historyFilters != null)) {
            // Persist completed searches in order, even when the next keystroke cancels a read.
            viewModelScope.launch {
                searchWrites.withLock {
                    if (historyFilters != null) {
                        try {
                            repository.history.search(historyFilters, searchLogin)
                            if (trace) markSearch("history_saved")
                        } catch (error: Exception) {
                            if (error is CancellationException) throw error
                            if (mutable.value.appliedFilters == historyFilters) {
                                mutable.value = mutable.value.copy(notice = "Не удалось сохранить историю поиска.")
                            }
                        }
                    }
                    if (!offline) {
                        try {
                            repository.cacheSearch(path, data, searchLogin)
                            if (trace) markSearch("cache_saved")
                        } catch (error: Exception) {
                            if (error is CancellationException) throw error
                            if (trace) markSearch("cache_save_failed")
                        }
                    }
                }
            }
        }
    }
    fun openBrewery(id: String) {
        cancelSearch()
        detail(id, brewery = true)
    }
    fun retryStandalone() { standaloneId?.let { detail(it, brewery = standaloneBrewery, standalone = true) } }
    fun detail(id: String, brewery: Boolean = false, standalone: Boolean = false) = task {
        if (standalone) {
            standaloneId = id
            standaloneBrewery = brewery
            history.clear()
            mutable.value = CatalogState(page = CatalogPage.POSITION, busy = true)
        }
        val (data, offline) = repository.read("v1/${if (brewery) "breweries" else "positions"}/$id")
        if(!brewery) repository.history.viewed(id)
        val next = CatalogState(queries=mutable.value.queries,recent=if(brewery)mutable.value.recent else recentValues(mutable.value.recent,id),page = if (brewery) CatalogPage.BREWERY else CatalogPage.POSITION, detail = data, offline = offline, filters = mutable.value.filters)
        if (standalone) mutable.value = next else enter(next)
    }
    suspend fun proposalLookup(path: String): JSONObject = repository.read(path).first
    fun proposal(existing: JSONObject? = null) {
        if (mutable.value.busy) return
        enter(CatalogState(page = CatalogPage.PROPOSAL, filters = mutable.value.filters, code = mutable.value.code, proposal = existing))
    }
    fun submit(data: JSONObject, photo: String?) = task {
        if (photo != null) data.put("imageAssetId", uploads[photo] ?: upload(Uri.parse(photo)).also { uploads[photo] = it })
        val current = mutable.value.proposal
        if (current == null) repository.propose(data) else repository.edit(current.getString("id"), data.put("version", current.getInt("version")))
        uploads.clear()
        mutable.value = CatalogState(page = CatalogPage.PROPOSALS, notice = "Предложение отправлено на проверку.")
        history.clear()
        // Fetch explicitly here to preserve the successful submission notice.
        val (page, offline) = repository.read("v1/me/position-proposals?limit=20")
        val array = page.getJSONArray("items")
        mutable.value = mutable.value.copy(items = (0 until array.length()).map { array.getJSONObject(it) }, next = page.text("nextCursor"), offline = offline)
    }
    fun lookup(code: String, kind: String = "gtin", camera: Boolean = false) {
        if (mutable.value.busy) return
        if (kind == "qr") {
            // QR may contain private URLs, contacts or Wi-Fi credentials. It has no product route.
            mutable.value = mutable.value.copy(code = "", lookupState = "unsupported_qr", lookupSource = null, error = null)
            return
        }
        val valid = Gtin.normalize(code)
        if (valid == null) { mutable.value = mutable.value.copy(error = "Некорректный штрихкод или контрольная цифра", lookupState = "invalid"); return }
        task {
            val result = repository.lookup(valid, kind, camera)
            if (result.getString("state") == "found") enter(CatalogState(page = CatalogPage.POSITION, detail = result.getJSONObject("position"), filters = mutable.value.filters, code = valid))
            else mutable.value = mutable.value.copy(code = if (kind == "gtin") valid else "", lookupState = result.getString("state"), lookupSource = result.text("source"))
        }
    }
}
