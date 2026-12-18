package ru.krapiva.app.home

import android.os.SystemClock
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.account.ApiFailure

private const val latestCheckinRefreshMillis = 30_000L

class HomeViewModel(private val api: AccountApi, private val expired: () -> Unit) : ViewModel() {
    private val mutable = MutableStateFlow(HomeState())
    val state = mutable.asStateFlow()
    private var latestJob: Job? = null
    private var feedJob: Job? = null
    private var likeJob: Job? = null
    private var generation = 0
    private var latestFetchedAt: Long? = null
    private var latestDiaryRevision = -1L
    fun hide() {
        generation++;latestJob?.cancel();feedJob?.cancel();likeJob?.cancel()
        mutable.value = mutable.value.copy(feed = null, likeBusy = false, revision = mutable.value.revision + 1)
    }
    fun refresh(forceLatest: Boolean = true) {
        hide()
        val fresh = latestFetchedAt?.let { SystemClock.elapsedRealtime() - it < latestCheckinRefreshMillis } == true
        if (forceLatest || !fresh || latestDiaryRevision != api.diaryRevision) loadLatest()
        else mutable.value = mutable.value.copy(latestLoading = false)
        loadFeed()
    }

    fun retryLatest() {
        if (mutable.value.error != null && !mutable.value.latestLoading) loadLatest()
    }

    fun retryFeed() {
        if (mutable.value.socialError != null && !mutable.value.feedLoading) loadFeed()
    }

    private fun loadLatest() {
        val epoch = generation
        val diaryRevision = api.diaryRevision
        mutable.value = mutable.value.startLatest()
        latestJob = viewModelScope.launch {
            try {
                val (home, offline) = api.catalogGet("v1/me/home", cancellableRead = true)
                if (epoch != generation) return@launch
                val latest = home.getJSONObject("recent").getJSONArray("items").optJSONObject(0)
                latestFetchedAt = SystemClock.elapsedRealtime().takeUnless { offline }
                latestDiaryRevision = diaryRevision
                mutable.value = mutable.value.copy(latest = latest, latestLoading = false, offline = offline)
            } catch (error: Exception) { fail(error, false, epoch) }
        }
    }

    private fun loadFeed() {
        val epoch = generation
        mutable.value = mutable.value.startFeed()
        feedJob = viewModelScope.launch {
            try {
                val feed = api.json("v1/feed?limit=1", cancellableRead = true).getJSONArray("items").optJSONObject(0)
                if (epoch == generation) mutable.value = mutable.value.copy(feed = feed, feedLoading = false)
            } catch (error: Exception) { fail(error, true, epoch) }
        }
    }

    private fun fail(error: Throwable, social: Boolean, epoch: Int) {
        if(error is CancellationException) throw error
        if(epoch != generation) return
        if(error is ApiFailure && error.status == 401) { hide();expired();return }
        if(social) mutable.value = mutable.value.copy(feed = null, feedLoading = false, socialError = "Не удалось загрузить активность друзей. Повторите запрос.")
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
