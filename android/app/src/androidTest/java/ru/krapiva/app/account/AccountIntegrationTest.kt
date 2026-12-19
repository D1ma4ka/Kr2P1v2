package ru.krapiva.app.account

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import ru.krapiva.app.BuildConfig
import ru.krapiva.app.designsystem.KraPivaTheme
import ru.krapiva.app.designsystem.ThemeMode
import java.net.URL
import java.util.UUID
import android.os.ParcelFileDescriptor
import ru.krapiva.app.TestEvidence
import android.util.Log
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import androidx.lifecycle.viewmodel.compose.viewModel
import java.util.regex.Pattern

/** Real local HTTP+PostgreSQL+SMTP. Never targets staging/production or external mail. */
@RunWith(AndroidJUnit4::class)
class AccountIntegrationTest {
    @get:Rule val compose = createComposeRule()
    @get:Rule val progress = ru.krapiva.app.ProgressTrace()
    private fun stage(name: String) = progress.mark(name)

    private fun mailpit(path: String): JSONObject {
        val connection = URL("http://10.0.2.2:58025/api/v1/$path").openConnection() as java.net.HttpURLConnection
        return try {
            connection.connectTimeout = 5_000
            connection.readTimeout = 10_000
            connection.inputStream.bufferedReader().use { JSONObject(it.readText()) }
        } finally { connection.disconnect() }
    }

    private fun screenshot(name: String) {
        compose.waitForIdle()
        TestEvidence.screenshot(name)
    }
    private fun shell(command: String) {
        ParcelFileDescriptor.AutoCloseInputStream(InstrumentationRegistry.getInstrumentation().uiAutomation.executeShellCommand(command)).use { it.readBytes() }
    }
    private fun networkReady(): Boolean = runCatching {
        val connection = URL("http://10.0.2.2:53000/health/ready").openConnection() as java.net.HttpURLConnection
        try { connection.connectTimeout = 1000; connection.readTimeout = 1000; connection.responseCode == 200 }
        finally { connection.disconnect() }
    }.getOrDefault(false)
    private fun pickLatestPhoto(button: String, selected: String) {
        compose.onNodeWithText(button).performScrollTo().performClick()
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        val thumbnail = device.wait(Until.findObject(By.res(Pattern.compile(".*:id/icon_thumbnail"))), 15_000)
        assertNotNull("The actual Android photo picker must show the synthetic image", thumbnail)
        thumbnail.click()
        try {
            assertTrue("Photo picker must return to the app", device.wait(Until.hasObject(By.pkg(InstrumentationRegistry.getInstrumentation().targetContext.packageName)), 15_000))
            compose.waitUntil(15_000) { compose.onAllNodesWithText(selected).fetchSemanticsNodes().isNotEmpty() }
        }
        catch (error: Throwable) {
            val currentPackage = device.currentPackageName.orEmpty()
            if (currentPackage.contains("providers.media")) TestEvidence.screenshot("p3-picker-result-timeout.png")
            throw AssertionError("Native picker result for '$button' missing; visible package=$currentPackage", error)
        }
    }

    private fun cancelAvatarPicker(device: UiDevice, packageName: String) {
        compose.onNodeWithText("Выбрать аватар").performScrollTo().performClick()
        val thumbnail = By.res(Pattern.compile(".*:id/icon_thumbnail"))
        assertTrue("Wait for the native picker before cancelling it", device.wait(Until.hasObject(thumbnail), 15_000))
        device.pressBack()
        assertTrue("Cancelled picker must return to the app", device.wait(Until.hasObject(By.pkg(packageName)), 15_000))
        compose.waitUntil(10_000) {
            compose.onAllNodesWithText("Фото не выбрано. Профиль не изменён.").fetchSemanticsNodes().isNotEmpty()
        }
    }
    private fun choosePlace(
        kind: String, label: String, query: String, id: String,
        keyboard: androidx.compose.ui.platform.SoftwareKeyboardController?
    ) {
        stage("open_$kind")
        compose.onNodeWithTag("profile-$kind").performScrollTo().performClick()
        stage("query_$kind")
        compose.onNodeWithText(label).performTextReplacement(query)
        compose.runOnIdle { keyboard?.hide() }
        compose.waitUntil(25_000) { compose.onAllNodesWithTag("place-$id").fetchSemanticsNodes().isNotEmpty() }
        stage("result_$kind")
        if (id in setOf("RU", "524901")) screenshot("p102-$kind-search.png")
        compose.onNodeWithTag("place-$id").performClick()
    }

    @Test fun androidAccountFlowAndCacheIsolation() {
        check(BuildConfig.API_ENVIRONMENT == "development" && BuildConfig.API_BASE_URL.startsWith("http://10.0.2.2:"))
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        stage("start")
        val store = AccountStore(context)
        store.clear()
        val email = "android${UUID.randomUUID().toString().replace("-", "")}@example.invalid"
        val password = "Synthetic Android password!"
        val handle = "android_" + UUID.randomUUID().toString().replace("-", "").take(12)
        val coreOnly = InstrumentationRegistry.getArguments().getString("krapivaCoreOnly") == "true"
        lateinit var model: AccountViewModel
        var keyboard: androidx.compose.ui.platform.SoftwareKeyboardController? = null
        var theme by mutableStateOf(ThemeMode.SYSTEM)
        val restoration = StateRestorationTester(compose)
        val stressPicker = InstrumentationRegistry.getArguments().getString("p132ProfileTransitions") == "true"
        lateinit var composeView: android.view.View
        restoration.setContent {
            keyboard = androidx.compose.ui.platform.LocalSoftwareKeyboardController.current
            composeView = androidx.compose.ui.platform.LocalView.current
            model = viewModel()
            KraPivaTheme(theme, { theme = it }) { AccountApp(model) }
        }
        compose.waitUntil(15_000) { compose.onAllNodesWithText("Создать аккаунт").fetchSemanticsNodes().isNotEmpty() }
        screenshot("p3-welcome.png")
        compose.onNodeWithText("Создать аккаунт").performScrollTo().performClick()
        compose.onNodeWithText("E-mail").performTextReplacement(email)
        compose.onNodeWithText("Никнейм").performTextInput(handle)
        compose.onNodeWithText("Пароль — от 8 символов").performTextInput(password)
        compose.onNodeWithText("Повторите пароль").performTextInput(password)
        compose.onNode(isToggleable()).performScrollTo().performClick()
        stage("register")
        activate("Зарегистрироваться", keyboard)
        waitForScreen(model, AccountScreen.VERIFY, 35_000)
        screenshot("p101-verify-countdown.png")
        stage("verify_mail")
        val code = runBlocking {
            val messages = mailpit("search?query=to:$email").getJSONArray("messages")
            val message = mailpit("message/${messages.getJSONObject(0).getString("ID")}")
            Regex("Код подтверждения: ([0-9]{6})").find(message.getString("Text"))!!.groupValues[1]
        }
        stage("verify_code")
        compose.onNodeWithText("Код из 6 цифр").performTextReplacement(code)
        // Wait for token-driven enabled semantics and native IME layout before the physical click.
        compose.waitUntil(15_000) { compose.onAllNodes(hasText("Подтвердить") and isEnabled()).fetchSemanticsNodes().isNotEmpty() }
        // Close IME before measuring visibility: insets settle independently of Compose.
        compose.runOnIdle { keyboard?.hide() }
        UiDevice.getInstance(InstrumentationRegistry.getInstrumentation()).waitForIdle()
        compose.waitForIdle()
        compose.onNodeWithText("Подтвердить").performScrollTo()
        compose.waitForIdle()
        UiDevice.getInstance(InstrumentationRegistry.getInstrumentation()).waitForIdle()
        compose.onNodeWithText("Подтвердить").assertIsDisplayed().assertIsEnabled()
            .performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnClick) { click -> assertTrue(click()) }
        try { compose.waitUntil(20_000) { model.state.value.screen == AccountScreen.HOME && !model.state.value.busy } }
        catch(error: Throwable) { throw AssertionError("P3_VERIFY_STATE=${model.state.value.screen},busy=${model.state.value.busy},error=${model.state.value.error}",error) }
        compose.onNodeWithTag("home-settings").assertIsDisplayed()
        screenshot("p102-home-settings.png")
        compose.onNodeWithTag("home-settings").performClick()
        for (mode in ThemeMode.entries) {
            compose.runOnIdle { theme = mode }
            compose.onNodeWithText("Настройки").performScrollTo().assertIsDisplayed()
            screenshot("p102-settings-${mode.name.lowercase()}.png")
        }
        stage("editor")
        compose.onNodeWithText("Имя, аватар и информация о себе").performScrollTo().performClick()
        waitForScreen(model, AccountScreen.EDIT, 20_000)
        stage("editor_fields")
        compose.onNodeWithText("Никнейм").assertExists()
        compose.onNodeWithText("Имя").performScrollTo().performTextReplacement("Дарья 李")
        compose.onNodeWithText("Фамилия").performScrollTo().performTextReplacement("Стрельцова")
        stage("gender")
        compose.onNodeWithTag("profile-choice-Пол").performScrollTo().assertTextContains("Не указывать").performClick()
        compose.onNodeWithText("Женский").performClick()
        compose.onNodeWithTag("profile-city").assertIsNotEnabled()
        choosePlace("country", "Поиск страны", "Рос", "RU", keyboard)
        choosePlace("city", "Поиск города", "Мос", "524901", keyboard)
        stage("links")
        compose.onNodeWithText("Биография").performScrollTo().performTextReplacement("Крафт 🍻")
        compose.onNodeWithText("Telegram").performScrollTo().performTextReplacement("https://t.me/kra_profile")
        compose.runOnIdle { keyboard?.hide() }
        val linkVisibility = compose.onNodeWithTag("profile-choice-Видимость · Telegram")
        linkVisibility.performScrollTo().performClick()
        compose.onNodeWithText("Друзья").performClick()
        restoration.emulateSavedInstanceStateRestore()
        compose.onNodeWithText("Telegram").performScrollTo().assertTextContains("https://t.me/kra_profile")
        linkVisibility.performScrollTo().assertTextContains("Друзья")
        for (mode in ThemeMode.entries) {
            compose.runOnIdle { theme = mode }
            compose.onNodeWithText("Редактирование профиля").performScrollTo().assertIsDisplayed()
            screenshot("p102-profile-${mode.name.lowercase()}.png")
            compose.onNodeWithText("Untappd").performScrollTo().assertIsDisplayed()
            screenshot("p102-social-${mode.name.lowercase()}.png")
        }
        stage("save_profile")
        activate("Сохранить", keyboard)
        waitForScreen(model, AccountScreen.PROFILE, 20_000)
        compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText("Moscow", substring = true))
        compose.onNodeWithText("Moscow", substring = true).assertIsDisplayed()
        stage("profile_saved")
        screenshot("p3-profile.png")
        Log.i("KP132Profile", "Text profile saved; reopening editor for the city picker")
        compose.onNode(hasScrollToIndexAction()).performScrollToIndex(0)
        compose.onNodeWithText("Редактировать профиль").performClick()
        choosePlace("city", "Поиск города", "Санкт", "498817", keyboard)
        compose.onNodeWithText("Отменить изменения").performScrollTo().performClick()
        compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText("Moscow", substring = true))
        compose.onNodeWithText("Moscow", substring = true).assertIsDisplayed()
        Log.i("KP132Profile", "Cancelled city change; persisted city is still visible")
        // Reconstruct the actual Android repository/store, then fetch persistent server data.
        lateinit var userId: String
        lateinit var coverId: String
        runBlocking {
            val reopened = AccountApi(AccountStore(context))
            assertTrue(reopened.restore())
            val profile = reopened.json("v1/me")
            assertEquals("Moscow", profile.getString("city"))
            assertEquals(524901, profile.getInt("cityId"))
            assertEquals("RU", profile.getString("countryId"))
            assertEquals("Дарья 李", profile.getString("firstName"))
            assertEquals("Стрельцова", profile.getString("lastName"))
            assertEquals("Крафт 🍻", profile.getString("bio"))
            assertEquals("Женский", profile.getString("gender"))
            assertEquals("https://t.me/kra_profile", profile.getJSONObject("socialLinks").getJSONObject("telegram").getString("url"))
            assertEquals("friends", profile.getJSONObject("socialLinks").getJSONObject("telegram").getString("visibility"))
            assertEquals("Moscow", reopened.cached()!!.getString("city"))
            userId = profile.getString("userId")
            assertNull(store.cached(UUID.randomUUID().toString()))
            val session = store.session()!!
            val file = java.io.File(context.noBackupFilesDir, "session.enc").readBytes().toString(Charsets.ISO_8859_1)
            assertFalse(file.contains(session.getString("accessToken")))
        }
        if (coreOnly) {
            reloginAfterPasswordReset(model, email, handle, keyboard)
            store.close()
            return
        }
        stage("picker")
        val photo = insertSyntheticProfilePhoto()
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        try {
            for (attempt in 1..3) {
                Log.i("KP132Profile", "Pass $attempt: profile to editor with keyboard input")
                compose.onNode(hasScrollToIndexAction()).performScrollToIndex(0)
                stage("open_editor")
                compose.onNodeWithText("Редактировать профиль").performScrollTo()
                    .assertIsDisplayed().assertIsEnabled().performClick()
                waitForScreen(model, AccountScreen.EDIT, 20_000)
                stage("edit_ready")
                val nameInput = compose.onNodeWithText("Имя").performScrollTo()
                    .assertIsDisplayed().assertIsEnabled()
                if (stressPicker && attempt == 1) nameInput.performTouchInput { click() }
                nameInput.performTextReplacement("Дарья 李")
                if (stressPicker && attempt == 1) {
                    compose.waitUntil(15_000) {
                        compose.runOnIdle {
                            androidx.core.view.ViewCompat.getRootWindowInsets(composeView)
                                ?.isVisible(androidx.core.view.WindowInsetsCompat.Type.ime()) == true
                        }
                    }
                    Log.i("KP132Profile", "Open native picker while the IME is visible")
                } else compose.runOnIdle { keyboard?.hide() }
                Log.i("KP132Profile", "Pass $attempt: launch and cancel native avatar picker")
                stage("cancel_picker")
                cancelAvatarPicker(device, context.packageName)
                compose.onNodeWithText("Имя").performScrollTo().assertTextContains("Дарья 李")
                if (attempt < 3) {
                    compose.onNodeWithText("Отменить изменения").performScrollTo().performClick()
                    waitForScreen(model, AccountScreen.PROFILE, 20_000)
                }
            }
            stage("select_photos")
            Log.i("KP132Profile", "Select and save avatar and cover")
            pickLatestPhoto("Выбрать аватар", "Другой аватар · фото выбрано")
            pickLatestPhoto("Выбрать обложку", "Другая обложка · фото выбрано")
            if (stressPicker) {
                Log.i("KP132Profile", "Restore the editor with both native photo results")
                restoration.emulateSavedInstanceStateRestore()
                compose.onNodeWithText("Имя").performScrollTo().assertTextContains("Дарья 李")
                compose.onNodeWithText("Другой аватар · фото выбрано").performScrollTo().assertIsDisplayed()
                compose.onNodeWithText("Другая обложка · фото выбрано").performScrollTo().assertIsDisplayed()
            }
            compose.onNodeWithText("Сохранить").performScrollTo().performClick()
            waitForScreen(model, AccountScreen.PROFILE, 20_000)
        } finally {
            context.contentResolver.delete(photo, null, null)
        }
        compose.waitUntil(20_000) { compose.onAllNodesWithContentDescription("Аватар профиля").fetchSemanticsNodes().isNotEmpty() }
        compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasContentDescription("Обложка профиля"))
        compose.onNodeWithContentDescription("Обложка профиля").performClick()
        compose.waitUntil(15_000) { compose.onAllNodesWithContentDescription("Просмотр фото").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithContentDescription("Просмотр фото").assertIsDisplayed()
        compose.onNodeWithText("Закрыть").performClick()
        runBlocking {
            val reopened = AccountApi(AccountStore(context)); assertTrue(reopened.restore())
            val saved = reopened.json("v1/me")
            coverId = saved.getString("coverAssetId")
            assertNotEquals(saved.getString("avatarAssetId"), saved.getString("coverAssetId"))
            val thumbnail = reopened.photo(saved.getString("avatarAssetId"))!!
            assertEquals(32, android.graphics.BitmapFactory.decodeByteArray(thumbnail, 0, thumbnail.size).width)
            assertNotNull(store.photo(userId, saved.getString("avatarAssetId")))
        }
        compose.onNode(hasScrollToIndexAction()).performScrollToIndex(0)
        compose.onNodeWithContentDescription("Аватар профиля").performClick()
        compose.waitUntil(15_000) { compose.onAllNodesWithText("Фото профиля").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("Закрыть").performClick()
        screenshot("p3-profile-photos.png")
        // A second real DELETE path: removing only the cover keeps the avatar
        // and makes the old media unavailable on the server after Save.
        compose.onNodeWithText("Редактировать профиль").performScrollTo().performClick()
        stage("delete_cover")
        compose.onNodeWithText("Удалить обложку").performScrollTo().performClick()
        compose.onNodeWithText("Сохранить").performScrollTo().performClick()
        waitForScreen(model, AccountScreen.PROFILE, 20_000)
        compose.onNodeWithContentDescription("Аватар профиля").assertExists()
        compose.onNodeWithContentDescription("Обложка профиля").assertDoesNotExist()
        runBlocking {
            val reopened = AccountApi(AccountStore(context)); assertTrue(reopened.restore())
            assertTrue(reopened.json("v1/me").isNull("coverAssetId"))
            val missing = runCatching { reopened.bytes("v1/media/$coverId") }.exceptionOrNull()
            assertTrue("Removed cover is deleted by the real API", missing is ApiFailure && missing.status == 404)
        }
        try {
            stage("offline")
            shell("svc wifi disable"); shell("svc data disable")
            compose.waitUntil(20_000) { !networkReady() }
            compose.runOnIdle(model::refresh)
            compose.waitUntil(40_000) { !model.state.value.busy && model.state.value.offline }
            compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText("Нет связи. Показана сохранённая копия профиля."))
            compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText("Moscow", substring = true))
            compose.onNodeWithText("Moscow", substring = true).assertIsDisplayed()
        } finally { shell("svc data enable"); shell("svc wifi enable") }
        stage("restore_network")
        compose.waitUntil(30_000) { networkReady() }
        compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText("Обновить профиль"))
        compose.onNodeWithText("Обновить профиль").performClick()
        compose.waitUntil(30_000) { !model.state.value.busy && !model.state.value.offline }
        reloginAfterPasswordReset(model, email, handle, keyboard) {
            assertNull(store.cached(userId))
            assertNull(store.session())
        }
        if (stressPicker) {
            stage("switch_account")
            val second = ParcelFileDescriptor.AutoCloseInputStream(
                InstrumentationRegistry.getInstrumentation().uiAutomation.executeShellCommand("cat /data/local/tmp/p4-android.json")
            ).use { JSONObject(String(it.readBytes(), Charsets.UTF_8)) }
            val localDraftId = UUID.randomUUID().toString()
            val unsavedName = "Имя только в черновике"
            compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText("Редактировать профиль"))
            compose.onNodeWithText("Редактировать профиль").performClick()
            compose.onNodeWithText("Имя").performScrollTo().performTextReplacement(unsavedName)
            runBlocking {
                model.api.saveDraft(JSONObject().put("draftId", localDraftId).put("body", unsavedName))
            }
            compose.runOnIdle(model::logout)
            waitForScreen(model, AccountScreen.LOGIN, 30_000)
            compose.runOnIdle { model.login(second.getString("email"), second.getString("password")) }
            waitForScreen(model, AccountScreen.HOME, 30_000)
            assertNotEquals(userId, model.state.value.profile!!.getString("userId"))
            compose.onNodeWithTag("nav-PROFILE").performClick()
            compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText("Редактировать профиль"))
            compose.onNodeWithText("Редактировать профиль").performClick()
            val name = compose.onNodeWithText("Имя").performScrollTo().fetchSemanticsNode()
            assertNotEquals(unsavedName, name.config[androidx.compose.ui.semantics.SemanticsProperties.EditableText].text)
            runBlocking {
                val visibleDraftIds = model.api.drafts()
                assertFalse((0 until visibleDraftIds.length()).any {
                    visibleDraftIds.getJSONObject(it).getString("draftId") == localDraftId
                })
                assertEquals(unsavedName, store.drafts(userId).getJSONObject(0).getString("body"))
            }
            Log.i("KP132Profile", "Account switch preserved owner draft and kept it out of the other account")
        }
        stage("finished")
        store.close()
    }

    private fun waitForScreen(model: AccountViewModel, screen: AccountScreen, timeoutMs: Long) {
        try {
            compose.waitUntil(timeoutMs) { model.state.value.screen == screen && !model.state.value.busy }
        } catch (error: Throwable) {
            val state = model.state.value
            throw AssertionError("Expected $screen, found ${state.screen}, busy=${state.busy}, error=${state.error}", error)
        }
    }

    private fun activate(label: String, keyboard: androidx.compose.ui.platform.SoftwareKeyboardController?) {
        compose.runOnIdle { keyboard?.hide() }
        val target = compose.onNodeWithText(label)
        compose.waitUntil(10_000) {
            compose.onAllNodesWithText(label).fetchSemanticsNodes().size == 1 &&
                target.performScrollTo().isDisplayed()
        }
        target.assertIsEnabled()
            .performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnClick) { assertTrue(it()) }
    }

    private fun reloginAfterPasswordReset(
        model: AccountViewModel, email: String, handle: String,
        keyboard: androidx.compose.ui.platform.SoftwareKeyboardController?,
        afterLogout: () -> Unit = {},
    ) {
        compose.onNodeWithTag("nav-HOME").performClick()
        compose.onNodeWithTag("home-settings").assertIsDisplayed().performClick()
        waitForScreen(model, AccountScreen.SETTINGS, 20_000)
        stage("logout")
        activate("Выйти из аккаунта", keyboard)
        waitForScreen(model, AccountScreen.LOGIN, 30_000)
        afterLogout()
        compose.onNodeWithText("Забыли пароль?").performScrollTo().performClick()
        compose.onNodeWithText("E-mail").performTextReplacement(email)
        activate("Получить код", keyboard)
        waitForScreen(model, AccountScreen.RESET, 30_000)
        stage("reset_mail")
        val resetCode = runBlocking {
            val messages = mailpit("search?query=to:$email").getJSONArray("messages")
            val message = mailpit("message/${messages.getJSONObject(0).getString("ID")}")
            Regex("Код восстановления: ([0-9]{6})").find(message.getString("Text"))!!.groupValues[1]
        }
        compose.onNodeWithText("Код из 6 цифр").performTextReplacement(resetCode)
        compose.onNodeWithText("Пароль — от 8 символов").performScrollTo().performTextInput("New synthetic Android password!")
        compose.onNodeWithText("Повторите пароль").performScrollTo().performTextInput("New synthetic Android password!")
        stage("reset_password")
        activate("Сменить пароль", keyboard)
        waitForScreen(model, AccountScreen.LOGIN, 30_000)
        compose.onNodeWithText("Почта или никнейм").performTextReplacement(email)
        compose.onNodeWithText("Пароль — от 8 символов").performScrollTo().performTextInput("New synthetic Android password!")
        stage("relogin")
        activate("Войти", keyboard)
        waitForScreen(model, AccountScreen.HOME, 35_000)
        compose.onNodeWithTag("nav-PROFILE").performClick()
        compose.onNodeWithText("@$handle").assertExists()
        compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText("Moscow", substring = true))
        compose.onNodeWithText("Moscow", substring = true).performScrollTo().assertIsDisplayed()
        stage("restored")
        screenshot("p3-reset-login.png")
    }
}
