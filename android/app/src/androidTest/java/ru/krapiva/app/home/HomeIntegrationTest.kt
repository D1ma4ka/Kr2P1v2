package ru.krapiva.app.home

import android.graphics.Color
import android.os.ParcelFileDescriptor
import androidx.compose.ui.test.*
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.lifecycle.ViewModelProvider
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import ru.krapiva.app.MainActivity
import ru.krapiva.app.TestEvidence
import ru.krapiva.app.account.AccountScreen
import ru.krapiva.app.account.AccountViewModel
import ru.krapiva.app.designsystem.ClubDestination
import ru.krapiva.app.designsystem.ThemeMode
import ru.krapiva.app.designsystem.ThemePreference

/** Local real API fixture, no mocked screen data. Run explicitly, outside the full P0–P6 suite. */
class HomeIntegrationTest {
    @get:Rule val compose = createAndroidComposeRule<MainActivity>()
    private fun awaitNode(tag: String) = compose.waitUntil(60_000) {
        compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()
    }

    @Test fun primaryActionsAndTabsFitTheConfiguredWidthInBothThemes() {
        val arguments = InstrumentationRegistry.getArguments()
        val width = requireNotNull(arguments.getString("p132Width")).toInt()
        val fontScale = requireNotNull(arguments.getString("p132FontScale")).toFloat()
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val device = UiDevice.getInstance(instrumentation)
        val fixture = ParcelFileDescriptor.AutoCloseInputStream(
            instrumentation.uiAutomation.executeShellCommand("cat /data/local/tmp/p61-android.json"),
        ).use { JSONObject(String(it.readBytes(), Charsets.UTF_8)) }
        lateinit var root: AccountViewModel
        compose.runOnIdle {
            val activity = compose.activity
            val configuration = activity.resources.configuration
            val actualWidth = configuration.screenWidthDp
            assertTrue("Expected $width dp, measured $actualWidth dp", kotlin.math.abs(actualWidth - width) <= 2)
            assertEquals(fontScale, configuration.fontScale, 0.01f)
            root = ViewModelProvider(activity)[AccountViewModel::class.java]
        }
        compose.waitUntil(30_000) { !root.state.value.busy }
        if (root.state.value.profile == null) {
            compose.runOnIdle { root.login(fixture.getString("email"), fixture.getString("password")) }
        }
        awaitNode("home-new-checkin")
        val owner = requireNotNull(root.state.value.profile).getString("userId")
        lateinit var home: HomeViewModel
        compose.runOnIdle { home = ViewModelProvider(root.catalogOwner)["home-$owner", HomeViewModel::class.java] }
        for ((theme, label) in listOf("light" to "Светлая", "dark" to "Тёмная")) {
            compose.onNodeWithTag("home-settings").performClick()
            compose.onNodeWithText(label).performScrollTo().performClick()
            compose.onNodeWithTag("nav-HOME").performClick()
            awaitNode("home-latest")
            for (tag in listOf("home-new-checkin", "home-scanner", "home-notifications", "home-settings")) {
                compose.onNodeWithTag(tag).assertIsDisplayed().assertIsEnabled()
            }
            for (tab in ClubDestination.entries) {
                val tag = "nav-${tab.name}"
                compose.onNodeWithTag(tag).assertIsDisplayed().assertIsEnabled()
                val layout = mutableListOf<TextLayoutResult>()
                compose.onNode(hasText(tab.label) and hasParent(hasTestTag(tag)), useUnmergedTree = true)
                    .performSemanticsAction(SemanticsActions.GetTextLayoutResult) { check(it(layout)) }
                assertFalse(tab.label, layout.single().hasVisualOverflow)
                if (' ' !in tab.label) assertEquals(tab.label, 1, layout.single().lineCount)
            }
            if (width == 320 && fontScale == 1f && theme == "light") {
                compose.onNodeWithTag("home-notifications").performClick()
                compose.waitUntil(15_000) { root.state.value.screen == AccountScreen.DIARY && root.diaryEntry == "NOTIFICATIONS" }
                compose.waitUntil(15_000) { compose.onAllNodesWithText("Уведомления").fetchSemanticsNodes().isNotEmpty() }
                device.pressBack()
                compose.waitUntil(15_000) { root.state.value.screen == AccountScreen.HOME }
                awaitNode("home-new-checkin")
            }
            compose.waitUntil(15_000) { !home.state.value.loading }
            assertNull(home.state.value.error)
            assertNull(home.state.value.socialError)
            assertEquals(fixture.getString("ownCheckinId"), home.state.value.latest?.getString("id"))
            assertEquals(fixture.getString("friendCheckinId"), home.state.value.feed?.getString("id"))
            TestEvidence.screenshot("p132-home-$width-$fontScale-$theme.png") { frame ->
                (Color.luminance(frame.getPixel(frame.width * 63 / 64, frame.height / 6)) < 0.35f) == (theme == "dark")
            }
        }
    }

    @Test fun revisitingHomeReusesPersonalSummaryAndReloadsPrivateFeed() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val fixture = ParcelFileDescriptor.AutoCloseInputStream(
            instrumentation.uiAutomation.executeShellCommand("cat /data/local/tmp/p4-android.json"),
        ).use { JSONObject(String(it.readBytes(), Charsets.UTF_8)) }
        lateinit var root: AccountViewModel
        compose.runOnIdle { root = ViewModelProvider(compose.activity)[AccountViewModel::class.java] }
        compose.waitUntil(30_000) { !root.state.value.busy }
        compose.runOnIdle { root.login(fixture.getString("email"), fixture.getString("password")) }
        awaitNode("home-new-checkin")
        lateinit var home: HomeViewModel
        compose.runOnIdle {
            val owner = root.state.value.profile!!.getString("userId")
            home = ViewModelProvider(root.catalogOwner)["home-$owner", HomeViewModel::class.java]
        }
        fun awaitLoaded() {
            compose.waitUntil(15_000) { !home.state.value.loading }
            assertNull(home.state.value.error)
            assertNull(home.state.value.socialError)
        }
        awaitLoaded()
        repeat(2) {
            compose.onNodeWithTag("home-settings").performClick()
            compose.onNodeWithText("Настройки").assertIsDisplayed()
            assertNull(home.state.value.feed)
            compose.onNodeWithTag("nav-HOME").performClick()
            awaitNode("home-new-checkin")
            awaitLoaded()
        }
    }

    @Test fun realHomeThemesNavigationAndConfirmedLike() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val fixture = ParcelFileDescriptor.AutoCloseInputStream(instrumentation.uiAutomation.executeShellCommand("cat /data/local/tmp/p61-android.json"))
            .use { JSONObject(String(it.readBytes())) }
        lateinit var root: AccountViewModel
        compose.runOnIdle { root = ViewModelProvider(compose.activity)[AccountViewModel::class.java] }
        compose.waitUntil(60_000) { !root.state.value.busy }
        compose.runOnIdle { root.login(fixture.getString("email"),fixture.getString("password")) }
        awaitNode("home-latest")
        lateinit var home: HomeViewModel
        compose.runOnIdle { home = ViewModelProvider(root.catalogOwner).get("home-${root.state.value.profile!!.getString("userId")}",HomeViewModel::class.java) }
        compose.waitUntil(60_000) { !home.state.value.loading }
        assertNull(home.state.value.error);assertNull(home.state.value.socialError)
        assertEquals(fixture.getString("ownCheckinId"), home.state.value.latest?.getString("id"))
        assertEquals(fixture.getString("friendCheckinId"), home.state.value.feed?.getString("id"))
        compose.onNodeWithText("Привет, Саша!").assertExists()
        // Select via the actual settings UI; screenshot both themes at identical scroll position.
        compose.onNodeWithTag("home-settings").performClick()
        compose.onNodeWithText("Тёмная").performScrollTo().performClick()
        compose.onNodeWithTag("nav-HOME").performClick()
        awaitNode("home-latest")
        compose.waitUntil(60_000) { compose.onAllNodesWithContentDescription("Солнечный лагер").fetchSemanticsNodes().isNotEmpty() }
        compose.waitForIdle();TestEvidence.screenshot("p61-home-dark.png")
        compose.onNodeWithTag("home-settings").performClick()
        compose.onNodeWithText("Светлая").performScrollTo().performClick()
        compose.onNodeWithTag("nav-HOME").performClick()
        awaitNode("home-latest")
        compose.waitUntil(60_000) { !home.state.value.loading }
        compose.waitUntil(60_000) { compose.onAllNodesWithContentDescription("Солнечный лагер").fetchSemanticsNodes().isNotEmpty() }
        compose.waitForIdle();TestEvidence.screenshot("p61-home-light.png")
        compose.activityRule.scenario.recreate()
        awaitNode("home-latest")
        assertEquals(ThemeMode.LIGHT,ThemePreference(instrumentation.targetContext).mode)
        compose.waitUntil(60_000) { !home.state.value.loading }
        val postId = home.state.value.feed!!.getString("id")
        val likedBefore = home.state.value.feed!!.getBoolean("liked")
        compose.onNodeWithTag("club-home").performScrollToNode(hasTestTag("home-like"))
        compose.onNodeWithTag("home-like").performClick()
        compose.waitUntil(60_000) { !home.state.value.likeBusy }
        assertNull(home.state.value.socialError)
        runBlocking { assertEquals(!likedBefore,root.api.json("v1/social/checkins/$postId").getBoolean("liked")) }
        // Each tab enters the existing feature, and shared navigation stays available.
        for ((tag,screen) in listOf("CATALOG" to AccountScreen.CATALOG,"COLLECTION" to AccountScreen.DIARY,"FEED" to AccountScreen.SOCIAL,"PROFILE" to AccountScreen.PROFILE)) {
            compose.onNodeWithTag("nav-$tag").performClick()
            compose.waitUntil(60_000) { root.state.value.screen == screen }
            compose.onNodeWithTag("club-navigation").assertExists()
        }
        compose.onNodeWithTag("nav-HOME").performClick()
        awaitNode("home-latest")
        compose.onNodeWithTag("club-home").performScrollToIndex(0)
        compose.onNodeWithTag("home-latest").performClick()
        compose.waitUntil(60_000) { root.state.value.screen == AccountScreen.DIARY }
        compose.waitUntil(60_000) { compose.onAllNodesWithText("Солнечный лагер").fetchSemanticsNodes().isNotEmpty() }
        assertEquals("detail:${fixture.getString("ownCheckinId")}",root.diaryEntry)
        compose.onNodeWithTag("nav-HOME").performClick()
        awaitNode("home-new-checkin")
        compose.onNodeWithTag("home-new-checkin").performClick()
        compose.waitUntil(60_000) { root.state.value.screen == AccountScreen.DIARY }
        assertEquals("new",root.diaryEntry)
    }
}
