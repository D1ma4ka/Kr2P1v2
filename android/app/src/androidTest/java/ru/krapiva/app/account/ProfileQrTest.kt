package ru.krapiva.app.account

import android.app.Application
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import ru.krapiva.app.TestEvidence
import ru.krapiva.app.catalog.BarcodeDecoder
import ru.krapiva.app.designsystem.KraPivaTheme
import ru.krapiva.app.designsystem.ThemeMode

class ProfileQrTest {
    @get:Rule val compose = createComposeRule()
    private val id = "7be31555-e6f1-462f-a21a-ee824fbd3a4e"

    @Test fun generatedQrPassesExistingCameraDecoder() {
        val links = ProfileQrLinks("")
        val bitmap = profileQrBitmap(links.link(id))
        try {
            val size = bitmap.width
            val colors = IntArray(size * size)
            bitmap.getPixels(colors, 0, size, 0, 0, size, size)
            val luma = ByteArray(colors.size) { (colors[it] and 255).toByte() }
            val result = requireNotNull(BarcodeDecoder().decode(luma, size, size))
            assertEquals("qr", result.kind)
            assertEquals(id, links.target(result.code))
        } finally {
            bitmap.recycle()
        }
    }

    @Test fun profileQrRendersProfileAndActions() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val model = AccountViewModel(context.applicationContext as Application)
        val profile = JSONObject().put("userId", id).put("displayName", "Лесной гид").put("handle", "forest")
            .put("profileVisibility", "public")
        compose.setContent {
            KraPivaTheme(mode = ThemeMode.LIGHT) { ProfileQrScreen(AccountState(profile = profile), model) }
        }
        compose.waitUntil(12_000) {
            compose.onAllNodesWithContentDescription("QR-код профиля KraPiva").fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithText("@forest").assertExists()
        compose.onNodeWithText("Поделиться").assertIsEnabled()
        compose.onNodeWithText("Сканировать QR-код").assertIsEnabled()
        TestEvidence.screenshot("p108-profile-qr.png")
    }
}
