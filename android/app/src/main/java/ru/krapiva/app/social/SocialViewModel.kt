package ru.krapiva.app.social

import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.account.ApiFailure
import ru.krapiva.app.catalog.text
import ru.krapiva.app.diary.objects
import java.util.UUID

enum class FeedScope(val wire: String, val label: String) {
    ALL("all", "Все"), FRIENDS("friends", "Друзья"), SUBSCRIPTIONS("subscriptions", "Подписки"),
    BREWERIES("breweries", "Пивоварни")
}
enum class SocialPage { FEED, SEARCH, FRIENDS, REQUESTS, BLOCKS, PROFILE, DETAIL, TASTE }
data class SocialState(
    val page: SocialPage = SocialPage.FEED, val target: String? = null,
    val items: List<JSONObject> = emptyList(), val next: String? = null,
    val data: JSONObject? = null, val statistics: JSONObject? = null, val relationship: JSONObject? = null,
    val taste: JSONObject? = null, val tasteError: Boolean = false,
    val feedScope: FeedScope = FeedScope.ALL, val query: String = "", val busy: Boolean = false, val error: String? = null,
    val comment: String = "", val pendingComment: Boolean = false, val revision: Int = 0,
    val feedSize: Int = 0,
)
class SocialViewModel(val api: AccountApi, private val expired: () -> Unit): ViewModel() {
    private val mutable = MutableStateFlow(SocialState())
    val state = mutable.asStateFlow()
    private var job: Job? = null
    private var readingPeople = false
    private var generation = 0
    private var lastRequest: Int? = null
    // Keep route context only. Each return revalidates the visible content with the API.
    private val history = ArrayDeque<SocialState>()
    fun entry(request: Int, target: String?, initialPage: SocialPage = SocialPage.FEED) {
        if(lastRequest == request) { restore();return }
        lastRequest = request
        history.clear()
        show(if (target == null || initialPage == SocialPage.PROFILE) initialPage else SocialPage.DETAIL, target)
    }
    private var commentId = UUID.randomUUID().toString()
    private var invitation: Pair<String,String>? = null
    private fun SocialState.withoutContent() = copy(items = emptyList(), next = null, data = null,
        statistics = null, relationship = null, taste = null, tasteError = false, revision = revision + 1)
    private fun clearContent() { mutable.value = mutable.value.withoutContent() }
    fun hide() { generation++;job?.cancel();clearContent();mutable.value = mutable.value.copy(busy = false) }
    private fun task(peopleRead: Boolean = false, block: suspend () -> Unit) {
        if(mutable.value.busy) return
        readingPeople = peopleRead
        val epoch = generation
        mutable.value = mutable.value.copy(busy = true,error = null)
        job = viewModelScope.launch {
            try { block() }
            catch(e: Exception) {
                if(e is CancellationException) throw e
                if(epoch == generation) {
                    if(e is ApiFailure && e.code == "FEATURE_UNAVAILABLE") {
                        mutable.value = mutable.value.copy(pendingComment = false)
                    } else clearContent()
                    mutable.value = mutable.value.copy(error = when(e) {
                        is ApiFailure -> if(e.status == 404) "Запись или профиль недоступны. Возможно, изменились настройки приватности." else if(e.status == 409) "Состояние изменилось. Обновите страницу и проверьте заявку или комментарий." else e.message
                        is java.io.IOException -> "Нет связи. Социальные данные требуют сети. Действие не подтверждено — повторите запрос."
                        else -> "Не удалось загрузить данные. Повторите попытку."
                    })
                    if(e is ApiFailure && e.status == 401) expired()
                }
            } finally { if(epoch == generation) mutable.value = mutable.value.copy(busy = false) }
        }
    }
    fun open(page: SocialPage,target: String? = null) {
        val current = mutable.value
        if (current.busy && !readingPeople || current.page == page && current.target == target) return
        if (page in setOf(SocialPage.DETAIL, SocialPage.PROFILE, SocialPage.TASTE)) {
            if (history.size >= 16) history.removeFirst()
            history.addLast(current.withoutContent().copy(comment = "", pendingComment = false, error = null))
        } else history.clear()
        show(page, target)
    }

    private fun show(page: SocialPage, target: String?) {
        hide();commentId = UUID.randomUUID().toString();invitation = null
        mutable.value = SocialState(page = page, target = target, revision = mutable.value.revision, feedScope = mutable.value.feedScope)
        refresh()
    }

    fun back(): Boolean {
        val source = history.removeLastOrNull() ?: return false
        hide()
        commentId = UUID.randomUUID().toString()
        invitation = null
        mutable.value = source.copy(revision = mutable.value.revision)
        restore()
        return true
    }

    fun leaveTaste() {
        if (back()) return
        val friend = mutable.value.target
        show(SocialPage.PROFILE, friend)
    }

    fun selectFeed(scope: FeedScope) {
        if (mutable.value.busy || mutable.value.feedScope == scope) return
        mutable.value = mutable.value.copy(feedScope = scope, feedSize = 0)
        restore()
    }
    private fun term(value: String) = value.trim().removePrefix("@").trimStart()
        .replace(Regex("\\s+"), " ").lowercase()

    fun query(value: String) {
        val old = mutable.value
        if (old.page != SocialPage.SEARCH) return
        val input = value.take(80)
        val normalized = term(input)
        mutable.value = old.copy(query = input)
        if (normalized == term(old.query)) return
        // A pending write must finish. It will reload the latest text after the server acknowledges it.
        if (old.busy && !readingPeople) return
        hide()
        task(peopleRead = true) {
            if (normalized.length >= 2) delay(300)
            load()
        }
    }
    fun comment(value: String) { if(!mutable.value.busy && !mutable.value.pendingComment) mutable.value = mutable.value.copy(comment = value.take(2000)) }
    fun refresh(more: Boolean = false) = task(peopleRead = mutable.value.page == SocialPage.SEARCH) { load(if(more)mutable.value.next else null) }
    fun restore() = task(peopleRead = mutable.value.page == SocialPage.SEARCH) { load(feedSize = mutable.value.feedSize) }

    private suspend fun load(cursor: String? = null, feedSize: Int = 0) {
        val old = mutable.value
        if (old.page == SocialPage.SEARCH) readingPeople = true
        if (cursor == null) clearContent()
        if (old.page == SocialPage.FEED) {
            loadFeed(old, cursor, feedSize)
            return
        }
        val params = "limit=20" + (cursor?.let { "&cursor=${Uri.encode(it)}" } ?: "")
        val path = when(old.page) {
            SocialPage.SEARCH -> when (val input = term(old.query)) {
                "" -> "v1/users?$params"
                else -> if (input.length >= 2) "v1/users?$params&q=${Uri.encode(input)}" else null
            }
            SocialPage.FRIENDS -> "v1/friends?$params"
            SocialPage.BLOCKS -> "v1/me/blocks?$params"
            SocialPage.REQUESTS -> "v1/friend-requests?$params"
            SocialPage.PROFILE -> "v1/users/${old.target}/checkins?$params"
            SocialPage.DETAIL -> "v1/social/checkins/${old.target}/comments?$params"
            SocialPage.FEED, SocialPage.TASTE -> null
        }
        var data: JSONObject? = null;var stats: JSONObject? = null;var relationship: JSONObject? = null
        if(old.page == SocialPage.PROFILE) {
            data = api.json("v1/users/${old.target}")
            stats = api.json("v1/users/${old.target}/statistics")
            relationship = api.json("v1/users/${old.target}/relationship")
        }
        if(old.page == SocialPage.DETAIL) data = api.json("v1/social/checkins/${old.target}")
        val result = path?.let { api.json(it, cancellableRead = old.page == SocialPage.SEARCH) }
        val items = result?.getJSONArray("items")?.objects().orEmpty()
        var taste: JSONObject? = null
        var tasteError = false
        if (old.page == SocialPage.TASTE || relationship?.optBoolean("friends") == true) {
            try {
                taste = api.json("v1/users/${old.target}/taste-compatibility")
            } catch (error: ApiFailure) {
                if (error.status == 401) throw error
                tasteError = error.status != 404 && error.code != "FEATURE_UNAVAILABLE"
            } catch (_: java.io.IOException) {
                tasteError = true
            }
        }
        currentCoroutineContext().ensureActive()
        mutable.value = mutable.value.copy(data = data, statistics = stats, relationship = relationship,
            items = if (cursor == null) items else (old.items + items).distinctBy { it.optString("id", it.optString("userId")) },
            next = result?.text("nextCursor"), taste = taste, tasteError = tasteError)
    }

    private suspend fun loadFeed(old: SocialState, cursor: String?, feedSize: Int) {
        val items = if (cursor == null) mutableListOf() else old.items.toMutableList()
        var next = cursor
        var remaining = feedSize.coerceAtLeast(20)
        do {
            val limit = remaining.coerceAtMost(50)
            val after = next?.let { "&cursor=${Uri.encode(it)}" }.orEmpty()
            val page = api.json("v1/feed/activity?limit=$limit&scope=${old.feedScope.wire}$after")
            val rows = page.getJSONArray("items").objects()
            items += rows.mapNotNull { it.optJSONObject("checkin") ?: it.optJSONObject("publication") }
            remaining -= rows.size
            next = page.text("nextCursor")
        } while (rows.isNotEmpty() && remaining > 0 && next != null)
        val distinct = items.distinctBy { it.optString("id") }
        kotlinx.coroutines.currentCoroutineContext().ensureActive()
        mutable.value = mutable.value.copy(items = distinct, next = next, feedSize = distinct.size)
    }
    fun invite() = mutable.value.target?.let { invite(it) } ?: Unit
    fun invite(target: String) = task {
        val id = invitation?.takeIf { it.first == target }?.second ?: UUID.randomUUID().toString().also { invitation = target to it }
        api.json("v1/friend-requests/$id","PUT",JSONObject().put("userId",target));invitation = null;load()
    }
    fun decide(id: String,decision: String) = task { api.json("v1/friend-requests/$id/decision","PUT",JSONObject().put("status",decision));load() }
    fun setBlock(userId: String, blocked: Boolean) = task {
        api.json("v1/me/blocks/$userId", if (blocked) "PUT" else "DELETE")
        if (mutable.value.page == SocialPage.PROFILE) {
            mutable.value = SocialState(page = SocialPage.BLOCKS, busy = true, revision = mutable.value.revision + 1)
        }
        load()
    }
    fun removeFriend(id: String) = task { api.json("v1/friends/$id","DELETE");load() }
    fun react(id: String, type: String?) = task {
        val updated = if (type == null) api.json("v1/social/checkins/$id/reaction", "DELETE")
            else api.json("v1/social/checkins/$id/reaction", "PUT", JSONObject().put("type", type))
        val current = mutable.value
        if (current.page == SocialPage.DETAIL && current.target == id) {
            mutable.value = current.copy(data = updated)
        } else {
            mutable.value = current.copy(items = current.items.map {
                if (!it.has("organizationId") && it.optString("id") == id) updated else it
            })
        }
    }
    fun sendComment() = task {
        val old = mutable.value
        if(old.comment.isBlank()) return@task
        mutable.value = old.copy(pendingComment = true)
        api.json("v1/social/checkins/${old.target}/comments/$commentId","PUT",JSONObject().put("body",old.comment))
        commentId = UUID.randomUUID().toString()
        mutable.value = mutable.value.copy(comment = "",pendingComment = false);load()
    }
    fun removeComment(id: String) = task { api.json("v1/social/checkins/${mutable.value.target}/comments/$id","DELETE");load() }
}
