package ru.krapiva.app

import android.os.ParcelFileDescriptor
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.lifecycle.ViewModelProvider
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import ru.krapiva.app.account.AccountScreen
import ru.krapiva.app.account.AccountViewModel

/** Uses only the isolated, synthetic P10 shop fixture. The host installs both versions. */
class ReleaseReadinessTest {
    @get:Rule val compose = createAndroidComposeRule<MainActivity>()
    private val root get() = compose.runOnIdle { ViewModelProvider(compose.activity)[AccountViewModel::class.java] }
    private val fixture get() = ParcelFileDescriptor.AutoCloseInputStream(
        InstrumentationRegistry.getInstrumentation().uiAutomation.executeShellCommand("cat /data/local/tmp/p10-fixture.json")
    ).use { JSONObject(String(it.readBytes(), Charsets.UTF_8)) }

    @Test fun authEntryScreens() {
        val account = root
        compose.waitUntil(30_000) { !account.state.value.busy }
        for ((screen, title) in listOf(AccountScreen.LOGIN to "Вход", AccountScreen.REGISTER to "Новый аккаунт")) {
            compose.runOnIdle { account.navigate(screen) }
            compose.onNodeWithText(title).assertIsDisplayed()
            TestEvidence.screenshot("p107-${screen.name.lowercase()}.png")
        }
    }

    @Test fun seedPreviousInstall() {
        val account = root
        val data = fixture
        compose.waitUntil(30_000) { !account.state.value.busy }
        compose.runOnIdle { account.login(data.getString("email"), data.getString("password")) }
        compose.waitUntil(30_000) { account.state.value.profile != null && !account.state.value.busy }
        runBlocking {
            account.api.saveDraft(JSONObject().put("draftId", "upgrade-probe").put("body", "Мята")
                .put("ownerBeforeUpdate", account.api.ownerId()))
        }
    }

    @Test fun upgradedSessionDraftAndScreenTour() {
        val account = root
        val data = fixture
        compose.waitUntil(30_000) { account.state.value.profile != null && !account.state.value.busy }
        runBlocking {
            val draft = account.api.drafts().getJSONObject(0)
            assertEquals(draft.getString("ownerBeforeUpdate"), account.state.value.profile!!.getString("userId"))
            assertEquals("Мята", draft.getString("body"))
            account.api.removeDraft("upgrade-probe")
        }
        fun capture(name: String, matcher: SemanticsMatcher, open: () -> Unit) {
            compose.runOnIdle(open)
            compose.waitUntil(20_000) { compose.onAllNodes(matcher).fetchSemanticsNodes().isNotEmpty() }
            compose.waitForIdle()
            TestEvidence.screenshot("p107-$name.png")
        }
        capture("home", hasTestTag("club-home"), account::openHome)
        capture("feed", hasText("Лента друзей")) { account.openSocial() }
        compose.onNode(hasText("Поиск") and hasClickAction()).performClick()
        capture("search", hasText("Найти друзей")) {}
        capture("catalog", hasText("Поиск пива")) { account.navigate(AccountScreen.CATALOG) }
        capture("position", hasText("Проверено по источнику")) { account.openPosition(data.getString("position")) }
        val position = runBlocking { account.api.json("v1/positions/" + data.getString("position")) }
        capture("editor", hasText("Черновик")) { account.openDiary("new", position) }
        capture("venues", hasText("Места и карта")) { account.openVenues() }
        capture("collections", hasText("Личные подборки")) { account.openDiary("COLLECTIONS") }
        capture("profile", hasText("Редактировать профиль")) { account.navigate(AccountScreen.PROFILE) }
        capture("settings", hasText("Конфиденциальность")) { account.navigate(AccountScreen.SETTINGS) }
        capture("notifications", hasText("Настройки напоминаний")) { account.openDiary("NOTIFICATIONS") }
        capture("badges", hasTestTag("badges-list")) { account.navigate(AccountScreen.BADGES) }
        capture("room", hasTestTag("kra-room")) { account.navigate(AccountScreen.PETS) }
    }
}
