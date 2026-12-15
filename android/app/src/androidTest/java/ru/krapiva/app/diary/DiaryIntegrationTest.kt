package ru.krapiva.app.diary

import android.content.ContentValues
import android.graphics.Bitmap
import android.os.Environment
import android.os.ParcelFileDescriptor
import android.provider.MediaStore
import androidx.compose.ui.focus.FocusManager
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.hapticfeedback.HapticFeedback
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.SoftwareKeyboardController
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.text.TextLayoutResult
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import ru.krapiva.app.TestEvidence
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.account.AccountStore
import ru.krapiva.app.catalog.text
import ru.krapiva.app.designsystem.KraPivaTheme
import ru.krapiva.app.designsystem.ThemeMode
import java.util.UUID
import java.util.regex.Pattern

@RunWith(AndroidJUnit4::class)
class DiaryIntegrationTest {
    @get:Rule val compose = createComposeRule()
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    private fun shell(command: String): String = ParcelFileDescriptor.AutoCloseInputStream(instrumentation.uiAutomation.executeShellCommand(command)).use { String(it.readBytes()) }
    private fun waitForText(text: String) { compose.waitUntil(20_000) { compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty() } }
    private fun ready(model: DiaryViewModel) { compose.waitUntil(20_000) { !model.state.value.busy };compose.waitForIdle();assertNull(model.state.value.error) }
    private fun shot(name: String) { compose.waitForIdle();UiDevice.getInstance(instrumentation).waitForIdle();TestEvidence.screenshot(name) }
    private fun networkReady(): Boolean = runCatching { val c = java.net.URL("http://10.0.2.2:53000/health/ready").openConnection() as java.net.HttpURLConnection;try { c.connectTimeout = 1000;c.readTimeout = 1000;c.responseCode == 200 }finally { c.disconnect() } }.getOrDefault(false)
    private fun chooseBottle(): SemanticsNodeInteraction {
        val chip = hasText("Бутылка") and SemanticsMatcher.keyIsDefined(SemanticsProperties.Selected)
        val bottle = compose.onNode(chip).performScrollTo().assertIsDisplayed()
        if (compose.onAllNodes(chip and isSelected()).fetchSemanticsNodes().isEmpty()) {
            bottle.performSemanticsAction(SemanticsActions.OnClick) { assertTrue(it()) }
        }
        return bottle.assertIsSelected()
    }

    @Test fun publishesBottleCheckinAndRefreshesTheEditedRatingChart() {
        val fixture = JSONObject(shell("cat /data/local/tmp/p4-android.json"))
        AccountStore(instrumentation.targetContext).use { store ->
            store.clear()
            val api = AccountApi(store)
            runBlocking {
                api.accept(api.json("v1/auth/login", "POST", JSONObject()
                    .put("email", fixture.getString("email"))
                    .put("password", fixture.getString("password")), false))
            }
            val owner = store.session()!!.getString("userId")
            val model = DiaryViewModel(api, { error("This scenario has no photo") }, { error("Session expired") })
            var requestId: String? = null
            try {
                lateinit var focus: FocusManager
                val theme = mutableStateOf(ThemeMode.SYSTEM)
                val hapticEvents = mutableListOf<HapticFeedbackType>()
                val hapticRecorder = object : HapticFeedback {
                    override fun performHapticFeedback(hapticFeedbackType: HapticFeedbackType) {
                        hapticEvents.add(hapticFeedbackType)
                    }
                }
                compose.setContent {
                    focus = LocalFocusManager.current
                    CompositionLocalProvider(LocalHapticFeedback provides hapticRecorder) {
                        KraPivaTheme(theme.value) { DiaryApp(api, owner, 1, "HOME", null, { error("Supplied model") }, {}, {}, {}, {}, model) }
                    }
                }
                ready(model)
                // The shared fixture may already contain ratings from the photo and history journey.
                val before = checkNotNull(model.state.value.statistics)
                fun countAt(stats: JSONObject, quarters: Int) = stats.getJSONArray("histogram")
                    .getJSONObject(quarters - 1).getInt("count")
                compose.onNodeWithText("Чекин").performClick()
                ready(model)
                val position = "Synthetic Android Тёмный Ёж"
                compose.onNode(hasScrollAction()).performScrollToNode(hasText(position))
                val selectionStarted = android.os.SystemClock.elapsedRealtime()
                compose.onNodeWithText(position).performClick()
                ready(model)
                compose.onNodeWithText("+").performScrollTo().performClick()
                compose.runOnIdle { assertEquals(listOf(HapticFeedbackType.SegmentTick), hapticEvents) }
                val rating = compose.onNodeWithText("Оценка 0,25–5 · пусто = без оценки")
                rating.performScrollTo().performTextReplacement("4,25")
                compose.runOnIdle { focus.clearFocus() }
                chooseBottle()
                compose.onNodeWithText("Проверить пиво и сохранить").performScrollTo().performClick()
                ready(model)
                val pending = checkNotNull(model.state.value.publishData)
                compose.runOnIdle { assertEquals(0, hapticEvents.count { it == HapticFeedbackType.Confirm }) }
                requestId = pending.getString("requestId")
                assertEquals("Бутылка", pending.getString("servingFormat"))
                val publicationStarted = android.os.SystemClock.elapsedRealtime()
                compose.onNode(hasText("Это другое пиво") or hasText("Подтвердить проверку")).performClick()
                compose.waitUntil(20_000) { model.state.value.page == DiaryPage.DETAIL && !model.state.value.busy }
                compose.onNodeWithText("Посмотреть чекин").assertExists()
                val confirmed = android.os.SystemClock.elapsedRealtime()
                compose.runOnIdle { assertEquals(1, hapticEvents.count { it == HapticFeedbackType.Confirm }) }
                instrumentation.sendStatus(2, android.os.Bundle().apply {
                    putString("p132CheckinNoPhoto", "selection_to_confirmation_ms=${confirmed - selectionStarted} confirmation_to_screen_ms=${confirmed - publicationStarted}")
                })
                val id = checkNotNull(model.state.value.data).getString("id")
                val persisted = runBlocking { api.json("v1/checkins/$id") }
                assertEquals("Бутылка", persisted.getString("servingFormat"))
                assertEquals(17, persisted.getInt("ratingQuarters"))
                compose.onNodeWithText("Посмотреть чекин").performScrollTo().performClick()
                compose.onNodeWithText("Редактировать чекин").performScrollTo().performClick()
                compose.waitUntil(20_000) { model.state.value.page == DiaryPage.EDITOR && !model.state.value.busy }
                rating.performScrollTo().performTextReplacement("5")
                compose.runOnIdle { focus.clearFocus() }
                compose.onNodeWithText("Сохранить изменения").performScrollTo().performClick()
                ready(model)
                compose.runOnIdle { assertEquals(2, hapticEvents.count { it == HapticFeedbackType.Confirm }) }
                assertEquals(20, runBlocking { api.json("v1/checkins/$id").getInt("ratingQuarters") })
                compose.runOnIdle { model.open(DiaryPage.STATISTICS) }
                ready(model)
                val after = checkNotNull(model.state.value.statistics)
                assertEquals(before.getLong("ratingSumQuarters") + 20, after.getLong("ratingSumQuarters"))
                assertEquals(countAt(before, 17), countAt(after, 17))
                assertEquals(countAt(before, 20) + 1, countAt(after, 20))
                compose.onNodeWithText("Записи по оценке").performScrollTo().performClick()
                compose.onNodeWithText("5 · ${countAt(before, 20) + 1}").assertIsDisplayed()
                compose.onNodeWithText("4,25 · ${countAt(before, 17) + 1}").assertDoesNotExist()
                shot("p131-diary-rating-after-edit.png")
                if (InstrumentationRegistry.getArguments().getString("p132Statistics") == "true") {
                    compose.onNodeWithText("Закрыть").performClick()
                    for ((mode, period) in listOf(ThemeMode.LIGHT to StatisticsPeriod.MONTH, ThemeMode.DARK to StatisticsPeriod.YEAR)) {
                        compose.runOnIdle { theme.value = mode }
                        compose.onNodeWithText(period.label).performScrollTo().performClick()
                        ready(model)
                        compose.onNodeWithText(period.label).assertIsSelected()
                        val stats = checkNotNull(model.state.value.statistics)
                        assertEquals(1, stats.getInt("totalCheckins"))
                        assertEquals(1, stats.getInt("uniquePositions"))
                        assertEquals(5.0, stats.getDouble("averageRating"), 0.001)
                        assertFalse(stats.isNull("periodStart"))
                        assertFalse(stats.isNull("periodEnd"))
                        val style = stats.getJSONArray("styles").getJSONObject(0)
                        assertEquals("Synthetic Android Stout", style.getString("name"))
                        compose.onNodeWithText("Средняя оценка · 5,00").performScrollTo().assertIsDisplayed()
                        shot("p132-statistics-${period.key}-rating.png")
                        val legend = compose.onNodeWithText(style.getString("name")).performScrollTo().assertIsDisplayed()
                        compose.onNodeWithText("1 · 100,00%").assertIsDisplayed()
                        shot("p132-statistics-${period.key}-styles.png")
                        legend.performClick()
                        ready(model)
                        assertEquals(DiaryPage.UNIQUE, model.state.value.page)
                        assertEquals(style.getString("id"), model.state.value.appliedFilters.styleId)
                        assertEquals(stats.getString("periodStart"), model.state.value.appliedFilters.fromInstant)
                        assertEquals(stats.getString("periodEnd"), model.state.value.appliedFilters.toInstant)
                        assertEquals(listOf(fixture.getString("positionId")), model.state.value.items.map { it.getString("id") })
                        compose.runOnIdle { model.open(DiaryPage.STATISTICS) }
                        ready(model)
                        compose.onNodeWithText("Всё время").assertIsSelected()
                    }
                }
            } finally {
                requestId?.let { request ->
                    runBlocking {
                        api.json("v1/me/checkin-requests/$request").text("checkinId")?.let { id ->
                            val current = api.json("v1/checkins/$id")
                            api.json("v1/checkins/$id", "DELETE", JSONObject().put("version", current.getInt("version")))
                        }
                    }
                }
            }
        }
    }

    @Test fun measuresRepeatedPublicationsWithoutPhotos() {
        assumeTrue(InstrumentationRegistry.getArguments().getString("p132Timing") == "true")
        val fixture = JSONObject(shell("cat /data/local/tmp/p4-android.json"))
        AccountStore(instrumentation.targetContext).use { store ->
            store.clear()
            val api = AccountApi(store)
            runBlocking {
                api.accept(api.json("v1/auth/login", "POST", JSONObject()
                    .put("email", fixture.getString("email"))
                    .put("password", fixture.getString("password")), false))
            }
            val owner = checkNotNull(api.ownerId())
            val model = DiaryViewModel(api, { error("This scenario has no photo") }, { error("Session expired") })
            compose.setContent {
                KraPivaTheme { DiaryApp(api, owner, 1, "HOME", null, { error("Supplied model") }, {}, {}, {}, {}, model) }
            }
            val requests = mutableListOf<String>()
            try {
                ready(model)
                compose.onNodeWithText("Чекин").performClick()
                repeat(11) { iteration ->
                    ready(model)
                    val position = "Synthetic Android Тёмный Ёж"
                    compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText(position))
                    compose.onNodeWithText(position).performClick()
                    ready(model)
                    chooseBottle()
                    compose.onNodeWithText("Проверить пиво и сохранить").performScrollTo().performClick()
                    ready(model)
                    requests.add(checkNotNull(model.state.value.publishData).getString("requestId"))
                    val confirmation = compose.onNode(hasText("Это другое пиво") or hasText("Подтвердить проверку"))
                    confirmation.assertIsDisplayed()
                    val started = android.os.SystemClock.elapsedRealtime()
                    confirmation.performClick()
                    compose.waitUntil(20_000) { model.state.value.page == DiaryPage.DETAIL && !model.state.value.busy }
                    compose.onNodeWithText("Чекин сохранён!").assertIsDisplayed()
                    val elapsed = android.os.SystemClock.elapsedRealtime() - started
                    val id = checkNotNull(model.state.value.data).getString("id")
                    val persisted = runBlocking { api.json("v1/checkins/$id") }
                    assertEquals("Бутылка", persisted.getString("servingFormat"))
                    assertEquals(0, persisted.getJSONArray("mediaIds").length())
                    if (iteration > 0) instrumentation.sendStatus(2, android.os.Bundle().apply {
                        putString("p132DiaryTiming", "sample=$iteration confirmation_to_screen_ms=$elapsed")
                    })
                    if (iteration < 10) compose.onNodeWithText("Новый чекин").performScrollTo().performClick()
                }
            } finally {
                runBlocking {
                    for (request in requests) {
                        val id = api.json("v1/me/checkin-requests/$request").text("checkinId") ?: continue
                        val current = api.json("v1/checkins/$id")
                        api.json("v1/checkins/$id", "DELETE", JSONObject().put("version", current.getInt("version")))
                    }
                }
            }
        }
    }

    @Test fun publishesAnUnratedCheckinWithTasteVenueAndCompanion() {
        assumeTrue(InstrumentationRegistry.getArguments().getString("p132EditorChoices") == "true")
        val fixture = JSONObject(shell("cat /data/local/tmp/p4-android.json"))
        val companion = JSONObject(shell("cat /data/local/tmp/p7-android-fixture.json"))
        val title = "P13.2 editor acceptance"
        val venueId = companion.getJSONArray("venueIds").getString(0)
        AccountStore(instrumentation.targetContext).use { store ->
            val api = AccountApi(store)
            suspend fun signIn(user: JSONObject) {
                api.accept(api.json("v1/auth/login", "POST", JSONObject()
                    .put("email", user.getString("email"))
                    .put("password", user.getString("password")), secure = false))
            }
            val (position, taste) = runBlocking {
                signIn(fixture)
                api.json("v1/positions/${fixture.getString("positionId")}") to
                    api.json("v1/taste-tags").getJSONArray("items").getJSONObject(0)
            }
            val owner = checkNotNull(api.ownerId())
            val model = DiaryViewModel(api, { error("No photo in this scenario") }, { error("Session expired") })
            lateinit var focus: FocusManager
            compose.setContent {
                focus = LocalFocusManager.current
                KraPivaTheme(ThemeMode.DARK) {
                    DiaryApp(api, owner, 1, "new", position, { error("Supplied model") }, {}, {}, {}, {}, model)
                }
            }
            ready(model)
            val name = position.getString("name")
            val selectedPosition = compose.onNodeWithText(name).assertIsDisplayed()
            val layouts = mutableListOf<TextLayoutResult>()
            selectedPosition.performSemanticsAction(SemanticsActions.GetTextLayoutResult) { assertTrue(it(layouts)) }
            val layout = layouts.single()
            assertFalse(layout.hasVisualOverflow)
            for (line in 0 until layout.lineCount - 1) {
                val end = layout.getLineEnd(line, visibleEnd = true)
                assertFalse("The editor split a word in the chosen beer name",
                    name[end - 1].isLetter() && name[end].isLetter())
            }
            compose.onNodeWithText("Изменить").assertIsEnabled().assertIsDisplayed()
            shot("p132-editor-choices-layout.png")
            compose.onNodeWithText("+").performScrollTo().performClick()
            compose.onNodeWithText("Без оценки").performScrollTo().performClick()
            chooseBottle()
            val tasteChip = compose.onNodeWithText(taste.getString("label")).performScrollTo()
            tasteChip.performClick().assertIsSelected()
            compose.onNodeWithText("Заметка о пиве").performScrollTo().performTextReplacement(title)
            compose.runOnIdle { focus.clearFocus() }
            val friendsLabel = compose.onNodeWithText("Друзья", useUnmergedTree = true)
                .performScrollTo().fetchSemanticsNode()
            val friendsCenterY = friendsLabel.positionInRoot.y + friendsLabel.size.height / 2f
            val alignedFriendsRadio = SemanticsMatcher("radio button aligned with the friends label") { node ->
                kotlin.math.abs(node.positionInRoot.y + node.size.height / 2f - friendsCenterY) <= 1f
            }
            compose.onNode(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.RadioButton) and
                alignedFriendsRadio, useUnmergedTree = true).performClick().assertIsSelected()
            compose.onNodeWithText("С кем вы были?").performScrollTo().performClick()
            waitForText("P7 Synthetic tester")
            compose.onNode(isToggleable() and hasAnyAncestor(isDialog())).performClick()
            compose.onNodeWithText("Готово").performClick()
            compose.onNodeWithText("С кем вы были? · 1").assertExists()
            compose.onNodeWithText("Выбрать бар или магазин").performScrollTo().performClick()
            compose.onNodeWithText("Название или адрес").performTextReplacement("P7 Synthetic 0")
            if (shell("dumpsys input_method").contains("mInputShown=true")) {
                UiDevice.getInstance(instrumentation).pressBack()
            }
            try {
                val venueRow = hasText("P7 Synthetic 0") and hasText("Только тестовая запись") and
                    hasClickAction() and hasAnyAncestor(isDialog())
                compose.waitUntil(20_000) { compose.onAllNodes(venueRow).fetchSemanticsNodes().size == 1 }
                compose.onNode(venueRow).assertIsDisplayed().performTouchInput { click(center) }
                compose.waitUntil(20_000) { compose.runOnIdle { model.editorSnapshot?.optString("venueId") == venueId } }
                compose.onNodeWithText("Убрать известное место").performScrollTo().assertIsDisplayed()
            } catch (failure: Throwable) {
                runCatching { shot("p132-editor-choices-venue-failure.png") }
                throw failure
            }
            compose.onNodeWithText("Проверить пиво и сохранить").performScrollTo().performClick()
            ready(model)
            val draft = checkNotNull(model.state.value.publishData)
            assertTrue(draft.isNull("ratingQuarters"))
            assertEquals(venueId, draft.getString("venueId"))
            assertEquals("friends", draft.getString("visibility"))
            assertEquals(taste.getString("id"), draft.getJSONArray("tagIds").getString(0))
            assertEquals(companion.getString("userId"), draft.getJSONArray("companionIds").getString(0))
            compose.onNode(hasText("Это другое пиво") or hasText("Подтвердить проверку")).performClick()
            compose.waitUntil(20_000) {
                val state = model.state.value
                !state.busy && (state.success || state.error != null)
            }
            assertNull("The API rejected the editor's check-in", model.state.value.error)
            compose.onNodeWithTag("checkin-success").assertIsDisplayed()
            shot("p132-editor-choices-confirmed.png")
            val id = checkNotNull(model.state.value.data).getString("id")
            runBlocking {
                val saved = api.json("v1/checkins/$id")
                assertEquals(title, saved.getString("body"))
                assertEquals("Бутылка", saved.getString("servingFormat"))
                assertTrue(saved.isNull("ratingQuarters"))
                assertEquals("friends", saved.getString("visibility"))
                assertEquals(venueId, saved.getString("venueId"))
                assertEquals(taste.getString("id"), saved.getJSONArray("tagIds").getString(0))
                signIn(companion)
                val pending = api.json("v1/me/checkin-tags").getJSONArray("items").objects()
                assertTrue(pending.any { it.getString("checkinId") == id && it.getString("status") == "pending" })
            }
        }
    }

    @Test fun realDiaryEditingChartsWishlistPhotosDraftsAndOfflineCache() {
        val fixture = JSONObject(shell("cat /data/local/tmp/p4-android.json"))
        val context = instrumentation.targetContext
        val store = AccountStore(context);store.clear();val api = AccountApi(store)
        runBlocking { api.accept(api.json("v1/auth/login","POST",JSONObject().put("email",fixture.getString("email")).put("password",fixture.getString("password")),false)) }
        val ownerId = store.session()!!.getString("userId")
        val model = DiaryViewModel(api,{ uri -> runBlocking { val bytes = context.contentResolver.openInputStream(uri)!!.use { it.readBytes() }; api.jsonBytesForTest(bytes) } },{ error("Session expired") })
        try {
            var keyboard: SoftwareKeyboardController? = null
            lateinit var focus: FocusManager
            compose.setContent {
                keyboard = LocalSoftwareKeyboardController.current
                focus = LocalFocusManager.current
                KraPivaTheme { DiaryApp(api,store.session()!!.getString("userId"),1,"HOME",null,{ error("Supplied model") },{},{},{},{},model) }
            }
            fun closeKeyboard() = compose.runOnIdle {
                focus.clearFocus()
                keyboard?.hide()
            }
            ready(model);waitForText("Попробованное");compose.onNodeWithText("Всего чекинов: 0").assertExists();shot("p5-home-empty.png")
            // Open the actual editor through the home CTA and actual catalog selection.
            compose.onNodeWithText("Чекин").performClick();ready(model)
            compose.onNode(hasScrollAction()).performScrollToNode(hasText("Synthetic Android Тёмный Ёж"))
            compose.onNodeWithText("Synthetic Android Тёмный Ёж").performClick();ready(model)
            compose.onNodeWithText("Оценка 0,25–5 · пусто = без оценки").performTextInput("4,25")
            closeKeyboard()
            val bottle = chooseBottle()
            compose.onNodeWithText("Заметка о пиве").performTextInput("Synthetic diary цитрус")
            closeKeyboard()
            // Real native photo picker: cancel, then attach two distinct synthetic images.
            fun insertPhoto(name: String, color: Int) {
                val values = ContentValues().apply {
                    put(MediaStore.Images.Media.DISPLAY_NAME, "p5-$name.png")
                    put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                    put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/KraPivaP5")
                    put(MediaStore.Images.Media.DATE_TAKEN, System.currentTimeMillis())
                    put(MediaStore.Images.Media.IS_PENDING, 1)
                }
                val uri = checkNotNull(context.contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values))
                checkNotNull(context.contentResolver.openOutputStream(uri)).use { output ->
                    val bitmap = Bitmap.createBitmap(32, 24, Bitmap.Config.ARGB_8888)
                    try {
                        bitmap.eraseColor(color)
                        check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, output))
                    } finally {
                        bitmap.recycle()
                    }
                }
                context.contentResolver.update(uri, ContentValues().apply {
                    put(MediaStore.Images.Media.IS_PENDING, 0)
                }, null, null)
            }
            fun openPhotoPicker() {
                // The photo button is inside a horizontal strip. Move the
                // outer editor before interacting with the strip.
                compose.onNodeWithText("Только собственные фото или материалы, на которые у вас есть права.").performScrollTo()
                compose.onNodeWithText("Добавить фото").performScrollTo().assertIsDisplayed()
                    .performSemanticsAction(SemanticsActions.OnClick) { assertTrue(it()) }
                compose.mainClock.advanceTimeByFrame()
                compose.waitForIdle()
            }
            insertPhoto("amber", android.graphics.Color.rgb(245, 166, 35))
            openPhotoPicker()
            val device = UiDevice.getInstance(instrumentation)
            val thumbnail = By.res(Pattern.compile(".*:id/icon_thumbnail"))
            assertTrue("The system photo picker did not display the test image", device.wait(Until.hasObject(thumbnail),15_000))
            device.pressBack()
            assertTrue(device.wait(Until.hasObject(By.pkg(context.packageName)),15_000));compose.waitForIdle()
            fun attachLatestPhoto(expectedCount: Int) {
                openPhotoPicker()
                checkNotNull(device.wait(Until.findObject(thumbnail), 15_000)) { "The photo picker did not reopen" }.click()
                device.wait(Until.findObject(By.text(Pattern.compile("(?i).*(add|добавить).*"))), 3_000)?.click()
                assertTrue(device.wait(Until.hasObject(By.pkg(context.packageName)), 15_000))
                waitForText("$expectedCount из 4")
            }
            attachLatestPhoto(1)
            insertPhoto("blue", android.graphics.Color.rgb(58, 112, 200))
            attachLatestPhoto(2)
            bottle.assertIsSelected()
            compose.onNodeWithText("Проверить пиво и сохранить").performScrollTo().performClick();ready(model)
            assertEquals("Бутылка", model.state.value.publishData?.getString("servingFormat"))
            compose.onNode(hasText("Это другое пиво") or hasText("Подтвердить проверку")).performClick()
            compose.waitUntil(20_000) { model.state.value.page == DiaryPage.DETAIL && !model.state.value.busy }
            compose.onNodeWithTag("checkin-success").assertExists()
            compose.onNodeWithText("Посмотреть чекин").performScrollTo().performClick()
            val first = checkNotNull(model.state.value.data)
            assertEquals(17, first.getInt("ratingQuarters"))
            assertEquals("Бутылка", first.getString("servingFormat"))
            val media = runBlocking { api.json("v1/checkins/${first.getString("id")}").getJSONArray("mediaIds") }
            assertEquals(2, media.length())
            assertNotEquals(media.getString(0), media.getString(1))
            compose.waitUntil(15_000) { compose.onAllNodesWithContentDescription("Фото чекина").fetchSemanticsNodes().isNotEmpty() }
            shot("p5-checkin-photo.png")
            compose.onAllNodesWithContentDescription("Фото чекина")[0].performScrollTo().performClick()
            compose.onNodeWithText("Фото чекина").assertExists();shot("p5-photo-view.png");compose.onNodeWithText("Закрыть").performClick()
            // A second real client writes A/B/C; refresh on Android must observe the same rows.
            runBlocking {
                val secondClient = AccountApi(AccountStore(context));assertTrue(secondClient.restore())
                for((position,rating) in listOf(fixture.getString("positionId") to 19,fixture.getString("secondPositionId") to null,fixture.getString("thirdPositionId") to 17)) secondClient.json("v1/checkins","POST",JSONObject().put("positionId",position).put("ratingQuarters",rating ?: JSONObject.NULL).put("body","Synthetic repeated checkin").put("servingFormat","Кран").put("occurredAt","2026-11-07T12:00:00Z").put("visibility","private"),requestId = UUID.randomUUID().toString())
            }
            compose.runOnIdle { model.open(DiaryPage.HOME) };ready(model);compose.onNodeWithText("Всего чекинов: 4").assertExists();compose.onNodeWithText("Уникальных позиций: 3").assertExists();shot("p5-home-counts.png")
            compose.runOnIdle { model.open(DiaryPage.STATISTICS) };ready(model);assertEquals("53",model.state.value.statistics!!.getString("ratingSumQuarters"));compose.onNodeWithText("Средняя оценка · 4,42").assertExists();shot("p5-style-statistics.png")
            compose.onNodeWithText("Записи по оценке").performScrollTo();shot("p5-rating-histogram.png")
            compose.onNodeWithText("Записи по оценке").performClick();compose.onNodeWithText("4,25 · 2").performClick();ready(model);assertEquals(2,model.state.value.items.size)
            compose.runOnIdle { model.open(DiaryPage.STATISTICS) };ready(model)
            compose.onNodeWithText("Synthetic Android Stout").performScrollTo().assertTextContains("2 · 66,67%").performClick();ready(model);assertEquals(2,model.state.value.items.size);shot("p5-unique-drilldown.png")
            compose.runOnIdle { model.open(DiaryPage.DIARY,DiaryFilters(q = "цитрус",photo = "true")) };ready(model);assertEquals(1,model.state.value.items.size)
            compose.runOnIdle { model.detail(first.getString("id")) };ready(model)
            compose.waitUntil(20_000) { compose.onAllNodes(hasText("Редактировать чекин") and isEnabled()).fetchSemanticsNodes().isNotEmpty() }
            compose.onNodeWithText("Редактировать чекин").performScrollTo().performClick();compose.waitUntil(20_000) { model.state.value.page == DiaryPage.EDITOR && !model.state.value.busy };ready(model)
            compose.onNodeWithText("Оценка 0,25–5 · пусто = без оценки").performTextReplacement("5")
            closeKeyboard()
            UiDevice.getInstance(instrumentation).waitForIdle()
            // Scroll the vertical editor first. The remove button's nearest scroll parent
            // is the horizontal photo strip, which cannot move it into the viewport.
            compose.onNodeWithText("Только собственные фото или материалы, на которые у вас есть права.").performScrollTo()
            repeat(2) {
                compose.onAllNodesWithText("Убрать фото из чекина")[0].performScrollTo().assertIsDisplayed().performClick()
            }
            waitForText("0 из 4")
            compose.onNodeWithText("Сохранить изменения").performScrollTo().performClick();ready(model);assertEquals(first.getString("positionId"),model.state.value.data!!.getString("positionId"));assertEquals(20,model.state.value.data!!.getInt("ratingQuarters"));assertEquals(0,model.state.value.data!!.getJSONArray("mediaIds").length())
            compose.runOnIdle { model.open(DiaryPage.STATISTICS) };ready(model)
            assertEquals("56", model.state.value.statistics!!.getString("ratingSumQuarters"))
            compose.onNodeWithText("Записи по оценке").performScrollTo().performClick()
            compose.onNodeWithText("5 · 1").assertIsDisplayed()
            shot("p131-edited-rating.png")
            compose.onNodeWithText("Закрыть").performClick()
            // Wishlist across two API instances and removal.
            runBlocking { api.json("v1/me/wishlist/${fixture.getString("secondPositionId")}","PUT");api.invalidateDiary() }
            compose.runOnIdle { model.open(DiaryPage.WISHLIST) };ready(model);assertEquals(1,model.state.value.items.size);shot("p5-wishlist.png")
            // Cached diary remains available through a real radio transition.
            val position = runBlocking { api.json("v1/positions/${fixture.getString("positionId")}") }
            compose.runOnIdle { model.open(DiaryPage.DIARY) };ready(model)
            shell("svc wifi disable");shell("svc data disable");compose.waitUntil(15_000) { !networkReady() }
            compose.runOnIdle { model.refresh() };ready(model);assertTrue(model.state.value.offline);shot("p5-diary-offline.png")
            compose.runOnIdle { model.new(position) };ready(model)
            val draftNote = "Synthetic unsent local draft"
            val note = compose.onNodeWithText("Заметка о пиве")
            note.performTextInput(draftNote)
            closeKeyboard()
            compose.onNodeWithText("Сохранить черновик на устройстве").performScrollTo().performClick();ready(model)
            val draft = AccountStore(context).use { reopenedStore ->
                runBlocking {
                    val reopened = AccountApi(reopenedStore)
                    assertTrue(reopened.restore())
                    val drafts = reopened.drafts()
                    assertEquals(1, drafts.length())
                    drafts.getJSONObject(0)
                }
            }
            assertEquals(draftNote, draft.getString("body"))
            val draftRequestId = draft.getString("requestId")
            compose.runOnIdle { model.open(DiaryPage.DRAFTS) };ready(model);shot("p5-unsent-draft.png")
            compose.onNodeWithText("Продолжить черновик").performScrollTo().performClick();ready(model)
            note.assertTextContains(draftNote)
            val publish = compose.onNodeWithText("Проверить пиво и сохранить")
            publish.performScrollTo().performClick()
            compose.waitUntil(20_000) { !model.state.value.busy && model.state.value.error != null }
            assertTrue(model.state.value.error.orEmpty().startsWith("Нет связи"))
            assertNull(model.state.value.publishData)
            assertEquals(draftRequestId, runBlocking { api.drafts().getJSONObject(0).getString("requestId") })
            shell("svc wifi enable");shell("svc data enable");compose.waitUntil(20_000) { networkReady() }
            assertNull(runBlocking { api.json("v1/me/checkin-requests/$draftRequestId").text("checkinId") })
            publish.performScrollTo().performClick()
            ready(model)
            assertEquals(draftRequestId, model.state.value.publishData?.getString("requestId"))
            val confirm = compose.onNode(hasText("Это другое пиво") or hasText("Подтвердить проверку"))
            confirm.assertIsDisplayed().performTouchInput { doubleClick() }
            compose.waitUntil(20_000) { model.state.value.page == DiaryPage.DETAIL && !model.state.value.busy }
            val syncedId = checkNotNull(model.state.value.data).getString("id")
            assertEquals(syncedId, runBlocking { api.json("v1/me/checkin-requests/$draftRequestId").getString("checkinId") })
            assertEquals(0, runBlocking { api.drafts().length() })

            // Restore the pre-acknowledgement local snapshot to model an interrupted response.
            runBlocking { api.saveDraft(draft) }
            compose.runOnIdle { model.open(DiaryPage.DRAFTS) };ready(model)
            compose.onNodeWithText("Продолжить черновик").performScrollTo().performClick();ready(model)
            note.performScrollTo().performTextReplacement("Synthetic retry must preserve the server record")
            closeKeyboard()
            publish.performScrollTo().performClick();ready(model)
            confirm.performClick()
            compose.waitUntil(20_000) { model.state.value.page == DiaryPage.DETAIL && !model.state.value.busy }
            assertEquals(syncedId, model.state.value.data?.getString("id"))
            assertEquals(draftNote, runBlocking { api.json("v1/checkins/$syncedId").getString("body") })
            compose.runOnIdle { model.open(DiaryPage.DRAFTS) };ready(model)
            compose.onNodeWithText("Чекин уже сохранён на сервере").assertIsDisplayed()
            compose.onNodeWithText("Не отправлено").assertDoesNotExist()
            shot("p132-recovered-draft.png")
            compose.onNodeWithText("Удалить черновик").performClick();ready(model)
            compose.runOnIdle { model.open(DiaryPage.DIARY) };ready(model)
            assertFalse(model.state.value.offline)
            assertEquals(5, model.state.value.items.size)
            assertEquals(1, model.state.value.items.count { it.getString("id") == syncedId })
            compose.runOnIdle { model.detail(syncedId) };ready(model)
            compose.onNodeWithText("Удалить чекин").performScrollTo().performClick()
            compose.onNodeWithText("Удалить", useUnmergedTree = true).performClick();ready(model)
            compose.runOnIdle { model.detail(first.getString("id")) };ready(model)
            compose.onNodeWithText("Удалить чекин").performScrollTo().performClick();compose.onNodeWithText("Удалить",useUnmergedTree = true).performClick();ready(model)
            compose.runOnIdle { model.open(DiaryPage.HOME) };ready(model);assertEquals(3,model.state.value.statistics!!.getInt("totalCheckins"));assertEquals(3,model.state.value.statistics!!.getInt("uniquePositions"))
            runBlocking { api.clear() };assertEquals(0,store.drafts(ownerId).length())
        } catch(e: Throwable) {
            runCatching { shot("p5-failure.png") }
            throw AssertionError("P5_STATE=${model.state.value.page},busy=${model.state.value.busy},error=${model.state.value.error},apiStatus=${(e as? ru.krapiva.app.account.ApiFailure)?.status}\n$e",e)
        } finally { shell("svc wifi enable");shell("svc data enable");store.close() }
    }
    private suspend fun AccountApi.jsonBytesForTest(bytes: ByteArray): String = JSONObject(String(bytes("v1/media","POST",bytes,"image/png"))).getString("id")
}
