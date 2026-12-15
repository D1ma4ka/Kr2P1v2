package ru.krapiva.app.social

import android.content.Context
import android.content.ContextWrapper
import android.graphics.Bitmap
import androidx.compose.runtime.*
import android.graphics.Canvas
import android.view.View
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.*
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.account.AccountStore
import ru.krapiva.app.designsystem.*
import ru.krapiva.app.offline.FriendRequestNotices
import java.io.File
import java.util.UUID
import javax.crypto.KeyGenerator
import javax.crypto.spec.SecretKeySpec

@RunWith(RobolectricTestRunner::class)
@Config(sdk=[36], qualifiers="w400dp-h850dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class FriendsEvidenceTest {
    @get:Rule val ui = createComposeRule()
    private val dir = requireNotNull(System.getenv("KRAPIVA_FRIENDS_QA"))
    // Use an ephemeral AES key because Robolectric has no hardware AndroidKeyStore.
    private val key by lazy {
        val file = File(dir, "test-key")
        if (!file.exists()) file.writeBytes(KeyGenerator.getInstance("AES").generateKey().encoded)
        SecretKeySpec(file.readBytes(), "AES")
    }

    private fun store(owner: String): AccountStore {
        val context = object : ContextWrapper(ApplicationProvider.getApplicationContext<Context>()) {
            override fun getNoBackupFilesDir(): File = File(dir, owner).apply { mkdirs() }
        }
        return AccountStore(context).also {
            AccountStore::class.java.getDeclaredField("key\$delegate").apply { isAccessible = true }.set(it, lazyOf(key))
        }
    }

    private lateinit var screen: View
    fun shot(name: String) {
        ui.waitForIdle()
        val bitmap = ui.runOnIdle {
            Bitmap.createBitmap(screen.width, screen.height, Bitmap.Config.ARGB_8888).also { screen.draw(Canvas(it)) }
        }
        File("$dir/shots/$name.png").outputStream().use {
            check(bitmap.compress(Bitmap.CompressFormat.PNG,100,it))
        }
    }
    fun waitText(text: String) {
        ui.waitUntil(15000) { ui.onAllNodesWithText(text,substring=true).fetchSemanticsNodes().isNotEmpty() }
    }
    @Test fun journey() {
        val data = JSONObject(File("$dir/session.json").readText())
        val a = data.getJSONObject("a")
        val b = data.getJSONObject("b")
        val api = AccountApi(store("a"))
        val second = AccountApi(store("b"))
        val id = b.getString("userId")
        runBlocking {
            second.accept(b)
            api.accept(a)
        }
        val mode = mutableStateOf(ThemeMode.LIGHT)
        val showNotices = mutableStateOf(false)
        val model = SocialViewModel(api) { error("expired") }
        ui.setContent {
            screen = LocalView.current
            KraPivaTheme(mode.value) {
                if (showNotices.value) {
                    KraPivaBackdrop { androidx.compose.foundation.layout.Column { FriendRequestNotices(second,0) } }
                } else {
                    SocialApp(api, a.getString("userId"), {}, {}, {}, {},
                        initialPage = SocialPage.FRIENDS, providedModel = model)
                }
            }
        }
        waitText("Друзей пока нет")
        ui.onNodeWithText("Поиск").performClick()
        waitText("@masterbear")
        shot("recommendations-light")
        val query=ui.onNodeWithTag("friend-query")
        query.performTextReplacement("m")
        waitText("хотя бы два")
        val start=System.nanoTime()
        query.performTextReplacement("ma")
        waitText("@masterbear")
        println("ma visible ms="+(System.nanoTime()-start)/1000000)
        ui.runOnIdle {mode.value=ThemeMode.DARK}
        shot("search-dark")
        query.performTextReplacement("slow")
        ui.waitUntil(5000) {
            query.fetchSemanticsNode()
            File(dir, "slow-started").exists()
        }
        query.assertIsEnabled().performTextReplacement("masterber")
        waitText("@masterbear")
        ui.waitUntil(5000) { File(dir, "slow-finished").exists() }
        ui.onNodeWithText("@masterbear").assertIsDisplayed()
        query.performTextReplacement("zznomatches")
        waitText("Никого не нашли")
        shot("empty-dark")
        query.performTextReplacement("offline")
        waitText("Нет связи")
        shot("offline-dark")
        query.performTextReplacement("@MasterBear")
        waitText("@masterbear")
        ui.onNodeWithText("@masterbear").performClick()
        waitText("Профиль пользователя")
        waitText("Заблокировать пользователя")
        check(model.state.value.data?.getString("userId")==id)
        ui.onNodeWithText("Назад").performClick()
        waitText("Добавить в друзья")
        ui.onNodeWithText("Добавить в друзья").performClick()
        waitText("Заявка отправлена")
        shot("pending-dark")
        ui.runOnIdle { showNotices.value = true; mode.value = ThemeMode.LIGHT }
        waitText("Заявка в друзья")
        shot("incoming-light")
        ui.onNodeWithText("Принять").performClick()
        ui.waitUntil(15000) { ui.onAllNodesWithText("Принять").fetchSemanticsNodes().isEmpty() }
        runBlocking {
            check(second.json("v1/friends").getJSONArray("items").getJSONObject(0).getString("userId")==a.getString("userId"))
            second.json("v1/checkins","POST",JSONObject().put("positionId",data.getString("position")).put("body","Чекин Михаила").put("visibility","friends").put("occurredAt","2026-11-07T10:00:00Z").put("ratingQuarters",16).put("mediaIds",org.json.JSONArray()),requestId=UUID.randomUUID().toString())
        }
        File(dir, "first-pid").writeText(File("/proc/self/stat").readText().substringBefore(" ").toLong().toString())
    }

    @Test fun afterRestart() {
        check(File(dir, "first-pid").readText().toLong() != File("/proc/self/stat").readText().substringBefore(" ").toLong())
        val restored = AccountApi(store("a"))
        val second = AccountApi(store("b"))
        runBlocking {
            check(restored.restore())
            check(second.restore())
            check(restored.ownerId() != second.ownerId())
        }
        val again = SocialViewModel(restored) { error("expired") }
        ui.setContent {
            screen = LocalView.current
            KraPivaTheme(ThemeMode.LIGHT) {
                SocialApp(restored, checkNotNull(restored.ownerId()), {}, {}, {}, {},
                    initialPage = SocialPage.FRIENDS, providedModel = again)
            }
        }
        waitText("Удалить из друзей")
        check(again.state.value.items.single().getString("userId") == second.ownerId())
        shot("friends-light")
        ui.runOnIdle {again.open(SocialPage.FEED)}
        waitText("Чекин Михаила")
        ui.runOnIdle {again.selectFeed(FeedScope.FRIENDS)}
        waitText("Чекин Михаила")
        shot("feed-light")
        ui.runOnIdle {again.open(SocialPage.FRIENDS)}
        waitText("Удалить из друзей")
        ui.onNodeWithText("Удалить из друзей").performClick()
        ui.onNodeWithText("Удалить").performClick()
        waitText("Друзей пока нет")
        runBlocking {check(second.json("v1/friends").getJSONArray("items").length()==0)}
    }
}
