package ru.krapiva.app.home

import org.json.JSONObject

// All content comes from existing P5/P6 endpoints. Social state is memory-only.
data class HomeState(
    val latestLoading: Boolean = true, val latest: JSONObject? = null,
    val feedLoading: Boolean = true, val feed: JSONObject? = null,
    val offline: Boolean = false, val error: String? = null, val socialError: String? = null,
    val likeBusy: Boolean = false, val revision: Int = 0,
) {
    val loading: Boolean get() = latestLoading || feedLoading

    internal fun startLatest() = copy(latestLoading = true, error = null)
    internal fun startFeed() = copy(feedLoading = true, socialError = null, feed = null)
}
