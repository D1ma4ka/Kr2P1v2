package ru.krapiva.app.home

import android.os.SystemClock
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.account.ApiFailure

private const val latestCheckinRefreshMillis = 30_000L

// All content comes from existing P5/P6 endpoints. Social state is memory-only.
data class HomeState(
    val loading: Boolean = true, val latestLoading: Boolean = true, val latest: JSONObject? = null,
    val feed: JSONObject? = null,
    val offline: Boolean = false, val error: String? = null, val socialError: String? = null,
    val likeBusy: Boolean = false, val revision: Int = 0,
)
class HomeViewModel(private val api: AccountApi, private val expired: () -> Unit) : ViewModel() {
    private val mutable = MutableStateFlow(HomeState())
    val state = mutable.asStateFlow()
    private var refreshJob: Job? = null
    private var likeJob: Job? = null
    private var generation = 0
    private var latestFetchedAt: Long? = null
    private var latestDiaryRevision = -1L
    fun hide() {
        generation++;refreshJob?.cancel();likeJob?.cancel()
        mutable.value = mutable.value.copy(feed = null, likeBusy = false, revision = mutable.value.revision + 1)
    }
    fun refresh(forceLatest: Boolean = true) {
        hide()
        val epoch = generation
        val diaryRevision = api.diaryRevision
        val fresh = latestFetchedAt?.let { SystemClock.elapsedRealtime() - it < latestCheckinRefreshMillis } == true
        val loadLatest = forceLatest || !fresh || latestDiaryRevision != diaryRevision
        mutable.value = mutable.value.copy(loading = true, latestLoading = loadLatest, error = null, socialError = null)
        refreshJob = viewModelScope.launch {
            supervisorScope {
                val personal = if (loadLatest) async { runCatching {
                    val (home, offline) = api.catalogGet("v1/me/home", cancellableRead = true)
                    if (epoch == generation) {
                        latestFetchedAt = SystemClock.elapsedRealtime().takeUnless { offline }
                        latestDiaryRevision = diaryRevision
                        mutable.value = mutable.value.copy(
                            latest = home.getJSONObject("recent").getJSONArray("items").optJSONObject(0),
                            latestLoading = false,
                            offline = offline,
                        )
                    }
                }.onFailure { fail(it,false,epoch) } }
                else null
                val social = async { runCatching {
                    val feed = api.json("v1/feed?limit=1", cancellableRead = true).getJSONArray("items").optJSONObject(0)
                    if(epoch == generation) mutable.value = mutable.value.copy(feed = feed)
                }.onFailure { fail(it,true,epoch) } }
                personal?.await()
                social.await()
            }
            if(epoch == generation) mutable.value = mutable.value.copy(loading = false)
        }
    }
    private fun fail(error: Throwable, social: Boolean, epoch: Int) {
        if(error is CancellationException) throw error
        if(epoch != generation) return
        if(error is ApiFailure && error.status == 401) { hide();expired();return }
        if(social) mutable.value = mutable.value.copy(feed = null,socialError = "Не удалось загрузить активность друзей. Повторите запрос.")
        else {
            latestFetchedAt = null
            mutable.value = mutable.value.copy(
                latest = null,
                latestLoading = false,
                offline = false,
                error = "Не удалось загрузить ваши записи. Проверьте соединение.",
            )
        }
    }
    fun like() {
        val post = mutable.value.feed ?: return
        if(mutable.value.likeBusy) return
        val epoch = generation
        mutable.value = mutable.value.copy(likeBusy = true)
        likeJob = viewModelScope.launch {
            try {
                val result = api.json("v1/social/checkins/${post.getString("id")}/like", if(post.getBoolean("liked")) "DELETE" else "PUT")
                if(epoch == generation) mutable.value = mutable.value.copy(feed = result)
            } catch(error: Exception) { fail(error,true,epoch) }
            finally { if(epoch == generation) mutable.value = mutable.value.copy(likeBusy = false) }
        }
    }
}
