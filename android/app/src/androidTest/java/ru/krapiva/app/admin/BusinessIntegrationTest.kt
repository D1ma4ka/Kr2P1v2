package ru.krapiva.app.admin

import android.os.ParcelFileDescriptor
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.account.AccountStore
import ru.krapiva.app.diary.objects
import ru.krapiva.app.menu.BarMenuScreen
import ru.krapiva.app.social.SocialApp
import ru.krapiva.app.social.SocialViewModel

@RunWith(AndroidJUnit4::class)
class BusinessIntegrationTest {
    @get:Rule val compose = createComposeRule()

    @Test
    fun businessMenuAndNewsAppearInTheExistingAndroidApp() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val descriptor = instrumentation.uiAutomation.executeShellCommand("cat /data/local/tmp/krapiva-business-fixture.json")
        val fixture = ParcelFileDescriptor.AutoCloseInputStream(descriptor).bufferedReader().use { JSONObject(it.readText()) }
        val store = AccountStore(instrumentation.targetContext)
        val api = AccountApi(store)
        try {
            val userId = fixture.getString("userId")
            val venueId = fixture.getString("venueId")
            val positionName = fixture.getString("positionName")
            val organizations = fixture.getJSONArray("organizations").objects()
            runBlocking {
                api.accept(JSONObject().put("userId", userId).put("accessToken", fixture.getString("accessToken")))
                val menu = api.json("v1/venues/$venueId/menu").getJSONObject("menu")
                val offer = menu.getJSONArray("items").getJSONObject(0)
                assertEquals(fixture.getString("positionId"), offer.getString("positionId"))
                assertEquals(260, offer.getInt("price"))
                val inbox = api.json("v1/me/organization-notifications").getJSONArray("items").objects()
                val feed = api.json("v1/feed/activity?scope=subscriptions").getJSONArray("items").objects()
                for (organization in organizations) {
                    val postId = organization.getString("postId")
                    assertTrue(inbox.any { it.getString("id") == postId })
                    val published = feed.mapNotNull { it.optJSONObject("publication") }.first { it.getString("id") == postId }
                    assertTrue(published.getBoolean("verifiedOrganization"))
                    assertEquals(organization.getString("title"), published.getString("title"))
                }
            }

            val showMenu = mutableStateOf(true)
            val model = SocialViewModel(api) {}
            compose.setContent {
                if (showMenu.value) {
                    BarMenuScreen(api, venueId, fixture.getString("venueName"), {}, {}, {}, {})
                } else {
                    SocialApp(api, userId, {}, {}, {}, {}, providedModel = model)
                }
            }
            compose.waitUntil(15_000) { compose.onAllNodesWithText(positionName).fetchSemanticsNodes().isNotEmpty() }
            compose.onNodeWithText(positionName).assertIsDisplayed()
            compose.runOnIdle { showMenu.value = false }
            compose.onNodeWithText("Подписки").performClick()
            val breweryNews = organizations.first { it.getString("kind") == "brewery" }.getString("title")
            compose.waitUntil(15_000) { compose.onAllNodesWithText(breweryNews).fetchSemanticsNodes().isNotEmpty() }
            compose.onNodeWithText(breweryNews).assertIsDisplayed()
            compose.onAllNodesWithText("Пожаловаться")[0].assertIsDisplayed()
        } finally {
            runBlocking { api.clear() }
        }
    }
}
