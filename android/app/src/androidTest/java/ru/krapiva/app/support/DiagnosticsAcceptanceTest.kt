package ru.krapiva.app.support

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.lifecycle.ViewModelProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import ru.krapiva.app.MainActivity
import ru.krapiva.app.account.AccountScreen
import ru.krapiva.app.account.AccountViewModel

@RunWith(AndroidJUnit4::class)
class DiagnosticsAcceptanceTest {
    @get:Rule val compose = createAndroidComposeRule<MainActivity>()

    @Test fun grantConsent() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val fixture = ParcelFileDescriptor.AutoCloseInputStream(
            instrumentation.uiAutomation.executeShellCommand("cat /data/local/tmp/p4-android.json")
        ).use { JSONObject(String(it.readBytes())) }
        lateinit var model: AccountViewModel
        compose.runOnIdle { model = ViewModelProvider(compose.activity)[AccountViewModel::class.java] }
        compose.waitUntil(25_000) { !model.state.value.busy }
        if (model.state.value.profile == null) {
            compose.runOnIdle { model.login(fixture.getString("email"), fixture.getString("password")) }
            compose.waitUntil(25_000) { model.state.value.profile != null && !model.state.value.busy }
        }
        compose.runOnIdle { model.navigate(AccountScreen.SETTINGS) }
        val label = compose.onNodeWithText("Отправлять обезличенные данные о сбоях")
        compose.waitUntil(20_000) {
            compose.onAllNodesWithText("Отправлять обезличенные данные о сбоях").fetchSemanticsNodes().isNotEmpty()
        }
        if (!label.isDisplayed()) label.performScrollTo()
        val y = label.fetchSemanticsNode().boundsInRoot.center.y
        val switches = compose.onAllNodes(isToggleable(), useUnmergedTree = true)
        val index = switches.fetchSemanticsNodes().indices.single { candidate ->
            val bounds = switches[candidate].fetchSemanticsNode().boundsInRoot
            y > bounds.top && y < bounds.bottom
        }
        val toggle = switches[index]
        toggle.assertIsOff().performClick()
        compose.waitUntil(10_000) { isOn().matches(toggle.fetchSemanticsNode()) }
    }

    @Test fun stallMainThreadForSystemAnr() {
        compose.waitForIdle()
        val app = InstrumentationRegistry.getInstrumentation().targetContext
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                SystemClock.sleep(45_000)
            }
        }
        app.registerReceiver(receiver, IntentFilter("ru.krapiva.app.ACCEPTANCE_ANR"), Context.RECEIVER_EXPORTED)
        android.util.Log.i("P127Acceptance", "ANR receiver ready")
        SystemClock.sleep(60_000)
        error("Android did not terminate the stalled app")
    }
}
