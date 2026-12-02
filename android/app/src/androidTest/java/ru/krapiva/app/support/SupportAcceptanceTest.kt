package ru.krapiva.app.support

import android.os.ParcelFileDescriptor
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.lifecycle.ViewModelProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import ru.krapiva.app.MainActivity
import ru.krapiva.app.TestEvidence
import ru.krapiva.app.account.AccountScreen
import ru.krapiva.app.account.AccountViewModel

@RunWith(AndroidJUnit4::class)
class SupportAcceptanceTest {
    @get:Rule val compose = createAndroidComposeRule<MainActivity>()

    @Test fun savesFeedbackDraftAndShowsSubmittedNumber() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        assumeTrue(InstrumentationRegistry.getArguments().getString("supportAcceptance") == "true")
        val fixture = ParcelFileDescriptor.AutoCloseInputStream(
            instrumentation.uiAutomation.executeShellCommand("cat /data/local/tmp/p4-android.json")
        ).use { JSONObject(String(it.readBytes())) }
        lateinit var model: AccountViewModel
        compose.runOnIdle { model = ViewModelProvider(compose.activity)[AccountViewModel::class.java] }
        compose.waitUntil(20_000) { !model.state.value.busy }
        compose.runOnIdle { model.login(fixture.getString("email"), fixture.getString("password")) }
        compose.waitUntil(20_000) { model.state.value.profile != null && !model.state.value.busy }
        assertTrue(runBlocking { model.api.json("v1/client-settings",secure = false).getBoolean("customerSupport") })
        compose.runOnIdle { model.navigate(AccountScreen.SETTINGS) }
        fun await(label: String) = compose.waitUntil(20_000) {
            compose.onAllNodesWithText(label).fetchSemanticsNodes().isNotEmpty()
        }
        fun click(label: String) {
            await(label)
            val target = compose.onNodeWithText(label)
            if (!target.isDisplayed()) target.performScrollTo()
            target.performClick()
        }
        click("Сообщить об ошибке")
        await("Краткое описание")
        compose.waitUntil(15_000) {
            compose.onAllNodes(hasText("Краткое описание") and isEnabled()).fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithText("Краткое описание").performTextInput("Синтетическое обращение Android")
        compose.onNodeWithText("Подробности").performScrollTo().performTextInput("Проверка черновика и номера")
        click("Сохранить черновик")
        compose.waitUntil(20_000) { compose.onAllNodesWithText("Краткое описание").fetchSemanticsNodes().isEmpty() }
        click("Сообщить об ошибке")
        await("Синтетическое обращение Android")
        TestEvidence.screenshot("p12-7-feedback-draft.png")
        click("Отправить")
        await("Мои обращения")
        compose.waitUntil(20_000) {
            compose.onAllNodesWithText("Синтетическое обращение Android",substring = true).fetchSemanticsNodes().isNotEmpty()
        }
        TestEvidence.screenshot("p12-7-feedback-received.png")
        val report = runBlocking { model.api.json("v1/me/feedback").getJSONArray("items").getJSONObject(0) }
        assertEquals("new", report.getString("status"))
        assertTrue(report.isNull("diagnostics"))
        assertEquals("Синтетическое обращение Android", report.getString("title"))
        click("Закрыть")
    }
}
