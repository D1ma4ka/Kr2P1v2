package ru.krapiva.app.home

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class HomeStateTest {
    @Test fun retryDoesNotHideTheOtherSectionOrFinishItsRequest() {
        val post = JSONObject().put("id", "visible")
        val failed = HomeState(latestLoading = false, feedLoading = false, feed = post, error = "offline")
        val personal = failed.startLatest()
        assertSame(post, personal.feed)
        assertFalse(personal.feedLoading)
        assertNull(personal.error)
        assertTrue(personal.loading)

        val both = personal.copy(feed = null, socialError = "unavailable").startFeed()
        assertNull(both.socialError)
        assertTrue(both.latestLoading)
        val feedDone = both.copy(feedLoading = false)
        assertFalse(feedDone.feedLoading)
        assertTrue(feedDone.loading)
        val latestDone = both.copy(latestLoading = false, latest = post)
        assertTrue(latestDone.feedLoading)
        assertSame(post, latestDone.startFeed().latest)
        assertFalse(latestDone.copy(feedLoading = false).loading)
    }
}
