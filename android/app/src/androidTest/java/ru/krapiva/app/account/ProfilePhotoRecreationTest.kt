package ru.krapiva.app.account

import android.content.ContentValues
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Environment
import android.os.ParcelFileDescriptor
import android.provider.MediaStore
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.lifecycle.ViewModelProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import ru.krapiva.app.MainActivity
import java.util.UUID
import java.util.regex.Pattern

@RunWith(AndroidJUnit4::class)
class ProfilePhotoRecreationTest {
    @get:Rule val compose = createAndroidComposeRule<MainActivity>()

    @Test fun recreatesMainActivityWithTwoPendingNativePhotoSelections() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val device = UiDevice.getInstance(instrumentation)
        val context = instrumentation.targetContext
        val fixture = ParcelFileDescriptor.AutoCloseInputStream(
            instrumentation.uiAutomation.executeShellCommand("cat /data/local/tmp/p4-android.json"),
        ).use { JSONObject(String(it.readBytes(), Charsets.UTF_8)) }
        val initialActivity = compose.activity
        val model = compose.runOnIdle { ViewModelProvider(initialActivity)[AccountViewModel::class.java] }
        compose.waitUntil(30_000) { !model.state.value.busy }
        compose.runOnIdle { model.login(fixture.getString("email"), fixture.getString("password")) }
        compose.waitUntil(30_000) { model.state.value.screen == AccountScreen.HOME && !model.state.value.busy }
        compose.onNodeWithTag("nav-PROFILE").performClick()
        val started = android.os.SystemClock.elapsedRealtime()
        val stress = InstrumentationRegistry.getArguments().getString("p1332Rotate") == "true"
        val photo = insertSyntheticProfilePhoto()
        val latestPhoto = By.res(Pattern.compile(".*:id/icon_thumbnail"))
        val avatar = "Другой аватар · фото выбрано"
        val cover = "Другая обложка · фото выбрано"
        fun trace(phase: String) {
            if (!stress) return
            val activity = compose.activity
            compose.runOnIdle {
                val view = activity.window.decorView
                val ime = androidx.core.view.WindowInsetsCompat.Type.ime()
                val height = androidx.core.view.ViewCompat.getRootWindowInsets(view)?.getInsets(ime)?.bottom ?: 0
                android.util.Log.i("KP132Profile", "phase=$phase task=${activity.taskId} " +
                    "focus=${view.hasWindowFocus()} ime_px=$height frame_ms=${view.drawingTime}")
            }
        }
        fun awaitKeyboard() {
            val view = compose.activity.window.decorView
            compose.waitUntil(15_000) {
                compose.runOnIdle {
                    androidx.core.view.ViewCompat.getRootWindowInsets(view)
                        ?.isVisible(androidx.core.view.WindowInsetsCompat.Type.ime()) == true
                }
            }
        }
        fun pick(button: String, status: String) {
            compose.onNodeWithText(button).performScrollTo().performClick()
            checkNotNull(device.wait(Until.findObject(latestPhoto), 15_000)) { "Missing native picker thumbnail" }.click()
            assertTrue(device.wait(Until.hasObject(By.pkg(context.packageName)), 15_000))
            compose.waitUntil(20_000) { compose.onAllNodesWithText(status).fetchSemanticsNodes().isNotEmpty() }
        }
        try {
            if (stress) {
                // Same field and IME, returning to the profile without leaving the Activity.
                compose.onNodeWithText("Редактировать профиль").performScrollTo().performClick()
                val field = compose.onNodeWithText("Имя").performScrollTo()
                field.performTouchInput { click() }
                field.performTextReplacement("Контроль без фото")
                awaitKeyboard()
                trace("control_input")
                if (InstrumentationRegistry.getArguments().getString("p1332Locations") == "true") {
                    // The proxy holds only the first query. Require a real in-flight request.
                    fun counters(): JSONObject {
                        val connection = java.net.URL("http://10.0.2.2:53000/__qa__/catalog-delay")
                            .openConnection() as java.net.HttpURLConnection
                        return try {
                            connection.connectTimeout = 1_000
                            connection.readTimeout = 1_000
                            JSONObject(connection.inputStream.bufferedReader().use { it.readText() })
                        } finally { connection.disconnect() }
                    }
                    compose.onNodeWithTag("profile-country").performScrollTo().performClick()
                    val search = compose.onNodeWithText("Поиск страны")
                    search.performTextReplacement("p1332 slow country")
                    compose.waitUntil(5_000) { counters().getInt("countryStarted") == 1 }
                    search.performTextReplacement("Рос")
                    compose.waitUntil(5_000) { counters().getInt("countryCancelled") == 1 }
                    compose.waitUntil(10_000) { compose.onAllNodesWithTag("place-RU").fetchSemanticsNodes().isNotEmpty() }
                    compose.onNodeWithTag("place-RU").performClick()
                    compose.onNodeWithTag("profile-city").assertIsEnabled()
                    assertEquals(0, counters().getInt("countryForwarded"))
                    trace("country_cancelled")
                }
                compose.onNodeWithText("Отменить изменения").performScrollTo().performClick()
                compose.waitUntil(20_000) { model.state.value.screen == AccountScreen.PROFILE }
                trace("control_back")
            }
            repeat(if (stress) 10 else 1) { cycle ->
                val editedName = "Сценарий восстановления" + if (stress) " ${cycle + 1}" else ""
                compose.onNodeWithText("Редактировать профиль").performScrollTo().performClick()
                val name = compose.onNodeWithText("Имя").performScrollTo()
                if (stress) name.performTouchInput { click() }
                name.performTextReplacement(editedName)
                if (stress) {
                    awaitKeyboard()
                    trace("before_cancel")
                    compose.onNodeWithText("Выбрать аватар").performScrollTo().performClick()
                    assertTrue(device.wait(Until.hasObject(latestPhoto), 15_000))
                    device.pressBack()
                    assertTrue(device.wait(Until.hasObject(By.pkg(context.packageName)), 15_000))
                    compose.waitUntil(10_000) {
                        compose.onAllNodesWithText("Фото не выбрано. Профиль не изменён.").fetchSemanticsNodes().isNotEmpty()
                    }
                    name.performScrollTo().assertTextContains(editedName)
                    trace("cancel_return")
                    name.performTouchInput { click() }
                    awaitKeyboard()
                    trace("before_select")
                }
                pick("Выбрать аватар", avatar)
                trace("avatar_return")
                pick("Выбрать обложку", cover)
                trace("cover_return")
                if (stress) {
                    device.setOrientationLeft()
                    compose.waitUntil(10_000) { device.displayWidth > device.displayHeight }
                    compose.onNodeWithText("Имя").performScrollTo().assertTextContains(editedName)
                    compose.onNodeWithText(avatar).performScrollTo().assertIsDisplayed()
                    compose.onNodeWithText(cover).performScrollTo().assertIsDisplayed()
                    trace("landscape")
                    device.setOrientationNatural()
                    compose.waitUntil(10_000) { device.displayWidth < device.displayHeight }
                }
                val beforeRecreation = compose.activity
                compose.activityRule.scenario.recreate()
                assertNotSame(beforeRecreation, compose.activity)
                trace("recreated")
                compose.onNodeWithText("Имя").performScrollTo().assertTextContains(editedName)
                compose.onNodeWithText(avatar).performScrollTo().assertIsDisplayed()
                compose.onNodeWithText(cover).performScrollTo().assertIsDisplayed()
                compose.onNodeWithText("Сохранить").performScrollTo().performClick()
                compose.waitUntil(30_000) { model.state.value.screen == AccountScreen.PROFILE && !model.state.value.busy }
                val saved = runBlocking { model.api.json("v1/me") }
                assertEquals(editedName, saved.getString("firstName"))
                assertFalse(saved.isNull("avatarAssetId"))
                assertFalse(saved.isNull("coverAssetId"))
                assertNotEquals(saved.getString("avatarAssetId"), saved.getString("coverAssetId"))
                if (stress) android.util.Log.i("KPAccount", "stage=rotation_saved ms=" +
                    (android.os.SystemClock.elapsedRealtime() - started))
            }
        } finally {
            if (stress) device.unfreezeRotation()
            context.contentResolver.delete(photo, null, null)
        }
    }
}

@RunWith(AndroidJUnit4::class)
class ProfilePhotoProcessFixture {
    @Test fun insertsPhotoForTheExternalProcessDeathScenario() {
        insertSyntheticProfilePhoto()
    }
}

internal fun insertSyntheticProfilePhoto(): Uri {
    val resolver = InstrumentationRegistry.getInstrumentation().targetContext.contentResolver
    val values = ContentValues().apply {
        put(MediaStore.Images.Media.DISPLAY_NAME, "p3-synthetic-${UUID.randomUUID()}.png")
        put(MediaStore.Images.Media.MIME_TYPE, "image/png")
        put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/KraPivaP3")
        put(MediaStore.Images.Media.DATE_TAKEN, System.currentTimeMillis())
        put(MediaStore.Images.Media.IS_PENDING, 1)
    }
    val uri = checkNotNull(resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values))
    val bitmap = Bitmap.createBitmap(32, 24, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.rgb(245, 166, 35)) }
    try {
        checkNotNull(resolver.openOutputStream(uri)).use { check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, it)) }
        resolver.update(uri, ContentValues().apply { put(MediaStore.Images.Media.IS_PENDING, 0) }, null, null)
    } finally {
        bitmap.recycle()
    }
    return uri
}
