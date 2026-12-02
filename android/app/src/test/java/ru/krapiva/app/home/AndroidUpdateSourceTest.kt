package ru.krapiva.app.home

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AndroidUpdateSourceTest {
    @Test fun destinationsMatchThePublishedPackageAndRepository() {
        val app = "ru.krapiva.app"
        val release = "https://github.com/D1ma4ka/Kr2P1v2/releases/tag/p12-7"
        val store = "https://play.google.com/store/apps/details?id=$app"
        assertTrue(trustedAndroidUpdateSource(release, app))
        assertTrue(trustedAndroidUpdateSource(store, app))
        assertFalse(trustedAndroidUpdateSource(store, "$app.debug"))
        assertFalse(trustedAndroidUpdateSource("$release?token=synthetic", app))
        assertFalse(trustedAndroidUpdateSource(release.replace("D1ma4ka", "another-owner"), app))
        assertFalse(trustedAndroidUpdateSource(release.replace("https:", "http:"), app))
    }
}
