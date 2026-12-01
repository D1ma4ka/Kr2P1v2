package ru.krapiva.app.admin

import android.content.Intent
import android.net.Uri
import android.os.ParcelFileDescriptor
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import ru.krapiva.app.MainActivity
import ru.krapiva.app.account.AccountStore
import ru.krapiva.app.account.friendInvitationIntent
import java.net.URL

@RunWith(AndroidJUnit4::class)
class ProfileInvitationIntegrationTest {
    @get:Rule val compose = createEmptyComposeRule()

    @Test
    fun profileInvitationSurvivesRecreationAndRegistration() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val fixture = ParcelFileDescriptor.AutoCloseInputStream(
            instrumentation.uiAutomation.executeShellCommand("cat /data/local/tmp/krapiva-admin-fixture.json")
        ).bufferedReader().use { JSONObject(it.readText()) }
        val email = fixture.getString("invitedEmail")
        val store = AccountStore(context)
        store.clear()
        try {
            val invitationUrl = fixture.getString("invitationUrl")
            val legacy = invitationUrl.substringBefore('?')
            val chooser = friendInvitationIntent(invitationUrl, legacy)
            @Suppress("DEPRECATION")
            val share = checkNotNull(chooser.getParcelableExtra<Intent>(Intent.EXTRA_INTENT))
            val links = checkNotNull(share.getStringExtra(Intent.EXTRA_TEXT)).lines().filter { it.startsWith("krapiva://") }
            org.junit.Assert.assertEquals(listOf(invitationUrl, legacy), links)
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(invitationUrl), context, MainActivity::class.java)
            ActivityScenario.launch<MainActivity>(intent).use { scenario ->
                awaitText("Создать аккаунт")
                scenario.recreate()
                awaitText("Создать аккаунт")
                compose.onNodeWithText("Создать аккаунт").performScrollTo().performClick()
                awaitText("Новый аккаунт")
                val password = "Synthetic invitation password!"
                compose.onNodeWithText("E-mail").performScrollTo().performTextReplacement(email)
                compose.onNodeWithText("Никнейм").performScrollTo().performTextInput("invited_device")
                compose.onNodeWithText("Пароль — от 8 символов").performScrollTo().performTextInput(password)
                compose.onNodeWithText("Повторите пароль").performScrollTo().performTextInput(password)
                compose.onNode(isToggleable()).performScrollTo().performClick()
                activate("Зарегистрироваться")
                compose.waitUntil(35_000) {
                    compose.onAllNodesWithTag("verification-email").fetchSemanticsNodes().isNotEmpty()
                }
                val mailbox = "http://10.0.2.2:58025/api/v1"
                val messages = JSONObject(URL("$mailbox/search?query=to:$email").readText()).getJSONArray("messages")
                val messageId = messages.getJSONObject(0).getString("ID")
                val message = JSONObject(URL("$mailbox/message/$messageId").readText()).getString("Text")
                val code = Regex("Код подтверждения: ([0-9]{6})").find(message)!!.groupValues[1]
                compose.onNodeWithText("Код из 6 цифр").performTextReplacement(code)
                activate("Подтвердить")
                awaitText("Открыть профиль")
                compose.onNodeWithText("Открыть профиль").assertIsDisplayed()
            }
        } finally {
            store.close()
        }
    }

    private fun awaitText(text: String) {
        compose.waitUntil(25_000) { compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty() }
    }

    private fun activate(text: String) {
        val enabled = hasText(text, substring = false) and isEnabled() and hasClickAction()
        compose.waitUntil(15_000) { compose.onAllNodes(enabled).fetchSemanticsNodes().isNotEmpty() }
        compose.onNode(enabled).performScrollTo().performSemanticsAction(SemanticsActions.OnClick) { assertTrue(it()) }
    }
}
