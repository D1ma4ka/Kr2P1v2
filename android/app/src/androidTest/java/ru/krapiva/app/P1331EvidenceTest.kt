package ru.krapiva.app

import android.app.Application
import android.os.SystemClock
import androidx.activity.ComponentActivity
import androidx.compose.material3.Surface
import androidx.compose.runtime.*
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import ru.krapiva.app.account.*
import ru.krapiva.app.designsystem.KraPivaTheme
import ru.krapiva.app.designsystem.ThemeMode
import ru.krapiva.app.menu.BarMenuScreen
import ru.krapiva.app.places.Coordinates
import ru.krapiva.app.places.DiscoveryCity

/** Opt in on a fresh QA installation connected to the isolated smart-bar-stand only. */
@RunWith(AndroidJUnit4::class)
class P1331EvidenceTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    @Test fun socialProfileAndFilters() {
        val args = InstrumentationRegistry.getArguments()
        assumeTrue(args.getString("p1331Visual") == "true" && BuildConfig.DEBUG)
        check(BuildConfig.API_BASE_URL in setOf("http://10.0.2.2:53000/", "http://127.0.0.1:53000/"))
        val only = args.getString("part")
        fun include(part: String) = only == null || part == only
        require(only == null || only in setOf("profile", "social", "catalog", "menu", "map"))
        val theme = if (args.getString("dark") == "true") ThemeMode.DARK else ThemeMode.LIGHT
        val root = AccountViewModel(compose.activity.applicationContext as Application)
        val menu = mutableStateOf<Pair<String, String>?>(null)
        compose.setContent {
            KraPivaTheme(mode = theme) {
                val venue = menu.value
                if (venue == null) AccountApp(root)
                else Surface {
                    BarMenuScreen(root.api, venue.first, venue.second, {}, { menu.value = null }, {}, {})
                }
            }
        }
        fun waitFor(label: String) {
            compose.waitUntil(90_000) { compose.onAllNodesWithText(label).fetchSemanticsNodes().isNotEmpty() }
        }
        fun tap(label: String) {
            waitFor(label)
            val matches = compose.onAllNodesWithText(label)
            val node = matches[matches.fetchSemanticsNodes().lastIndex]
            if (!node.isDisplayed()) node.performScrollTo()
            node.assertIsEnabled().performClick()
        }
        fun shot(screen: String) {
            compose.waitForIdle()
            SystemClock.sleep(450)
            TestEvidence.screenshot("p1331-${theme.name.lowercase()}-$screen.png")
        }
        compose.waitUntil(90_000) { !root.state.value.busy && root.state.value.screen != AccountScreen.RESTORING }
        if (root.state.value.profile == null) {
            compose.runOnIdle { root.navigate(AccountScreen.LOGIN) }
            waitFor("Забыли пароль?")
            compose.onNodeWithText("Подтвердить почту").assertDoesNotExist()
            shot("login")
            compose.runOnIdle { root.login("beta@example.invalid", "Isolated Smart Bar QA!") }
            compose.waitUntil(90_000) { !root.state.value.busy }
            checkNotNull(root.state.value.profile) { "Isolated account login failed. Check the stand and adb reverse." }
        }
        check(root.state.value.profile?.optString("displayName")?.startsWith("Synthetic") == true)
        val owner = checkNotNull(root.api.ownerId())
        val later = runBlocking { root.api.localDocument(HANDLE_PROMPT, owner).optBoolean("dismissed") }
        if (args.getString("expectDismissed") == "true") check(later)
        if (!later && root.state.value.profile!!.isNull("handle")) {
            waitFor("Твой никнейм")
            tap("Позже")
            compose.waitUntil(60_000) { compose.onAllNodesWithText("Твой никнейм").fetchSemanticsNodes().isEmpty() }
            check(runBlocking { root.api.localDocument(HANDLE_PROMPT, owner).optBoolean("dismissed") })
        }
        compose.runOnIdle {
            root.selectDiscoveryCity(DiscoveryCity("QA", Coordinates(55.7, 37.6)))
        }
        if (include("profile")) {
            compose.runOnIdle { root.openHome() }
            compose.waitForIdle()
            if (compose.onAllNodesWithText("Пропустить").fetchSemanticsNodes().isNotEmpty()) tap("Пропустить")
            waitFor("Места рядом")
            compose.onNodeWithText("Твой никнейм").assertDoesNotExist()
            shot("home")
            compose.onNodeWithTag("nav-PROFILE").assertIsEnabled().performClick()
            waitFor("Редактировать профиль")
            compose.onNodeWithContentDescription("Мой QR-код").assertIsDisplayed()
            shot("profile")
            compose.onNodeWithContentDescription("Мой QR-код").performClick()
            waitFor("Сканировать QR-код")
            compose.waitUntil(60_000) {
                compose.onAllNodesWithContentDescription("QR-код профиля KraPiva").fetchSemanticsNodes().isNotEmpty()
            }
            shot("qr")
            // Leave QR through the UI before scrolling the profile. Replacing the whole
            // screen from runOnIdle can race a pending measurement on software devices.
            tap("Назад")
            waitFor("Редактировать профиль")
            compose.onNodeWithContentDescription("QR-код профиля KraPiva").assertDoesNotExist()
            compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText("Подробнее"))
            tap("Подробнее")
            waitFor("Распределение оценок")
            shot("statistics")
            compose.onNodeWithText("Чекины по месяцам").performScrollTo()
            shot("styles-chart")
            compose.onNodeWithText("Чекины по месяцам").performScrollTo()
            compose.onAllNodesWithText("Пивоварни · уникальные позиции").fetchSemanticsNodes().firstOrNull()?.let {
                compose.onNodeWithText("Пивоварни · уникальные позиции").performScrollTo()
                shot("months")
            }
        }
        if (include("social")) {
            compose.runOnIdle { root.openFriends() }
            waitFor("Мои друзья")
            val peopleSearch = hasText("Поиск") and hasAnyAncestor(hasTestTag("social-filters"))
            compose.waitUntil(60_000) { compose.onAllNodes(peopleSearch and isEnabled()).fetchSemanticsNodes().isNotEmpty() }
            compose.onNodeWithContentDescription("Обновить").assertExists()
            shot("friends")
            compose.onNode(peopleSearch).performClick()
            waitFor("Имя пользователя")
            shot("people")
            compose.onNode(hasSetTextAction()).performClick().performTextInput("Syn")
            shot("people-input")
            compose.runOnIdle { root.openFeedTab() }
            waitFor("Лента KraPiva")
            waitFor("Пивоварни")
            compose.onNodeWithTag("social-filters").assertDoesNotExist()
            shot("feed")
        }
        if (include("catalog")) {
            compose.runOnIdle { root.navigate(AccountScreen.CATALOG) }
            tap("Фильтры")
            waitFor("Показать результаты")
            shot("catalog")
            compose.onNode(hasText("Стили") and hasAnyAncestor(isDialog())).performClick()
            waitFor("Снять всё")
            waitFor("Позиций · 51")
            shot("styles")
            tap("Снять всё")
            tap("Сохранить")
            waitFor("Ничего")
            compose.onNode(hasText("Сортировка") and hasAnyAncestor(isDialog())).performScrollTo().performClick()
            waitFor("Название А–Я")
            shot("sort")
            compose.onNode(hasText("Назад") and hasAnyAncestor(isDialog())).performClick()
            tap("Закрыть")
        }
        if (include("menu")) {
            val venue = runBlocking { root.api.json("v1/venues?city=QA").getJSONArray("items").getJSONObject(0) }
            compose.runOnIdle { menu.value = venue.getString("id") to venue.getString("name") }
            // Allow the first menu frame and the asynchronous advisor to settle on software emulators.
            if (only == "menu") SystemClock.sleep(4_000)
            waitFor("Мои фильтры")
            shot("menu")
            tap("Фильтры")
            waitFor("Очистить")
            shot("menu-filters")
        }
        if (include("map")) {
            compose.runOnIdle {
                menu.value = null
                root.openVenues()
            }
            waitFor("Места и карта")
            shot("map-fallback")
        }
    }
}
