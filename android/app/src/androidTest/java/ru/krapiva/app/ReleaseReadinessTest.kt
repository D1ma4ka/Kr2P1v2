package ru.krapiva.app

import android.content.res.Configuration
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
import ru.krapiva.app.diary.objects
import ru.krapiva.app.offline.CollectionsRepository
import ru.krapiva.app.account.AccountScreen
import ru.krapiva.app.account.AccountViewModel

/** Uses only the isolated, synthetic P10 shop fixture. The host installs both versions. */
class ReleaseReadinessTest {
    @get:Rule val compose = createAndroidComposeRule<MainActivity>()
    private val root get() = compose.runOnIdle { ViewModelProvider(compose.activity)[AccountViewModel::class.java] }
    private val fixture get() = ParcelFileDescriptor.AutoCloseInputStream(
        InstrumentationRegistry.getInstrumentation().uiAutomation.executeShellCommand("cat /data/local/tmp/p10-fixture.json")
    ).use { JSONObject(String(it.readBytes(), Charsets.UTF_8)) }

    private fun captureScreen(name: String) {
        val theme = InstrumentationRegistry.getArguments().getString("tourTheme") ?: "light"
        val night = compose.activity.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
        assertEquals(if (theme == "dark") Configuration.UI_MODE_NIGHT_YES else Configuration.UI_MODE_NIGHT_NO, night)
        TestEvidence.screenshot("p107-$theme-$name.png")
    }

    @Test fun authEntryScreens() {
        val account = root
        compose.waitUntil(30_000) { !account.state.value.busy }
        if (account.state.value.profile != null) {
            compose.runOnIdle { account.logout() }
            compose.waitUntil(30_000) { account.state.value.profile == null && !account.state.value.busy }
        }
        for ((screen, title) in listOf(AccountScreen.LOGIN to "Вход", AccountScreen.REGISTER to "Новый аккаунт")) {
            compose.runOnIdle { account.navigate(screen) }
            compose.onNodeWithText(title).assertIsDisplayed()
            captureScreen(screen.name.lowercase())
        }
    }

    @Test fun seedPreviousInstall() {
        val account = root
        val data = fixture
        compose.waitUntil(30_000) { !account.state.value.busy }
        compose.runOnIdle { account.login(data.getString("email"), data.getString("password")) }
        compose.waitUntil(30_000) { account.state.value.profile != null && !account.state.value.busy }
        runBlocking {
            val collections = CollectionsRepository(account.api)
            collections.create("P10.6 · Мята")
            val collection = collections.all().single { it.getString("name") == "P10.6 · Мята" }
            collections.add(collection.getString("id"), data.getString("position"))
            account.api.saveDraft(JSONObject().put("draftId", "upgrade-probe").put("body", "Мята")
                .put("collectionBeforeUpdate", collection.getString("id"))
                .put("ownerBeforeUpdate", account.api.ownerId()))
        }
    }

    @Test fun upgradedSessionDraftAndScreenTour() {
        val account = root
        val data = fixture
        compose.waitUntil(30_000) { account.state.value.profile != null && !account.state.value.busy }
        runBlocking {
            val draft = account.api.drafts().objects().single { it.getString("draftId") == "upgrade-probe" }
            assertEquals(draft.getString("ownerBeforeUpdate"), account.state.value.profile!!.getString("userId"))
            assertEquals("Мята", draft.getString("body"))
            val collection = CollectionsRepository(account.api).all().single {
                it.getString("id") == draft.getString("collectionBeforeUpdate")
            }
            assertEquals(draft.getString("ownerBeforeUpdate"), collection.getString("ownerUserId"))
            assertEquals("P10.6 · Мята", collection.getString("name"))
            val members = collection.getJSONArray("members")
            assertEquals(1, members.length())
            assertEquals(data.getString("position"), members.getJSONObject(0).getString("positionId"))
        }
        fun capture(name: String, matcher: SemanticsMatcher, open: () -> Unit) {
            compose.runOnIdle(open)
            compose.waitUntil(20_000) { compose.onAllNodes(matcher).fetchSemanticsNodes().isNotEmpty() }
            compose.waitForIdle()
            captureScreen(name)
        }
        capture("home", hasTestTag("club-home"), account::openHome)
        capture("feed", hasText("Лента друзей")) { account.openSocial() }
        val searchChip = hasText("Поиск") and hasAnyAncestor(hasTestTag("social-filters"))
        compose.waitUntil(20_000) { compose.onAllNodes(searchChip and isEnabled()).fetchSemanticsNodes().size == 1 }
        compose.onNode(searchChip).performScrollTo().assertIsDisplayed().performClick()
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
