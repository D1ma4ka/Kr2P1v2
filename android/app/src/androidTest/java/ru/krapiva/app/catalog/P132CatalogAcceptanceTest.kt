package ru.krapiva.app.catalog

import android.os.ParcelFileDescriptor
import android.os.SystemClock
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.lifecycle.ViewModelProvider
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import ru.krapiva.app.MainActivity
import ru.krapiva.app.TestEvidence
import ru.krapiva.app.account.AccountScreen
import ru.krapiva.app.account.AccountViewModel
import ru.krapiva.app.account.ApiFailure
import ru.krapiva.app.diary.objects
import ru.krapiva.app.offline.CollectionsRepository

class P132CatalogAcceptanceTest {
    @get:Rule val compose = createAndroidComposeRule<MainActivity>()
    private lateinit var account: AccountViewModel

    @Test fun appliesAStoredSortAndMakesALocalCollectionFromARealPosition() {
        val (fixture, catalog) = openCatalog()
        val userId = checkNotNull(account.api.ownerId())

        val search = compose.onNodeWithText("Пиво, пивоварни и места")
        val query = "Synthetic Android"
        search.performTextReplacement(query)
        search.performImeAction()
        compose.waitUntil(20_000) { !catalog.state.value.busy && catalog.state.value.appliedFilters.q == query }
        tap("Фильтры")
        tap("Название")
        compose.onNodeWithText("Название").assertIsSelected()
        tap("Применить фильтры")
        compose.waitUntil(20_000) { !catalog.state.value.busy && catalog.state.value.appliedFilters.sort == "name" }
        val names = catalog.state.value.items.map { it.getString("name") }
        val ids = catalog.state.value.items.map { it.getString("id") }
        val positionId = fixture.getString("positionId")
        assertTrue(listOf(positionId, fixture.getString("secondPositionId"), fixture.getString("thirdPositionId")).all(ids::contains))
        val serverSorted = runBlocking {
            account.api.json("v1/positions?${catalog.state.value.appliedFilters.query()}").getJSONArray("items").objects()
        }
        assertEquals(serverSorted.map { it.getString("name") }, names)

        val savedName = "P13.2 · Каталог по названию"
        compose.onNodeWithTag("catalog-results").performScrollToIndex(0)
        tap("Мои фильтры")
        tap("Сохранить текущий фильтр")
        compose.onNode(hasText("Название") and hasSetTextAction()).performTextReplacement(savedName)
        tap("Включить текст запроса")
        tap("Сохранить")
        compose.waitUntil(20_000) { compose.onAllNodesWithText(savedName).fetchSemanticsNodes().isNotEmpty() }
        val saved = runBlocking {
            account.api.json("v1/me/catalog-filters").getJSONArray("items").objects()
                .single { it.getString("name") == savedName }.getJSONObject("filters")
        }
        assertEquals(query, saved.getString("q"))
        assertEquals("name", saved.getString("sort"))
        compose.onNodeWithTag("catalog-results").performScrollToIndex(0)
        search.performTextReplacement("p132 no such catalog position 008179")
        search.performImeAction()
        compose.waitUntil(20_000) {
            !catalog.state.value.busy && catalog.state.value.appliedFilters.q != query && catalog.state.value.items.isEmpty()
        }
        compose.onNodeWithTag("catalog-results").performScrollToIndex(0)
        tap(savedName)
        compose.waitUntil(20_000) {
            !catalog.state.value.busy && catalog.state.value.appliedFilters.q == query &&
                catalog.state.value.items.map { it.getString("id") } == ids
        }

        val resultName = "Synthetic Android Тёмный Ёж"
        compose.onNodeWithTag("catalog-results").performScrollToNode(hasText(resultName))
        tap(resultName)
        compose.waitUntil(20_000) { catalog.state.value.detail?.optString("canonicalId") == positionId }
        val collection = "P13.2 · Из каталога"
        tap("Добавить в личную подборку")
        compose.onNodeWithText("Новая подборка").performTextReplacement(collection)
        tap("Создать")
        tap(collection)
        compose.waitUntil(20_000) { compose.onAllNodesWithText("$collection · добавлено").fetchSemanticsNodes().isNotEmpty() }
        tap("Готово")
        compose.onNodeWithTag("nav-PROFILE").performClick()
        tap("Моё пиво")
        compose.waitUntil(20_000) { account.state.value.screen == AccountScreen.DIARY }
        tap("Списки")
        compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText("Подборки"))
        tap("Подборки")
        tap("$collection · 1")
        val renamed = "P13.2 · Личная коллекция"
        compose.onNodeWithText("Изменить название").performScrollTo().performTextReplacement(renamed)
        tap("Сохранить название")
        compose.waitUntil(20_000) { compose.onAllNodesWithText("$renamed · 1").fetchSemanticsNodes().isNotEmpty() }
        val row = runBlocking { CollectionsRepository(account.api).all().single { it.getString("name") == renamed } }
        assertEquals(userId, row.getString("ownerUserId"))
        assertEquals(positionId, row.getJSONArray("members").getJSONObject(0).getString("positionId"))
        compose.onNodeWithText("$renamed · 1").performScrollTo().assertIsDisplayed()
        TestEvidence.screenshot("p132-catalog-local-collection.png")
    }

    @Test fun measuresWarmTabSwitchesAndLiveCatalogRequests() {
        assumeTrue(InstrumentationRegistry.getArguments().getString("p132Timing") == "true")
        val observeWithoutScrolling = InstrumentationRegistry.getArguments().getString("p132ObserveWithoutScrolling") == "true"
        val (fixture, catalog) = openCatalog()
        val home = compose.onNodeWithTag("home-new-checkin")
        val search = compose.onNodeWithText("Пиво, пивоварни и места")
        val detail = compose.onNodeWithText("Сделать чекин")
        val results = compose.onNodeWithTag("catalog-results")
        val queries = listOf(
            Triple("тёмный ёж", "Synthetic Android Тёмный Ёж", fixture.getString("positionId")),
            Triple("synthetic android второе", "Synthetic Android Второе", fixture.getString("secondPositionId")),
        )
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        repeat(11) { iteration ->
            if (iteration == 6) {
                // Home and the detail screen share the normal per-account minute budget.
                // Start the second batch after the current server window, outside timing.
                SystemClock.sleep(60_000 - System.currentTimeMillis() % 60_000 + 500)
            }
            val (query, name, id) = queries[iteration % queries.size]
            val toHome = time {
                compose.onNodeWithTag("nav-HOME").performClick()
                compose.waitUntil(15_000) { home.isDisplayed() }
            }
            val toCatalog = time {
                compose.onNodeWithTag("nav-CATALOG").performClick()
                compose.waitUntil(15_000) { results.isDisplayed() }
            }
            results.performScrollToIndex(0)
            markSearch("test_input_start_$iteration")
            search.performTextReplacement(query)
            val toResults = time {
                markSearch("test_ime_start_$iteration")
                search.performImeAction()
                markSearch("test_ime_end_$iteration")
                compose.waitUntil(20_000) {
                    catalog.state.value.let { state ->
                        !state.busy && (state.error != null || state.appliedFilters.q == query)
                    }
                }
                val state = catalog.state.value
                assertNull(state.error)
                assertFalse(state.offline)
                assertTrue(state.items.any { it.optString("id") == id })
            }
            val result = compose.onNodeWithText(name)
            if (observeWithoutScrolling) {
                compose.waitUntil(15_000) { result.isDisplayed() }
            } else {
                markSearch("test_result_scroll_start_$iteration")
                results.performScrollToNode(hasText(name))
            }
            result.assertIsDisplayed()
            markSearch("test_result_visible_$iteration")
            val toDetail = time {
                result.performSemanticsAction(SemanticsActions.OnClick) { assertTrue(it()) }
                compose.waitUntil(20_000) {
                    catalog.state.value.let { state ->
                        !state.busy && (state.error != null || state.detail != null)
                    }
                }
                val state = catalog.state.value
                assertNull(state.error)
                assertFalse(state.offline)
                assertEquals(id, state.detail?.optString("canonicalId"))
                detail.assertExists()
            }
            if (iteration > 0) instrumentation.sendStatus(2, android.os.Bundle().apply {
                putString("p132AndroidTiming", "sample=$iteration catalog_to_home_ms=$toHome home_to_catalog_ms=$toCatalog ime_to_results_ms=$toResults position_to_cta_ms=$toDetail")
            })
            compose.onNodeWithText("Назад").performClick()
            compose.waitUntil(15_000) { catalog.state.value.page == CatalogPage.POSITIONS && !catalog.state.value.busy }
        }
    }

    @Test fun handlesAnUnavailableCardAndServerInvalidatedSession() {
        val (fixture, _) = openCatalog()
        val hiddenId = fixture.getString("thirdPositionId")
        val visibleId = fixture.getString("positionId")
        val unavailable = runBlocking {
            runCatching { account.api.json("v1/positions/$hiddenId") }.exceptionOrNull()
        }
        assertEquals(404, (unavailable as? ApiFailure)?.status)
        compose.onNodeWithTag("nav-HOME").performClick()
        compose.waitUntil(20_000) { account.state.value.screen == AccountScreen.HOME }
        compose.runOnIdle { account.openPosition(hiddenId) }
        val retry = compose.onNodeWithText("Повторить загрузку позиции")
        compose.waitUntil(20_000) { retry.isDisplayed() }
        compose.onNodeWithText("Ресурс не найден").assertIsDisplayed()
        compose.onNodeWithText("Сделать чекин").assertDoesNotExist()
        retry.performClick()
        compose.waitUntil(20_000) { retry.isDisplayed() }
        TestEvidence.screenshot("p132-catalog-unavailable.png")

        compose.runOnIdle { account.openPosition(visibleId) }
        compose.waitUntil(20_000) { compose.onNodeWithText("Сделать чекин").isDisplayed() }
        runBlocking { account.api.json("v1/session", "DELETE") }
        assertNotNull(account.api.ownerId())
        compose.runOnIdle { account.openPosition(hiddenId) }
        compose.waitUntil(20_000) { account.state.value.screen == AccountScreen.LOGIN && !account.state.value.busy }
        assertNull(account.state.value.profile)
        assertNull(account.api.ownerId())
        compose.onNodeWithText("Сессия завершена. Войдите снова.").assertIsDisplayed()
        TestEvidence.screenshot("p132-session-ended.png")
    }

    @Test fun showsTheActualPhotoAndRatingsOnCompactCatalogCardsInBothThemes() {
        val (fixture, catalog) = openCatalog()
        val positionId = fixture.getString("positionId")
        val title = "Synthetic Android Тёмный Ёж"
        val query = "тёмный ёж"
        val list = compose.onNodeWithTag("catalog-results")
        val image = compose.onNodeWithContentDescription("Фото $title", useUnmergedTree = true)
        val ratings = runBlocking { account.api.json("v1/positions/$positionId/statistics") }
        assertEquals(1, ratings.getInt("personalCheckins"))
        for ((theme, suffix) in listOf("Светлая" to "light", "Тёмная" to "dark")) {
            compose.onNodeWithTag("nav-HOME").performClick()
            compose.waitUntil(20_000) { compose.onNodeWithTag("home-settings").isDisplayed() }
            compose.onNodeWithTag("home-settings").performClick()
            val option = compose.onNodeWithText(theme)
            option.performScrollTo()
            if (compose.onAllNodes(hasText(theme) and isSelected()).fetchSemanticsNodes().isEmpty()) option.performClick()
            option.assertIsSelected()
            compose.onNodeWithTag("nav-CATALOG").performClick()
            compose.waitUntil(20_000) { list.isDisplayed() && !catalog.state.value.busy }
            list.performScrollToIndex(0)
            val search = compose.onNodeWithText("Пиво, пивоварни и места")
            search.performTextReplacement(query)
            search.performImeAction()
            compose.waitUntil(20_000) {
                !catalog.state.value.busy && catalog.state.value.appliedFilters.q == query &&
                    catalog.state.value.items.any { it.optString("id") == positionId }
            }
            list.performScrollToNode(hasText(title))
            val listRating = compose.onNodeWithText("★ 4,25", useUnmergedTree = true)
            compose.waitUntil(20_000) {
                compose.onAllNodesWithContentDescription("Фото $title", useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty() &&
                    compose.onAllNodesWithText("★ 4,25", useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
            }
            listRating.performScrollTo().assertIsDisplayed()
            image.assertIsDisplayed()
            TestEvidence.screenshot("p132-catalog-rated-$suffix.png")
            tap(title)
            compose.waitUntil(20_000) { catalog.state.value.detail?.optString("canonicalId") == positionId && image.isDisplayed() }
            compose.onNodeWithText("Сделать чекин").assertIsDisplayed()
            TestEvidence.screenshot("p132-position-rated-$suffix.png")
            for (metadata in listOf("Стиль: Synthetic Android Stout", "ABV, %: 6.5", "Упаковка: Банка", "Объём, мл: 500")) {
                compose.onNodeWithText(metadata).assertExists()
            }
            val personalRating = "Лично: 1 чекинов · средняя 4,25"
            compose.waitUntil(20_000) { compose.onAllNodesWithText(personalRating).fetchSemanticsNodes().isNotEmpty() }
            compose.onNodeWithText(personalRating).performScrollTo().assertIsDisplayed()
            compose.onNodeWithText("Оценок: 1 · средняя: 4,25").assertExists()
            tap("Назад")
            compose.waitUntil(20_000) { catalog.state.value.page == CatalogPage.POSITIONS && !catalog.state.value.busy }
        }
        val search = compose.onNodeWithText("Пиво, пивоварни и места")
        list.performScrollToIndex(0)
        search.performTextReplacement("synthetic android второе")
        search.performImeAction()
        compose.waitUntil(20_000) {
            !catalog.state.value.busy && catalog.state.value.appliedFilters.q == "synthetic android второе"
        }
        list.performScrollToNode(hasText("Synthetic Android Второе"))
        compose.onNodeWithContentDescription("Фотография отсутствует", useUnmergedTree = true).assertIsDisplayed()
        compose.waitUntil(20_000) { compose.onNodeWithText("Нет оценок", useUnmergedTree = true).isDisplayed() }
        TestEvidence.screenshot("p132-catalog-no-photo-or-rating.png")

        list.performScrollToIndex(0)
        search.performTextReplacement(query)
        search.performImeAction()
        compose.waitUntil(20_000) { !catalog.state.value.busy && catalog.state.value.appliedFilters.q == query }
        list.performScrollToNode(hasText(title))
        tap(title)
        compose.waitUntil(20_000) {
            !catalog.state.value.busy && catalog.state.value.detail?.optString("canonicalId") == positionId
        }
        val source = compose.onNodeWithText("Источник: Synthetic Android acceptance fixture")
        val photoSource = compose.onNodeWithText("Источник фото: Synthetic catalog acceptance image")
        compose.waitUntil(20_000) { source.performScrollTo().isDisplayed() }
        photoSource.assertExists()
        tap("Открыть мою историю")
        val ownReview = hasText(" · 4,25", substring = true) and hasClickAction()
        compose.waitUntil(20_000) { compose.onAllNodes(ownReview).fetchSemanticsNodes().size == 1 }
        compose.onNode(ownReview).performScrollTo().performClick()
        val personalNote = compose.onNodeWithText("Synthetic catalog rating")
        compose.waitUntil(20_000) { compose.onAllNodesWithText("Synthetic catalog rating").fetchSemanticsNodes().isNotEmpty() }
        personalNote.performScrollTo().assertIsDisplayed()
        TestEvidence.screenshot("p132-position-personal-review.png")
    }

    private fun time(action: () -> Unit): Long {
        val start = SystemClock.elapsedRealtime()
        action()
        return SystemClock.elapsedRealtime() - start
    }

    private fun openCatalog(): Pair<JSONObject, CatalogViewModel> {
        val fixture = ParcelFileDescriptor.AutoCloseInputStream(
            InstrumentationRegistry.getInstrumentation().uiAutomation.executeShellCommand("cat /data/local/tmp/p4-android.json"),
        ).use { JSONObject(it.bufferedReader().readText()) }
        account = compose.runOnIdle { ViewModelProvider(compose.activity)[AccountViewModel::class.java] }
        compose.waitUntil(30_000) { !account.state.value.busy }
        compose.runOnIdle { account.login(fixture.getString("email"), fixture.getString("password")) }
        compose.waitUntil(30_000) {
            account.state.value.screen == AccountScreen.HOME && account.state.value.profile != null && !account.state.value.busy
        }
        compose.onNodeWithTag("nav-CATALOG").performClick()
        val userId = checkNotNull(account.api.ownerId())
        val catalog = compose.runOnIdle {
            ViewModelProvider(account.catalogOwner).get("catalog-$userId-false", CatalogViewModel::class.java)
        }
        compose.waitUntil(20_000) { catalog.state.value.resultsLoaded && !catalog.state.value.busy }
        return fixture to catalog
    }

    private fun tap(text: String) {
        val target = hasText(text) and isEnabled() and hasClickAction()
        compose.waitUntil(20_000) { compose.onAllNodes(target).fetchSemanticsNodes().size == 1 }
        val node = compose.onNode(target)
        if (!node.isDisplayed()) node.performScrollTo()
        node.assertIsDisplayed().performClick()
    }
}
