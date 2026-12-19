package ru.krapiva.app.home

import android.graphics.Color
import android.os.ParcelFileDescriptor
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.test.*
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.unit.dp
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

    @Test fun delayedHomeKeepsActionsAvailableWithSystemAnimationsDisabled() {
        assertFalse(android.animation.ValueAnimator.areAnimatorsEnabled())
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val fixture = ParcelFileDescriptor.AutoCloseInputStream(
            instrumentation.uiAutomation.executeShellCommand("cat /data/local/tmp/p4-android.json"),
        ).use { JSONObject(String(it.readBytes(), Charsets.UTF_8)) }
        val root = compose.runOnIdle { ViewModelProvider(compose.activity)[AccountViewModel::class.java] }
        compose.waitUntil(30_000) { !root.state.value.busy }
        compose.runOnIdle { root.login(fixture.getString("email"), fixture.getString("password")) }
        awaitNode("home-new-checkin")
        val loading = compose.onAllNodesWithContentDescription("Загрузка записей")
        assertTrue("The delayed server response must leave a visible loading card", loading.onFirst().isDisplayed())
        compose.onNodeWithTag("home-new-checkin").assertIsEnabled().assertIsDisplayed()
        compose.onNodeWithTag("home-scanner").assertIsEnabled().assertIsDisplayed()
        TestEvidence.screenshot("p132-home-loading-motion-disabled.png")
        val empty = compose.onNodeWithText("Здесь появится твоя последняя запись.")
        compose.waitUntil(20_000) { empty.isDisplayed() && loading.fetchSemanticsNodes().isEmpty() }
        TestEvidence.screenshot("p132-home-ready-motion-disabled.png")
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
        compose.waitUntil(30_000) { !root.state.value.busy }
        assertNotNull("Home fixture did not sign in: ${root.state.value.error}", root.state.value.profile)
        awaitNode("home-new-checkin")
        val owner = requireNotNull(root.state.value.profile).getString("userId")
        lateinit var home: HomeViewModel
        compose.runOnIdle { home = ViewModelProvider(root.catalogOwner)["home-$owner", HomeViewModel::class.java] }
        for ((theme, label) in listOf("light" to "Светлая", "dark" to "Тёмная")) {
            compose.onNodeWithTag("home-settings").performClick()
            compose.onNodeWithText(label).performScrollTo().performClick()
            compose.onNodeWithTag("nav-HOME").performClick()
            // On a short display the latest card may be below the LazyColumn viewport.
            // Check the initial actions before moving the list to the loaded card.
            awaitNode("home-new-checkin")
            for (tag in listOf("home-new-checkin", "home-scanner", "home-settings")) {
                compose.onNodeWithTag(tag).assertIsDisplayed().assertIsEnabled()
            }
            assertNavigationLayout()
            if (width == 320 && fontScale == 1f && theme == "light") {
                compose.onNodeWithTag("home-notifications").assertDoesNotExist()
                compose.onNodeWithTag("home-settings").performClick()
                compose.onNodeWithText("Открыть центр уведомлений").performScrollTo().performClick()
                compose.waitUntil(15_000) { root.state.value.screen == AccountScreen.DIARY && root.diaryEntry == "NOTIFICATIONS" }
                compose.waitUntil(15_000) { compose.onAllNodesWithText("Уведомления").fetchSemanticsNodes().isNotEmpty() }
                device.pressBack()
                compose.waitUntil(15_000) { root.state.value.screen == AccountScreen.SETTINGS }
                device.pressBack()
                compose.waitUntil(15_000) { root.state.value.screen == AccountScreen.HOME }
                awaitNode("home-new-checkin")
            }
            compose.waitUntil(15_000) { !home.state.value.loading }
            assertNull(home.state.value.error)
            assertNull(home.state.value.socialError)
            assertEquals(fixture.getString("ownCheckinId"), home.state.value.latest?.getString("id"))
            assertEquals(fixture.getString("friendCheckinId"), home.state.value.feed?.getString("id"))
            val list = compose.onNodeWithTag("club-home")
            list.performScrollToNode(hasTestTag("home-latest"))
            compose.onNodeWithTag("home-latest").assertIsDisplayed()
            list.performScrollToIndex(0)
            compose.waitForIdle()
            TestEvidence.screenshot("p132-home-$width-$fontScale-$theme.png") { frame ->
                (Color.luminance(frame.getPixel(frame.width * 63 / 64, frame.height / 6)) < 0.35f) == (theme == "dark")
            }
            val destinations = mapOf(
                ClubDestination.CATALOG to AccountScreen.CATALOG,
                ClubDestination.FEED to AccountScreen.SOCIAL,
                ClubDestination.PETS to AccountScreen.PETS,
                ClubDestination.PROFILE to AccountScreen.PROFILE,
                ClubDestination.HOME to AccountScreen.HOME,
            )
            for ((tab, screen) in destinations) {
                val target = compose.onNodeWithTag("nav-${tab.name}")
                target.assertIsDisplayed().assertIsEnabled().performTouchInput { click(center) }
                compose.waitUntil(15_000) { root.state.value.screen == screen }
                target.assertIsSelected()
            }
        }
    }

    private fun assertNavigationLayout() {
        val navigation = compose.onNodeWithTag("club-navigation").fetchSemanticsNode().boundsInRoot
        val minimumTarget = with(compose.density) { 48.dp.toPx() }
        val targets = mutableListOf<Rect>()
        for (tab in ClubDestination.entries) {
            val tag = "nav-${tab.name}"
            val node = compose.onNodeWithTag(tag).assertIsDisplayed().assertIsEnabled()
                .assertHasClickAction().fetchSemanticsNode()
            val bounds = node.boundsInRoot
            assertTrue("${tab.label} target is too small: $bounds",
                bounds.width >= minimumTarget && bounds.height >= minimumTarget)
            assertTrue("${tab.label} target is clipped: $bounds",
                bounds.width >= node.size.width - 1f && bounds.height >= node.size.height - 1f &&
                    bounds.intersect(navigation) == bounds)
            assertTrue("${tab.label} target overlaps another tab: $bounds", targets.none { it.overlaps(bounds) })
            targets += bounds

            val layouts = mutableListOf<TextLayoutResult>()
            val label = compose.onNode(hasText(tab.label) and hasParent(hasTestTag(tag)), useUnmergedTree = true)
                .assertIsDisplayed()
            label.performSemanticsAction(SemanticsActions.GetTextLayoutResult) { check(it(layouts)) }
            val layout = layouts.single()
            // String Text exposes a reconstructed paragraph at the full available width.
            // Check the rendered line widths against the actual wrap-content text size.
            assertFalse("${tab.label} is clipped vertically", layout.didOverflowHeight)
            for (line in 0 until layout.lineCount) {
                val lineWidth = layout.getLineRight(line) - layout.getLineLeft(line)
                assertTrue("${tab.label} line ${line + 1} exceeds its text box: $lineWidth > ${layout.size.width}",
                    lineWidth <= layout.size.width + 1f)
            }
            for (word in Regex("\\S+").findAll(tab.label)) {
                assertEquals("${tab.label} wraps inside ${word.value}",
                    layout.getLineForOffset(word.range.first), layout.getLineForOffset(word.range.last))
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
        val testRetry = InstrumentationRegistry.getArguments().getString("p1332Retry") == "true"
        fun awaitLoaded(visit: Int) {
            compose.waitUntil(15_000) { !home.state.value.loading }
            if (testRetry && visit < 2) {
                val state = home.state.value
                assertEquals(visit == 0, state.error != null)
                assertEquals(visit == 1, state.socialError != null)
                val list = compose.onNodeWithTag("club-home")
                list.performScrollToNode(hasText("Повторить"))
                compose.onNodeWithText("Повторить").performClick()
                compose.waitUntil(15_000) { !home.state.value.loading }
                list.performScrollToIndex(0)
            }
            assertNull(home.state.value.error)
            assertNull(home.state.value.socialError)
        }
        awaitLoaded(0)
        repeat(2) { index ->
            compose.onNodeWithTag("home-settings").performClick()
            compose.onNodeWithText("Настройки").assertIsDisplayed()
            assertNull(home.state.value.feed)
            compose.onNodeWithTag("nav-HOME").performClick()
            awaitNode("home-new-checkin")
            awaitLoaded(index + 1)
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
        // A tab is selected by its enum, the personal diary is a profile shortcut.
        for (tab in ClubDestination.entries) {
            val screen = when (tab) {
                ClubDestination.HOME -> AccountScreen.HOME
                ClubDestination.CATALOG -> AccountScreen.CATALOG
                ClubDestination.FEED -> AccountScreen.SOCIAL
                ClubDestination.PETS -> AccountScreen.PETS
                ClubDestination.PROFILE -> AccountScreen.PROFILE
            }
            val target = compose.onNodeWithTag("nav-${tab.name}")
            target.assertIsEnabled().performClick()
            compose.waitUntil(15_000) { root.state.value.screen == screen }
            target.assertIsSelected()
        }
        compose.onNodeWithTag("nav-PROFILE").performClick()
        compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText("Моё пиво"))
        compose.onNodeWithText("Моё пиво").performClick()
        compose.waitUntil(15_000) { root.state.value.screen == AccountScreen.DIARY }
        assertEquals("UNIQUE", root.diaryEntry)
        awaitNode("diary-list")
        UiDevice.getInstance(instrumentation).pressBack()
        compose.waitUntil(15_000) { root.state.value.screen == AccountScreen.PROFILE }
        compose.onNodeWithTag("nav-PROFILE").assertIsSelected()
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
