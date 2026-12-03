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
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import ru.krapiva.app.MainActivity
import ru.krapiva.app.TestEvidence
import ru.krapiva.app.account.AccountScreen
import ru.krapiva.app.account.AccountViewModel

@RunWith(AndroidJUnit4::class)
class HelpCenterAcceptanceTest {
    @get:Rule val compose = createAndroidComposeRule<MainActivity>()

    @Test fun searchesAndOpensRealSectionThenSubmitsModeratedIdea() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        assumeTrue(InstrumentationRegistry.getArguments().getString("helpAcceptance") == "true")
        val fixture = ParcelFileDescriptor.AutoCloseInputStream(
            instrumentation.uiAutomation.executeShellCommand("cat /data/local/tmp/p4-android.json")
        ).use { JSONObject(String(it.readBytes())) }
        lateinit var model: AccountViewModel
        compose.runOnIdle { model = ViewModelProvider(compose.activity)[AccountViewModel::class.java] }
        compose.waitUntil(20_000) { !model.state.value.busy }
        if (model.state.value.profile == null) {
            compose.runOnIdle { model.login(fixture.getString("email"), fixture.getString("password")) }
            compose.waitUntil(20_000) { model.state.value.profile != null && !model.state.value.busy }
        }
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
        click("Помощь и поддержка")
        await("Популярные вопросы")
        TestEvidence.screenshot("p12-7-help.png")
        compose.onNodeWithText("Поиск по справке").performTextInput("подборку")
        click("Как создать подборку?")
        await("Открыть раздел")
        TestEvidence.screenshot("p12-7-faq-article.png")
        click("Открыть раздел")
        compose.waitUntil(20_000) { model.state.value.screen == AccountScreen.DIARY }
        assertEquals("COLLECTIONS",model.diaryEntry)

        compose.runOnIdle { model.navigate(AccountScreen.HELP) }
        await("Популярные вопросы")
        compose.onNodeWithText("Поиск по справке").performTextInput("слово-без-результатов")
        click("Предложить улучшение")
        click("Отправить предложение")
        val title = "Синтетическое предложение Android"
        compose.onNodeWithText("Название").performTextInput(title)
        compose.onNodeWithText("Описание").performTextInput("Проверка отправки предложения.")
        click("Выбрать категорию")
        click("Начало работы")
        click("Отправить")
        await(title)
        await("На рассмотрении")
        TestEvidence.screenshot("p12-7-idea-pending.png")
        val result = runBlocking { model.api.json("v1/help/ideas?mine=true").getJSONArray("items").getJSONObject(0) }
        assertEquals(title,result.getString("title"))
        assertEquals(false,result.getBoolean("published"))
    }
}
