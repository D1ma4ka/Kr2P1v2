package ru.krapiva.app

import android.content.res.Configuration
import android.graphics.Color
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
        TestEvidence.screenshot("p107-$theme-$name.png") { frame ->
            if (name != "room") return@screenshot true
            // The seeded nettle is green. Semantics can appear before SurfaceFlinger
            // presents the scene, so retain the same frame that contains the pet.
            var greenSamples = 0
            for (y in frame.height / 4 until frame.height * 4 / 5 step 6) {
                for (x in frame.width / 4 until frame.width * 3 / 4 step 6) {
                    val pixel = frame.getPixel(x, y)
                    val green = Color.green(pixel)
                    if (green > 90 && green > Color.red(pixel) + 15 && green > Color.blue(pixel) + 40) {
                        greenSamples++
                    }
                }
            }
            greenSamples >= 12
        }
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

    private fun assertRestoredUpdateData(account: AccountViewModel, data: JSONObject) {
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
    }

    @Test fun upgradedSessionAndDraft() {
        val account = root
        assertRestoredUpdateData(account, fixture)
        compose.runOnIdle { account.navigate(AccountScreen.PROFILE) }
        compose.waitUntil(20_000) {
            compose.onAllNodes(hasText("Редактировать профиль") and isEnabled()).fetchSemanticsNodes().isNotEmpty()
        }
        TestEvidence.screenshot("p131-upgraded-profile.png")
    }

    @Test fun upgradedSessionDraftAndScreenTour() {
        val account = root
        val data = fixture
        assertRestoredUpdateData(account, data)
        fun capture(name: String, matcher: SemanticsMatcher, open: () -> Unit) {
            compose.runOnIdle(open)
            compose.waitUntil(20_000) { compose.onAllNodes(matcher).fetchSemanticsNodes().isNotEmpty() }
            compose.waitForIdle()
            captureScreen(name)
        }
        // This upgrade fixture has zero checkins, positions and friends. Wait for
        // both counts that arrive separately before taking each dashboard photo.
        val loadedDashboard = hasText("0") and hasText("друзей")
        capture("home", loadedDashboard and hasAnyAncestor(hasTestTag("club-home")), account::openHome)
        capture("feed", hasText("Лента KraPiva")) { account.openSocial() }
        compose.runOnIdle { account.openFriends() }
        val searchChip = hasText("Поиск") and hasAnyAncestor(hasTestTag("social-filters"))
        compose.waitUntil(20_000) { compose.onAllNodes(searchChip and isEnabled()).fetchSemanticsNodes().size == 1 }
        compose.onNode(searchChip).performScrollTo().assertIsDisplayed().performClick()
        capture("search", hasText("Найти друзей")) {}
        capture("catalog", hasText("Пиво, пивоварни и места")) { account.navigate(AccountScreen.CATALOG) }
        capture("position", hasText("Проверено по источнику")) { account.openPosition(data.getString("position")) }
        val position = runBlocking { account.api.json("v1/positions/" + data.getString("position")) }
        capture("editor", hasText("Черновик")) { account.openDiary("new", position) }
        capture("venues", hasText("Места и карта")) { account.openVenues() }
        capture("collections", hasText("Личные подборки")) { account.openDiary("COLLECTIONS") }
        capture("profile", loadedDashboard) { account.navigate(AccountScreen.PROFILE) }
        capture("settings", hasText("Конфиденциальность")) { account.navigate(AccountScreen.SETTINGS) }
        capture("notifications", hasText("Настройки напоминаний")) { account.openDiary("NOTIFICATIONS") }
        capture("badges", hasText("Первая история")) { account.navigate(AccountScreen.BADGES) }
        capture("room", hasContentDescription("Питомец") and hasAnyAncestor(hasTestTag("kra-room"))) { account.navigate(AccountScreen.PETS) }
    }
}
