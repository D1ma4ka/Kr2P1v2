package ru.krapiva.app

import android.Manifest
import android.app.Application
import android.graphics.Color
import android.os.ParcelFileDescriptor
import androidx.activity.ComponentActivity
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import org.json.JSONObject
import kotlinx.coroutines.runBlocking
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import ru.krapiva.app.account.AccountApp
import ru.krapiva.app.account.AccountScreen
import ru.krapiva.app.account.AccountStore
import ru.krapiva.app.account.AccountViewModel
import ru.krapiva.app.designsystem.KraPivaTheme
import ru.krapiva.app.designsystem.ThemeMode
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.regex.Pattern

@RunWith(AndroidJUnit4::class)
class P131EvidenceTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    @Test fun profileSearchProposalMapAndPetWithRealAccount() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val arguments = InstrumentationRegistry.getArguments()
        assumeTrue(arguments.getString("p131Visual") == "true")
        val credentials = ParcelFileDescriptor.AutoCloseInputStream(
            instrumentation.uiAutomation.executeShellCommand("cat /data/local/tmp/p131-evidence.json"),
        ).use { JSONObject(String(it.readBytes(), Charsets.UTF_8)) }
        val before = arguments.getString("p131Baseline") == "true"
        val darkWalkthrough = arguments.getString("p131Dark") == "true"
        val series = when {
            before -> "before"
            darkWalkthrough -> "after-dark"
            else -> "after"
        }
        val context = instrumentation.targetContext
        val device = UiDevice.getInstance(instrumentation)
        AccountStore(context).use { it.clear() }
        val model = AccountViewModel(context.applicationContext as Application)
        val walkthroughTheme = if (darkWalkthrough) ThemeMode.DARK else ThemeMode.LIGHT
        val theme = mutableStateOf(walkthroughTheme)
        compose.setContent { KraPivaTheme(mode = theme.value) { AccountApp(model) } }
        compose.waitUntil(60_000) { !model.state.value.busy && model.state.value.screen != AccountScreen.RESTORING }
        compose.runOnIdle { model.login(credentials.getString("email"), credentials.getString("password")) }
        compose.waitUntil(90_000) { !model.state.value.busy && model.state.value.profile != null }

        val petName = runBlocking {
            val existing = model.api.json("v1/pets/state").optJSONObject("pet")
            val pet = existing ?: model.api.json("v1/pets/adopt", "POST",
                JSONObject().put("definitionId", "starter_nettle").put("name", "Крапивка")).getJSONObject("pet")
            pet.getString("name")
        }
        context.getSharedPreferences("places_intro", 0).edit().remove("seen").apply()
        fun navigate(screen: AccountScreen) = compose.runOnIdle { model.navigate(screen) }
        fun wait(label: String) = compose.waitUntil(60_000) { compose.onAllNodesWithText(label).fetchSemanticsNodes().isNotEmpty() }
        fun tap(label: String) {
            wait(label)
            val target = compose.onAllNodesWithText(label)[0]
            if (!target.isDisplayed()) target.performScrollTo()
            target.assertIsEnabled().performClick()
        }
        fun shot(screen: String, dark: Boolean? = null) {
            compose.waitForIdle()
            // Compose can settle before the emulator has presented the next frame.
            val rendered = CountDownLatch(1)
            val decor = compose.activity.window.decorView
            decor.postOnAnimation { decor.postOnAnimation { rendered.countDown() } }
            check(rendered.await(5, TimeUnit.SECONDS)) { "Android did not render $screen" }
            TestEvidence.screenshot("p131-$series-$screen.png") { frame ->
                dark == null || (Color.luminance(frame.getPixel(frame.width * 63 / 64, frame.height / 6)) < 0.35f) == dark
            }
        }
        val failures = mutableListOf<String>()
        fun capture(screen: String, execute: () -> Unit) {
            try {
                execute()
                println("P131 PASS $screen")
            } catch (e: Exception) {
                failures += "$screen: ${e.javaClass.simpleName}: ${e.message?.lineSequence()?.firstOrNull()}"
            } catch (e: AssertionError) {
                failures += "$screen: ${e.javaClass.simpleName}: ${e.message?.lineSequence()?.firstOrNull()}"
            }
        }

        if (arguments.getString("p132Home") == "true") {
            capture("home") {
                navigate(AccountScreen.HOME)
                compose.waitUntil(60_000) {
                    compose.onAllNodesWithTag("home-new-checkin").fetchSemanticsNodes().isNotEmpty()
                }
                compose.onNodeWithTag("home-new-checkin").assertIsDisplayed()
                compose.onNodeWithTag("home-scanner").assertIsDisplayed()
                compose.onNodeWithTag("home-notifications").assertDoesNotExist()
                for (destination in listOf("HOME", "CATALOG", "COLLECTION", "FEED", "PETS", "PROFILE")) {
                    compose.onNodeWithTag("nav-$destination").assertIsDisplayed()
                }
                shot("home", dark = darkWalkthrough)
                compose.onNodeWithTag("home-notifications").assertDoesNotExist()
                compose.onNodeWithTag("home-settings").performClick()
                compose.onNodeWithText("Открыть центр уведомлений").performScrollTo().performClick()
                wait("Уведомления")
                device.pressBack()
                compose.waitUntil(15_000) { model.state.value.screen == AccountScreen.SETTINGS }
                device.pressBack()
                compose.waitUntil(15_000) { model.state.value.screen == AccountScreen.HOME }

                instrumentation.uiAutomation.grantRuntimePermission(context.packageName, Manifest.permission.CAMERA)
                compose.onNodeWithTag("home-scanner").performClick()
                wait("Сканер штрихкода")
                tap("Назад")
                compose.waitUntil(15_000) { model.state.value.screen == AccountScreen.HOME }
                compose.onNodeWithTag("nav-PROFILE").performClick()
                tap("Моё пиво")
                wait("История")
                compose.onNodeWithTag("nav-HOME").performClick()
            }
            capture("position") {
                navigate(AccountScreen.HOME)
                compose.runOnIdle { model.openPosition(credentials.getString("positionId")) }
                wait("Проверено по источнику")
                compose.onNodeWithText("Сделать чекин").assertIsDisplayed().assertIsEnabled()
                shot("position", dark = darkWalkthrough)
                tap("Назад")
                compose.waitUntil(15_000) { model.state.value.screen == AccountScreen.HOME }
            }
        }

        capture("profile") {
            navigate(AccountScreen.PROFILE)
            wait("Редактировать профиль")
            compose.onNodeWithText("Редактировать профиль").assertIsDisplayed()
            if (darkWalkthrough) {
                shot("profile", dark = true)
            } else {
                shot("profile-light", dark = false)
                compose.runOnIdle { theme.value = ThemeMode.DARK }
                shot("profile-dark", dark = true)
                compose.runOnIdle { theme.value = walkthroughTheme }
            }
            if (!before) {
                val hasDetails = hasText("Подробная статистика")
                compose.onAllNodes(hasScrollAction())[0].performScrollToNode(hasDetails)
                tap("Подробная статистика")
                wait("Всё время")
                wait("Распределение оценок")
                shot("statistics")
            } else {
                compose.runOnIdle { model.openDiary("STATISTICS") }
                wait("Стили · уникальные позиции")
                shot("statistics")
            }
        }
        if (!before) {
            capture("friends") {
                navigate(AccountScreen.PROFILE)
                wait("Друзья")
                tap("Друзья")
                wait("Мои друзья")
                shot("friends")
            }
            capture("subscriptions") {
                navigate(AccountScreen.HOME)
                compose.waitUntil(60_000) { compose.onAllNodesWithContentDescription("Главное меню").fetchSemanticsNodes().isNotEmpty() }
                compose.onNodeWithContentDescription("Главное меню").performClick()
                tap("Мои подписки")
                wait("Мои подписки")
                wait("Пивоварни")
                shot("subscriptions")
            }
        }
        capture("catalog") {
            navigate(AccountScreen.CATALOG)
            wait("Найти")
            compose.onNodeWithText("Пиво, пивоварни и места").assertIsDisplayed()
            shot("catalog")
            if (!before) {
                val results = compose.onNodeWithTag("catalog-results")
                compose.onNodeWithText("Пиво, пивоварни и места").performTextReplacement("ZAGOVOR")
                tap("Найти")
                wait("Пиво")
                results.performScrollToNode(hasText("Пивоварни", substring = true))
                compose.waitUntil(20_000) { compose.onAllNodesWithText("ZAGOVOR Brewery").fetchSemanticsNodes().isNotEmpty() }
                results.performScrollToNode(hasText("ZAGOVOR Brewery"))
                shot("breweries")
                results.performScrollToNode(hasText("Заведения", substring = true))
                fun openWishlist() {
                    compose.onNodeWithTag("nav-PROFILE").performClick()
                    tap("Моё пиво")
                    tap("Списки")
                    compose.onNodeWithTag("diary-list").performScrollToNode(hasText("Список желаний"))
                    tap("Список желаний")
                    wait("Хочу попробовать")
                }
                fun returnToSearch() {
                    compose.onNodeWithTag("nav-CATALOG").performClick()
                    results.performScrollToIndex(0)
                }
                if (arguments.getString("p132Home") == "true") {
                    val id = credentials.getString("positionId")
                    val name = runBlocking {
                        model.api.json("v1/me/wishlist/$id", "DELETE")
                        model.api.json("v1/positions/$id").getString("name")
                    }
                    val list = compose.onNodeWithTag("diary-list")
                    fun waitForCatalogResults() = compose.waitUntil(20_000) {
                        compose.onAllNodesWithTag("catalog-loading").fetchSemanticsNodes().isEmpty()
                    }
                    openWishlist()
                    wait("Список желаний пока пуст")
                    val empty = hasText("Список желаний пока пуст")
                    list.performScrollToNode(empty)
                    compose.onNode(empty).assertIsDisplayed()
                    shot("wishlist-empty", dark = darkWalkthrough)
                    returnToSearch()
                    compose.onNodeWithText("Пиво, пивоварни и места").performTextReplacement("тёмный ёж")
                    tap("Найти")
                    waitForCatalogResults()
                    results.performScrollToNode(hasText(name))
                    tap(name)
                    wait("Проверено по источнику")
                    val add = hasText("Хочу попробовать") and isEnabled()
                    compose.waitUntil(15_000) { compose.onAllNodes(add).fetchSemanticsNodes().isNotEmpty() }
                    compose.onNode(add).performScrollTo().assertIsDisplayed().performClick()
                    val remove = hasText("Убрать из списка желаний") and isEnabled()
                    compose.waitUntil(15_000) { compose.onAllNodes(remove).fetchSemanticsNodes().isNotEmpty() }
                    tap("Назад")
                    openWishlist()
                    waitForCatalogResults()
                    list.performScrollToNode(hasText(name))
                    compose.onNodeWithText(name).assertIsDisplayed()
                    val title = compose.onNodeWithText(name, useUnmergedTree = true)
                    val layout = mutableListOf<androidx.compose.ui.text.TextLayoutResult>()
                    title.performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.GetTextLayoutResult) {
                        check(it(layout))
                    }
                    check(!layout.single().hasVisualOverflow) { "A long position title must fit in the compact Wishlist card" }
                    compose.onNodeWithText("Банка", substring = true, useUnmergedTree = true).assertIsDisplayed()
                    shot("wishlist", dark = darkWalkthrough)
                    val saved = runBlocking { model.api.json("v1/me/wishlist/$id").getBoolean("wished") }
                    check(saved) { "The visible Wishlist entry must also be stored by the API" }
                } else {
                    openWishlist()
                    shot("wishlist")
                }
                returnToSearch()
                val searchField = hasText("Пиво, пивоварни и места") and isEnabled()
                compose.waitUntil(60_000) { compose.onAllNodes(searchField).fetchSemanticsNodes().isNotEmpty() }
                val search = compose.onNode(searchField)
                search.performTextReplacement("P13.1 nonexistent search fixture")
                tap("Найти")
                wait("Добавить позицию")
                compose.onAllNodes(hasScrollAction()).filter(hasAnyDescendant(hasText("Найти")))[0]
                    .performScrollToNode(hasText("Добавить позицию"))
                tap("Добавить позицию")
                wait("Формат подачи")
                shot("proposal")
            } else {
                val list = compose.onNode(hasScrollToIndexAction())
                compose.onNodeWithText("Пиво, пивоварни и места").performTextReplacement("P13.1 nonexistent search fixture")
                tap("Найти")
                list.performScrollToNode(hasText("Ничего не найдено"))
                list.performScrollToNode(hasText("Предложить позицию"))
                tap("Предложить позицию")
                wait("Упаковка")
                shot("proposal")
                compose.runOnIdle { model.openDiary("WISHLIST") }
                wait("Хочу попробовать")
                shot("wishlist")
            }
        }
        capture("map") {
            navigate(AccountScreen.VENUES)
            wait("Места и карта")
            if (!before) {
                wait("Места рядом")
                shot("map-welcome")
                val denial = By.res(Pattern.compile(".*:id/permission_deny_button"))
                check(!device.hasObject(denial)) { "Location permission appeared before a user action" }
                tap("Показать места рядом")
                compose.waitForIdle()
                checkNotNull(device.wait(Until.findObject(denial), 15_000)) { "Android location permission dialog did not open" }.click()
                wait("Город")
                shot("map-city")
                compose.onNodeWithText("Введите город вручную").performTextReplacement("Москва")
                tap("Выбрать")
                tap("Список")
                wait("Открыть место")
                val openVenue = hasText("Открыть место")
                compose.onNode(hasScrollToIndexAction()).performScrollToNode(openVenue)
                shot("map-list")
                tap("Открыть место")
                wait("События заведения")
                shot("venue")
            }
            else shot("map")
        }
        capture("pet") {
            navigate(AccountScreen.PETS)
            wait(petName)
            shot("pet-room")
            compose.onAllNodes(hasScrollAction())[0].performScrollToNode(hasText("Магазин"))
            tap("Магазин")
            wait("Лакомства")
            shot("pet-shop")
            if (!before) {
                tap("В комнату")
                tap("Гардероб")
                wait("Гардероб")
                shot("pet-wardrobe")
                tap("В комнату")
                tap("Партнёрские награды")
                wait("Код события")
                shot("pet-rewards")
                tap("В комнату")
                tap("Фото бара · поделиться")
                wait("Предпросмотр карточки")
                compose.waitUntil(30_000) { compose.onAllNodes(hasText("Поделиться") and isEnabled()).fetchSemanticsNodes().isNotEmpty() }
                shot("pet-share")
                tap("Поделиться")
                val chooser = By.res(Pattern.compile(".*:id/chooser_.*"))
                check(device.wait(Until.hasObject(chooser), 15_000)) { "Android share sheet did not open" }
                device.pressBack()
            }
        }
        check(failures.isEmpty()) { failures.joinToString("\n") }
    }
}
