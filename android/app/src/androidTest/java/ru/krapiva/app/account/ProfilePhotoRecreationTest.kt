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
        compose.onNodeWithText("Редактировать профиль").performScrollTo().performClick()
        val editedName = "Сценарий восстановления"
        compose.onNodeWithText("Имя").performScrollTo().performTextReplacement(editedName)

        val photo = insertSyntheticProfilePhoto()
        val latestPhoto = By.res(Pattern.compile(".*:id/icon_thumbnail"))
        val avatar = "Другой аватар · фото выбрано"
        val cover = "Другая обложка · фото выбрано"
        fun pick(button: String, status: String) {
            compose.onNodeWithText(button).performScrollTo().performClick()
            checkNotNull(device.wait(Until.findObject(latestPhoto), 15_000)) { "Missing native picker thumbnail" }.click()
            assertTrue(device.wait(Until.hasObject(By.pkg(context.packageName)), 15_000))
            compose.waitUntil(20_000) { compose.onAllNodesWithText(status).fetchSemanticsNodes().isNotEmpty() }
        }
        try {
            pick("Выбрать аватар", avatar)
            pick("Выбрать обложку", cover)
            compose.activityRule.scenario.recreate()
            assertNotSame(initialActivity, compose.activity)
            compose.onNodeWithText("Имя").performScrollTo().assertTextContains(editedName)
            compose.onNodeWithText(avatar).performScrollTo().assertIsDisplayed()
            compose.onNodeWithText(cover).performScrollTo().assertIsDisplayed()
            compose.onNodeWithText("Сохранить").performScrollTo().performClick()
            compose.waitUntil(30_000) { model.state.value.screen == AccountScreen.PROFILE && !model.state.value.busy }
            val saved = runBlocking { model.api.json("v1/me") }
            assertEquals(editedName, saved.getString("firstName"))
            assertFalse(saved.isNull("avatarAssetId"))
            assertFalse(saved.isNull("coverAssetId"))
        } finally {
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
