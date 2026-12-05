package ru.krapiva.app

import android.app.Application
import android.os.ParcelFileDescriptor
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import kotlinx.coroutines.runBlocking
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import ru.krapiva.app.account.AccountApp
import ru.krapiva.app.account.AccountScreen
import ru.krapiva.app.account.AccountStore
import ru.krapiva.app.account.AccountViewModel
import ru.krapiva.app.designsystem.KraPivaTheme
import ru.krapiva.app.designsystem.ThemeMode

@RunWith(AndroidJUnit4::class)
class P131EvidenceTest {
    @get:Rule val compose = createComposeRule()

    @Test fun profileSearchProposalMapAndPetWithRealAccount() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val credentials = ParcelFileDescriptor.AutoCloseInputStream(
            instrumentation.uiAutomation.executeShellCommand("cat /data/local/tmp/p131-evidence.json"),
        ).use { JSONObject(String(it.readBytes(), Charsets.UTF_8)) }
        val before = InstrumentationRegistry.getArguments().getString("p131Baseline") == "true"
        val series = if (before) "before" else "after"
        val context = instrumentation.targetContext
        AccountStore(context).use { it.clear() }
        val model = AccountViewModel(context.applicationContext as Application)
        val theme = mutableStateOf(ThemeMode.LIGHT)
        compose.setContent { KraPivaTheme(mode = theme.value) { AccountApp(model) } }
        compose.waitUntil(60_000) { !model.state.value.busy && model.state.value.screen != AccountScreen.RESTORING }
        compose.runOnIdle { model.login(credentials.getString("email"), credentials.getString("password")) }
        compose.waitUntil(90_000) { !model.state.value.busy && model.state.value.profile != null }

        runBlocking {
            if (model.api.json("v1/pets/state").optJSONObject("pet") == null) {
                model.api.json("v1/pets/adopt", "POST", JSONObject().put("definitionId", "starter_nettle").put("name", "Крапивка"))
            }
        }
        context.getSharedPreferences("places_intro", 0).edit().remove("seen").apply()
        fun navigate(screen: AccountScreen) = compose.runOnIdle { model.navigate(screen) }
        fun wait(label: String) = compose.waitUntil(60_000) { compose.onAllNodesWithText(label).fetchSemanticsNodes().isNotEmpty() }
        fun tap(label: String) {
            wait(label)
            compose.onAllNodesWithText(label)[0].performClick()
        }
        fun shot(screen: String) = TestEvidence.screenshot("p131-$series-$screen.png")
        val failures = mutableListOf<String>()
        fun capture(screen: String, execute: () -> Unit) {
            try { execute() } catch (e: Exception) { failures += "$screen: ${e.javaClass.simpleName}" }
            catch (e: AssertionError) { failures += "$screen: ${e.javaClass.simpleName}" }
        }

        capture("profile") {
            navigate(AccountScreen.PROFILE)
            wait("Редактировать профиль")
            shot("profile-light")
            compose.runOnIdle { theme.value = ThemeMode.DARK }
            shot("profile-dark")
            compose.runOnIdle { theme.value = ThemeMode.LIGHT }
            if (!before) {
                val hasDetails = hasText("Подробная статистика")
                compose.onAllNodes(hasScrollAction())[0].performScrollToNode(hasDetails)
                tap("Подробная статистика")
                wait("Всё время")
                shot("statistics")
            }
        }
        capture("catalog") {
            navigate(AccountScreen.CATALOG)
            wait("Найти")
            shot("catalog")
            if (!before) {
                tap("Пивоварни")
                wait("ZAGOVOR Brewery")
                shot("breweries")
                tap("Список желаний")
                wait("Найти")
                shot("wishlist")
                tap("Пиво")
                val search = compose.onNodeWithText("Поиск пива")
                search.performTextReplacement("P13.1 nonexistent search fixture")
                tap("Найти")
                compose.onAllNodes(hasScrollAction()).filter(hasAnyDescendant(hasText("Найти")))[0]
                    .performScrollToNode(hasText("Добавить позицию"))
                tap("Добавить позицию")
                wait("Формат подачи")
                shot("proposal")
            }
        }
        capture("map") {
            navigate(AccountScreen.VENUES)
            wait("Места и карта")
            if (!before) { wait("Места рядом"); shot("map-welcome"); tap("Выбрать город вручную"); wait("Город"); shot("map-city") }
            else shot("map")
        }
        capture("pet") {
            navigate(AccountScreen.PETS)
            wait("Крапивка")
            shot("pet-room")
            compose.onAllNodes(hasScrollAction())[0].performScrollToNode(hasText("Магазин"))
            tap("Магазин")
            wait("Лакомства")
            shot("pet-shop")
        }
        check(failures.isEmpty()) { failures.joinToString("\n") }
    }
}
