package ru.krapiva.app.account

import org.junit.Assert.*
import org.junit.Test

class ProfileQrLinksTest {
    private val id = "7be31555-e6f1-462f-a21a-ee824fbd3a4e"
    private val local = ProfileQrLinks("")
    private val web = ProfileQrLinks("profile.example.invalid")

    @Test fun oldQrCodesRemainValidWhenHttpsIsConfigured() {
        assertEquals("krapiva://profiles/$id", local.link(id))
        assertEquals("https://profile.example.invalid/profiles/$id", web.link(id))
        assertEquals(id, local.target(local.link(id)))
        assertEquals(id, web.target(local.link(id)))
        assertEquals(id, web.target(web.link(id)))
        assertNull(local.target(web.link(id)))
    }

    @Test fun malformedOrUntrustedLinksDoNotRoute() {
        for (raw in listOf(
            "", id, "https://elsewhere.example.invalid/profiles/$id", "http://profile.example.invalid/profiles/$id",
            "https://profile.example.invalid@elsewhere.example.invalid/profiles/$id",
            "https://user@profile.example.invalid/profiles/$id", "https://profile.example.invalid:443/profiles/$id",
            "krapiva://profiles/$id/extra", "krapiva://profiles/%2f$id", "krapiva://profiles/$id?x=1",
            "krapiva://profiles/$id#frag", "krapiva://profiles/invalid", "krapiva://profiles", "krapiva:profiles/$id",
        )) assertNull(raw, web.target(raw))
    }
}
