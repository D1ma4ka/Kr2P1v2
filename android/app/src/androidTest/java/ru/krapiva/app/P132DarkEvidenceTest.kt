package ru.krapiva.app

import android.app.Application
import android.graphics.Color
import android.os.ParcelFileDescriptor
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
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

@RunWith(AndroidJUnit4::class)
class P132DarkEvidenceTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    @Test fun populatedHomePositionEditorAndFeedInDarkTheme() {
        val series = InstrumentationRegistry.getArguments().getString("p132DarkEvidence")
        assumeTrue(series == "before" || series == "after")
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val fixture = ParcelFileDescriptor.AutoCloseInputStream(
            instrumentation.uiAutomation.executeShellCommand("cat /data/local/tmp/p61-android.json"),
        ).use { JSONObject(String(it.readBytes(), Charsets.UTF_8)) }
        AccountStore(context).use { it.clear() }
        val model = AccountViewModel(context.applicationContext as Application)
        compose.setContent { KraPivaTheme(ThemeMode.DARK) { AccountApp(model) } }
        compose.waitUntil(30_000) { !model.state.value.busy && model.state.value.screen != AccountScreen.RESTORING }
        compose.runOnIdle { model.login(fixture.getString("email"), fixture.getString("password")) }
        compose.waitUntil(30_000) { !model.state.value.busy && model.state.value.profile != null }

        fun visible(matcher: SemanticsMatcher): SemanticsNodeInteraction {
            compose.waitUntil(30_000) { compose.onAllNodes(matcher).fetchSemanticsNodes().isNotEmpty() }
            val node = compose.onAllNodes(matcher).onFirst()
            if (!node.isDisplayed()) node.performScrollTo()
            return node.assertIsDisplayed()
        }
        fun screenshot(screen: String) {
            compose.waitForIdle()
            TestEvidence.screenshot("p132-dark-comparison-$series-$screen.png") { frame ->
                Color.luminance(frame.getPixel(frame.width * 63 / 64, frame.height / 6)) < 0.35f
            }
        }
        visible(hasTestTag("home-latest"))
        screenshot("home")

        compose.runOnIdle { model.openPosition(fixture.getString("positionId")) }
        visible(hasText("Проверено по источнику"))
        val checkin = visible(hasText("Сделать чекин") and hasClickAction())
        screenshot("position")

        checkin.performClick()
        visible(hasText("Новый чекин"))
        screenshot("editor")

        compose.runOnIdle { model.navigate(AccountScreen.SOCIAL) }
        compose.waitUntil(30_000) {
            compose.onAllNodesWithText("Тёплый вечер в хорошей компании").fetchSemanticsNodes().isNotEmpty()
        }
        visible(hasContentDescription("Фото в ленте"))
        screenshot("feed")
    }
}
