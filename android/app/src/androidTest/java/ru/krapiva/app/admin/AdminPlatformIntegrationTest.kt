package ru.krapiva.app.admin

import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTextInput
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
import ru.krapiva.app.diary.CheckinTagNotifications
import ru.krapiva.app.home.RecommendedUpdateNotice
import ru.krapiva.app.home.rememberRecommendedBuild
import ru.krapiva.app.moderation.ReportAction
import ru.krapiva.app.moderation.ReportQuestions
import ru.krapiva.app.offline.PlatformAnnouncements
import ru.krapiva.app.social.SocialApp
import ru.krapiva.app.social.SocialPage
import ru.krapiva.app.social.SocialViewModel

@RunWith(AndroidJUnit4::class)
class AdminPlatformIntegrationTest {
    @get:Rule val compose = createComposeRule()

    @Test
    fun androidReadsPublishedOwnerChanges() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val fixture = instrumentation.uiAutomation.executeShellCommand("cat /data/local/tmp/krapiva-admin-fixture.json")
            .let { descriptor ->
                android.os.ParcelFileDescriptor.AutoCloseInputStream(descriptor).bufferedReader().use { JSONObject(it.readText()) }
            }
        val store = AccountStore(instrumentation.targetContext)
        try {
            val api = AccountApi(store)
            runBlocking {
                api.accept(JSONObject().put("userId", fixture.getString("userId"))
                    .put("accessToken", fixture.getString("accessToken")))
                api.json("v1/me/activity", "POST", JSONObject().put("section","catalog"))
                val position = api.json("v1/positions/${fixture.getString("positionId")}")
                assertEquals(fixture.getString("positionName"), position.getString("name"))
                val venue = api.json("v1/venues/${fixture.getString("venueId")}")
                assertEquals(fixture.getString("venueName"), venue.getString("name"))
                assertEquals(fixture.getString("venueDescription"), venue.getString("description"))
                assertEquals("temporary_closed", venue.getString("operatingState"))
                val venuePhotos = venue.getJSONArray("photoIds")
                assertEquals(fixture.getJSONArray("photoIds").toString(), venuePhotos.toString())
                for (index in 0 until venuePhotos.length()) {
                    assertTrue(api.bytes("v1/media/${venuePhotos.getString(index)}").isNotEmpty())
                }
                val brewery = api.json("v1/breweries/${fixture.getString("breweryId")}")
                assertEquals(fixture.getString("breweryTelegram"), brewery.getJSONObject("socialLinks").getString("telegram"))
                val menu = api.json("v1/venues/${fixture.getString("venueId")}/menu").getJSONObject("menu")
                val menuItem = menu.getJSONArray("items").getJSONObject(0)
                assertEquals(fixture.getString("positionId"), menuItem.getString("positionId"))
                assertEquals(fixture.getInt("price"), menuItem.getInt("price"))
                val event = api.json("v1/venues/${fixture.getString("venueId")}/events").getJSONArray("items")
                    .objects().first { it.getString("id") == fixture.getString("eventId") }
                assertEquals(fixture.getString("eventTitle"), event.getString("title"))
                assertEquals(fixture.getString("badgeTitle"), event.getJSONArray("badgeTitles").getString(0))
                val breweryEvent = api.json("v1/breweries/${fixture.getString("breweryId")}/events")
                    .getJSONArray("items").objects().first { it.getString("id") == fixture.getString("breweryEventId") }
                assertEquals(21, breweryEvent.getInt("minimumAge"))
                assertEquals(fixture.getString("eventImageId"), breweryEvent.getString("imageAssetId"))
                assertTrue(api.bytes("v1/media/${breweryEvent.getString("imageAssetId")}").isNotEmpty())
                val medal = api.json("v1/me/badges").getJSONArray("items").objects()
                    .first { it.getString("id") == fixture.getString("customBadgeId") }
                assertEquals("memorial", medal.getString("category"))
                assertEquals("rare", medal.getString("rarity"))
                assertTrue(!medal.isNull("earnedAt"))
                val item = api.json("v1/pets/catalog").getJSONArray("items").objects()
                    .first { it.getString("id") == fixture.getString("itemId") }
                assertEquals(fixture.getString("itemName"), item.getString("name"))
                assertEquals(fixture.getInt("itemPrice"), item.getInt("price"))
                assertEquals(fixture.getString("eventId"), item.getString("eventId"))
                assertTrue(api.bytes("v1/pets/art/${item.getString("assetHash")}").isNotEmpty())
            }
            val photoId = fixture.getString("photoId")
            runBlocking { assertTrue(api.bytes("v1/media/$photoId").isNotEmpty()) }
            val showTags = mutableStateOf(false)
            val showDiscussion = mutableStateOf(false)
            val socialModel = SocialViewModel(api) { }
            compose.setContent {
                if (showDiscussion.value) {
                    SocialApp(api, fixture.getString("userId"), {}, {}, {}, {},
                        initialTarget = fixture.getString("publicCheckin"), initialPage = SocialPage.DETAIL,
                        providedModel = socialModel)
                } else Column {
                    if (showTags.value) CheckinTagNotifications(api) { }
                    else {
                        val build = rememberRecommendedBuild(api)
                        var dismissed by remember { mutableStateOf(false) }
                        if (build != null && !dismissed) RecommendedUpdateNotice(build) { dismissed = true }
                        ReportAction(api, "photo", photoId, buttonLabel = "Пожаловаться на фото")
                        ReportQuestions(api)
                        PlatformAnnouncements(api)
                    }
                }
            }
            val update = "Рекомендуем обновить KraPiva"
            compose.waitUntil(15_000) { compose.onAllNodesWithText(update).fetchSemanticsNodes().isNotEmpty() }
            compose.onNodeWithText(update).assertIsDisplayed()
            val build = fixture.getInt("recommendedBuild")
            compose.onNodeWithText("Проверьте сборку $build там, где установили приложение.").assertIsDisplayed()
            compose.onNodeWithText("Позже").performClick()
            compose.onNodeWithText(update).assertDoesNotExist()
            val title = fixture.getString("notice")
            compose.waitUntil(15_000) { compose.onAllNodesWithText(title).fetchSemanticsNodes().isNotEmpty() }
            compose.onNodeWithText(title).assertIsDisplayed()
            val question = fixture.getString("question")
            compose.waitUntil(15_000) { compose.onAllNodesWithText(question).fetchSemanticsNodes().isNotEmpty() }
            compose.onNodeWithText("Ответить модератору").performClick()
            compose.onNodeWithText("Ваш ответ").performTextInput("Проверка ответа автора жалобы")
            compose.onNodeWithText("Отправить ответ").performClick()
            val replied = "Ответ отправлен модератору."
            compose.waitUntil(15_000) { compose.onAllNodesWithText(replied).fetchSemanticsNodes().isNotEmpty() }
            compose.onNodeWithText(replied).assertIsDisplayed()
            compose.onNodeWithText("Пожаловаться на фото").performClick()
            compose.onNodeWithText("Причина жалобы").performTextInput("Синтетическая жалоба на фото")
            compose.onNodeWithText("Отправить", ignoreCase = false).performClick()
            val accepted = "Жалоба принята сервером"
            compose.waitUntil(15_000) { compose.onAllNodesWithText(accepted).fetchSemanticsNodes().isNotEmpty() }
            compose.onNodeWithText(accepted).assertIsDisplayed()
            compose.runOnIdle { showDiscussion.value = true }
            val discussion = compose.onNodeWithTag("social-content")
            val existing = fixture.getString("existingComment")
            val commentField = "Ваш комментарий"
            val draft = "Комментарий во время паузы"
            val heading = "Комментарии: 1"
            compose.waitUntil(15_000) { socialModel.state.value.data != null && !socialModel.state.value.busy }
            discussion.performScrollToNode(hasText(existing))
            compose.onNodeWithText(existing).assertIsDisplayed()
            discussion.performScrollToNode(hasText(commentField))
            compose.onNodeWithText(commentField).performTextInput(draft)
            discussion.performScrollToNode(hasText("Отправить комментарий"))
            compose.onNodeWithText("Отправить комментарий").performClick()
            discussion.performScrollToIndex(0)
            val unavailable = "Это действие временно недоступно"
            compose.waitUntil(15_000) { compose.onAllNodesWithText(unavailable).fetchSemanticsNodes().isNotEmpty() }
            compose.onNodeWithText(unavailable).assertIsDisplayed()
            discussion.performScrollToNode(hasText(heading))
            compose.onNodeWithText(heading).assertIsDisplayed()
            discussion.performScrollToNode(hasText(existing))
            compose.onNodeWithText(existing).assertIsDisplayed()
            discussion.performScrollToNode(hasText(commentField))
            compose.onNodeWithText(commentField).assertIsEnabled().assertTextContains(draft)
            compose.runOnIdle { showTags.value = true }
            val reportTag = "Пожаловаться на отметку"
            compose.waitUntil(15_000) { compose.onAllNodesWithText(reportTag).fetchSemanticsNodes().isNotEmpty() }
            compose.onNodeWithText(reportTag).performClick()
            compose.onNodeWithText("Причина жалобы").performTextInput("Синтетическая жалоба на отметку")
            compose.onNodeWithText("Отправить", ignoreCase = false).performClick()
            compose.waitUntil(15_000) { compose.onAllNodesWithText(accepted).fetchSemanticsNodes().isNotEmpty() }
            compose.onNodeWithText(accepted).assertIsDisplayed()
        } finally {
            store.close()
        }
    }
}
