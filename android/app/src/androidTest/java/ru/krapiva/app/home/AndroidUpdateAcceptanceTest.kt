package ru.krapiva.app.home

import android.os.ParcelFileDescriptor
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.lifecycle.ViewModelProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import ru.krapiva.app.MainActivity
import ru.krapiva.app.TestEvidence
import ru.krapiva.app.account.AccountScreen
import ru.krapiva.app.account.AccountViewModel

@RunWith(AndroidJUnit4::class)
class AndroidUpdateAcceptanceTest {
    @get:Rule val compose = createAndroidComposeRule<MainActivity>()

    @Test fun recommendedBuildSupportsNotesAndDismissalAcrossNavigation() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        assumeTrue(InstrumentationRegistry.getArguments().getString("releaseAcceptance") == "true")
        val fixture = ParcelFileDescriptor.AutoCloseInputStream(
            instrumentation.uiAutomation.executeShellCommand("cat /data/local/tmp/p4-android.json")
        ).use { JSONObject(String(it.readBytes())) }
        lateinit var model: AccountViewModel
        compose.runOnIdle { model = ViewModelProvider(compose.activity)[AccountViewModel::class.java] }
        compose.waitUntil(20_000) { !model.state.value.busy }
        compose.runOnIdle { model.login(fixture.getString("email"), fixture.getString("password")) }
        compose.waitUntil(20_000) { !model.state.value.busy }
        checkNotNull(model.state.value.profile) { "Update fixture did not sign in: ${model.state.value.error}" }
        val notice = "Рекомендуем обновить KraPiva"
        compose.waitUntil(20_000) { compose.onAllNodesWithText(notice).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("Обновить").assertExists()
        compose.onNodeWithText("Что нового").performClick()
        compose.onNodeWithText("Синтетическое описание обновления",substring = true).assertExists()
        TestEvidence.screenshot("p12-7-release-notes.png")
        compose.onNodeWithText("Закрыть").performClick()
        compose.onNodeWithText("Позже").performClick()
        compose.onNodeWithText(notice).assertDoesNotExist()
        compose.runOnIdle { model.navigate(AccountScreen.SETTINGS) }
        compose.runOnIdle { model.openHome() }
        compose.onNodeWithText(notice).assertDoesNotExist()
    }
}
