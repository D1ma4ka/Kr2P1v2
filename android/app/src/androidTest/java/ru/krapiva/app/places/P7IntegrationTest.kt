package ru.krapiva.app.places

import android.Manifest
import android.net.ConnectivityManager
import android.os.ParcelFileDescriptor
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import java.util.regex.Pattern
import android.view.View
import android.view.ViewGroup
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ViewModelProvider
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import kotlin.math.abs
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import com.yandex.mapkit.mapview.MapView
import com.yandex.mapkit.geometry.Point
import ru.krapiva.app.MainActivity
import ru.krapiva.app.TestEvidence
import ru.krapiva.app.account.AccountScreen
import ru.krapiva.app.account.AccountViewModel
import ru.krapiva.app.designsystem.ThemeMode
import ru.krapiva.app.designsystem.ThemePreference
import ru.krapiva.app.diary.CheckinVisibility
import ru.krapiva.app.diary.defaultCheckinVisibility
import ru.krapiva.app.diary.objects

/** Explicit local synthetic fixture, real HTTP and native GL renderer; never part of P3AcceptanceSuite. */
class P7IntegrationTest {
    @get:Rule val compose=createAndroidComposeRule<MainActivity>()
    private lateinit var root: AccountViewModel
    private fun login(): JSONObject {
        val automation=InstrumentationRegistry.getInstrumentation().uiAutomation
        val fixture=ParcelFileDescriptor.AutoCloseInputStream(automation.executeShellCommand("cat /data/local/tmp/p7-android-fixture.json")).use {JSONObject(String(it.readBytes()))}
        compose.runOnIdle {root=ViewModelProvider(compose.activity)[AccountViewModel::class.java]}
        compose.waitUntil(60_000){!root.state.value.busy}
        compose.runOnIdle {root.login(fixture.getString("email"),fixture.getString("password"))}
        compose.waitUntil(60_000){!root.state.value.busy&&root.state.value.profile!=null}
        assertEquals(fixture.getString("userId"),root.state.value.profile!!.getString("userId"))
        return fixture
    }
    private fun findMap(view: View): MapView? {
        if(view is MapView)return view
        if(view is ViewGroup)for(i in 0 until view.childCount)findMap(view.getChildAt(i))?.let {return it}
        return null
    }
    @Test fun nativeClustersGesturesMarkersDetailAndCheckinPicker() {
        assertTrue("This scenario needs a MapKit key", mapConfigured)
        val fixture=login()
        compose.onAllNodesWithText("Позже").fetchSemanticsNodes().singleOrNull()?.let {
            compose.onNodeWithText("Позже").performClick()
        }
        compose.runOnIdle { root.openVenueCities() }
        val model = compose.runOnIdle {
            ViewModelProvider(root.catalogOwner).get("places-${fixture.getString("userId")}", PlacesViewModel::class.java)
        }
        fun selectCity(current: String, search: String, result: SemanticsMatcher, center: Point) {
            if (current.isNotEmpty()) compose.onNodeWithText(current).performClick()
            if (search.isNotEmpty()) compose.onNodeWithText("Введите город вручную").performTextReplacement(search)
            val options = compose.onAllNodes(result and hasClickAction())
            compose.waitUntil(30_000) { options.fetchSemanticsNodes().isNotEmpty() }
            options.onFirst().performClick()
            compose.waitUntil(30_000) {
                compose.runOnIdle {
                    val target = findMap(compose.activity.window.decorView)?.mapWindow?.map?.cameraPosition?.target
                    target != null && abs(target.latitude - center.latitude) < 0.01 &&
                        abs(target.longitude - center.longitude) < 0.01
                }
            }
        }
        // The 12 fixture venues occupy three adjacent rows around this centroid.
        val centroid = Point(55.751, 37.6115)
        val fixtureCity = "P7 Synthetic city"
        val fixtureOption = hasText("$fixtureCity · 12")
        selectCity("", "", fixtureOption, centroid)
        selectCity(fixtureCity, "Суздаль", hasText("Суздаль ·", substring = true), Point(56.4197, 40.4495))
        TestEvidence.screenshot("p103-native-suzdal.png")
        selectCity("Суздаль", fixtureCity, fixtureOption, centroid)
        val native = compose.runOnIdle { requireNotNull(findMap(compose.activity.window.decorView)) }
        compose.runOnIdle { model.center(centroid.latitude, centroid.longitude, 12.0) }
        compose.waitUntil(30_000) { model.state.value.points.size >= 12 && !model.state.value.busy }
        fun screenPoint(point: Point): Offset = compose.runOnIdle {
            val pixel = requireNotNull(native.mapWindow.worldToScreen(point))
            Offset(pixel.x, pixel.y)
        }
        TestEvidence.screenshot("p7-native-cluster.png")
        var click = screenPoint(centroid)
        compose.onNodeWithTag("venue-map").performTouchInput { click(click) }
        compose.waitUntil(30_000) { compose.runOnIdle { native.mapWindow.map.cameraPosition.zoom > 12f } }
        // Real pinch and pan events, not a screenshot stand-in or a camera-only unit test.
        compose.onNodeWithTag("venue-map").performTouchInput {pinch(Offset(width*.35f,height*.4f),Offset(width*.65f,height*.6f),Offset(width*.15f,height*.3f),Offset(width*.85f,height*.7f),800)}
        var before=0.0
        compose.runOnIdle {before=native.mapWindow.map.cameraPosition.target.longitude}
        compose.onNodeWithTag("venue-map").performTouchInput {swipe(Offset(width*.5f,height*.6f),Offset(width*.6f,height*.6f),600)}
        compose.waitUntil(15_000){var moved=false;compose.runOnIdle {moved=native.mapWindow.map.cameraPosition.target.longitude!=before};moved}
        // Center a known real API fixture, select an actual rendered point and follow its profile.
        val id = fixture.getJSONArray("venueIds").getString(0)
        val row = runBlocking { root.api.json("v1/venues/$id") }
        val point = Point(row.getDouble("latitude"), row.getDouble("longitude"))
        compose.runOnIdle { model.center(point.latitude, point.longitude, 20.0) }
        compose.waitUntil(30_000) { model.state.value.points.any { it.getString("id") == id } && !model.state.value.busy }
        click = screenPoint(point)
        compose.onNodeWithTag("venue-map").performTouchInput {click(click)}
        compose.waitUntil(30_000){compose.onAllNodesWithTag("venue-marker-open").fetchSemanticsNodes().isNotEmpty()}
        val selectedCamera = requireNotNull(model.state.value.camera)
        compose.onNodeWithTag("venue-marker-open").performScrollTo().performClick()
        compose.waitUntil(30_000) { model.state.value.detail }
        compose.onNodeWithText("Назад").performClick()
        compose.waitUntil(30_000) { compose.onAllNodesWithTag("venue-marker-open").fetchSemanticsNodes().isNotEmpty() }
        assertEquals(id, model.state.value.selected?.getString("id"))
        assertFalse(selectedCamera.movedTo(requireNotNull(model.state.value.camera)))
        compose.onNodeWithTag("venue-marker-open").performScrollTo().performClick()
        compose.onNodeWithText("Меню").performScrollTo().performClick()
        compose.waitUntil(30_000) {
            compose.onAllNodesWithText("К заведению").fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithText("К заведению").performClick()
        compose.waitUntil(30_000) {
            compose.onAllNodesWithText("События заведения").fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithText("События заведения").performScrollTo().performClick()
        val event = compose.onAllNodes(hasClickAction() and hasText("Synthetic P10.3 event", substring = true))
        compose.waitUntil(30_000) { event.fetchSemanticsNodes().isNotEmpty() }
        event.onFirst().performClick()
        compose.onNodeWithText("Isolated device acceptance event").assertExists()
        compose.onNodeWithText("Закрыть").performClick()
        compose.onNodeWithText("Закрыть").performClick()
        compose.onNodeWithText("Чекин в этом месте").performScrollTo().assertExists().performClick()
        compose.waitUntil(30_000){root.state.value.screen==AccountScreen.DIARY}
        assertNotNull(root.diaryVenue)
        assertEquals(id,root.diaryVenue!!.getString("id"))
        TestEvidence.screenshot("p7-checkin-place-picker.png")
    }
    /** Run on a fresh, isolated API 30+ emulator, with the P7 HTTP fixture and no MapKit key. */
    @Test fun nearbyPermissionCityDisabledProviderAndNetworkRecovery() {
        val fixture = login()
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        val context = compose.activity
        val location = context.getSystemService(android.location.LocationManager::class.java)!!
        val network = context.getSystemService(ConnectivityManager::class.java)!!
        assertFalse(mapConfigured)
        assertFalse(hasLocationPermission(context))
        compose.runOnIdle { root.openVenues() }
        val locateLabel = "Моя геопозиция"
        compose.waitUntil(30_000) {
            compose.onAllNodesWithText("Показать места рядом").fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithText("Показать места рядом").performClick()
        val deny = device.wait(Until.findObject(By.res(Pattern.compile(".*:id/permission_deny_button"))), 30_000)
        requireNotNull(deny).click()
        compose.waitUntil(30_000) { compose.onAllNodesWithText("Введите город вручную").fetchSemanticsNodes().isNotEmpty() }
        compose.waitUntil(30_000) { compose.onAllNodesWithText("P7 Synthetic city · 12").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("P7 Synthetic city · 12").performClick()
        compose.onNodeWithText(missingMapKey).assertExists()
        val model = compose.runOnIdle {
            ViewModelProvider(root.catalogOwner).get("places-${fixture.getString("userId")}", PlacesViewModel::class.java)
        }
        compose.waitUntil(30_000) { model.state.value.items.size == 12 }
        assertNull(model.state.value.deviceLocation)
        assertTrue(model.state.value.items.all { it.has("distanceKm") && it.getBoolean("testOnly") })
        val initialCamera = requireNotNull(model.state.value.camera)
        compose.onNodeWithText("P7 Synthetic city").performClick()
        compose.onNodeWithText("Введите город вручную").performTextReplacement("Суздаль")
        val suzdal = compose.onAllNodes(hasClickAction() and hasText("Суздаль ·", substring = true))
        compose.waitUntil(30_000) { suzdal.fetchSemanticsNodes().isNotEmpty() }
        suzdal.onFirst().performClick()
        compose.waitUntil(30_000) { model.state.value.city == "Суздаль" && !model.state.value.busy }
        val suzdalCamera = requireNotNull(model.state.value.camera)
        assertNotEquals(initialCamera.command, suzdalCamera.command)
        assertEquals(56.4197, suzdalCamera.latitude, 0.05)
        assertEquals(40.4495, suzdalCamera.longitude, 0.05)
        assertNull(model.state.value.deviceLocation)
        compose.onNodeWithText("Места не найдены.", substring = true).assertExists()
        compose.onNodeWithText("Суздаль").performClick()
        compose.onNodeWithText("Введите город вручную").performTextReplacement("P7 Synthetic city")
        compose.waitUntil(30_000) { compose.onAllNodesWithText("P7 Synthetic city · 12").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("P7 Synthetic city · 12").performClick()
        compose.waitUntil(30_000) { model.state.value.items.size == 12 }
        try {
            device.executeShellCommand("cmd location set-location-enabled false")
            compose.waitUntil(15_000) { !location.isLocationEnabled }
            compose.onNodeWithText(locateLabel).performClick()
            compose.onNodeWithText("Продолжить").performClick()
            if (android.os.Build.VERSION.SDK_INT >= 31) {
                val approximate = device.wait(Until.findObject(By.text("Approximate")), 30_000)
                requireNotNull(approximate) { "Android approximate location choice" }.click()
            }
            val foreground = device.wait(Until.findObject(By.res(Pattern.compile(".*:id/permission_allow_foreground_only_button"))), 30_000)
            requireNotNull(foreground).click()
            compose.waitUntil(15_000) { hasLocationPermission(context) }
            if (android.os.Build.VERSION.SDK_INT >= 31) {
                assertEquals(android.content.pm.PackageManager.PERMISSION_DENIED, context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION))
            }
            compose.waitUntil(30_000) { compose.onAllNodesWithText("Геопозиция недоступна.", substring = true).fetchSemanticsNodes().isNotEmpty() }
            assertNull(model.state.value.deviceLocation)
            device.executeShellCommand("cmd connectivity airplane-mode enable")
            compose.waitUntil(30_000) { network.activeNetwork == null }
            compose.onNodeWithText("Фильтры").performClick()
            compose.onNodeWithText("Радиус · 5 км").performClick()
            compose.onNodeWithText("3 км").performClick()
            compose.waitUntil(45_000) { model.state.value.error != null }
            compose.onNodeWithText("Места не найдены.", substring = true).assertDoesNotExist()
        } finally {
            device.executeShellCommand("cmd connectivity airplane-mode disable")
            device.executeShellCommand("cmd location set-location-enabled true")
        }
        compose.waitUntil(30_000) { network.activeNetwork != null }
        compose.onNodeWithText("Повторить").performClick()
        compose.waitUntil(30_000) { model.state.value.items.size == 12 && model.state.value.error == null }

        // Exercise the same selection callback used by the native marker. SDK hit testing requires a key.
        compose.runOnIdle { model.select(fixture.getJSONArray("venueIds").getString(0)) }
        compose.waitUntil(30_000) { compose.onAllNodesWithTag("venue-marker-open").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithTag("venue-marker-open").performScrollTo().performClick()
        compose.onNodeWithText("Меню").performScrollTo().performClick()
        compose.waitUntil(30_000) { compose.onAllNodesWithText("У заведения пока нет опубликованного меню.").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("К заведению").performClick()
        compose.waitUntil(30_000) { compose.onAllNodesWithText("События заведения").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("События заведения").performScrollTo().performClick()
        val event = compose.onAllNodes(hasClickAction() and hasText("Synthetic P10.3 event", substring = true))
        compose.waitUntil(30_000) { event.fetchSemanticsNodes().isNotEmpty() }
        event.onFirst().performClick()
        compose.onNodeWithText("Isolated device acceptance event").assertExists()
    }

    @Test fun serverBadgesPersistThreePinsAndReplaceOneInUi() {
        val fixture=login()
        val positions = fixture.getJSONArray("positionIds")
        val illustratedBadge = "70000000-0000-4000-8000-000000000005"
        val verifyStates = InstrumentationRegistry.getArguments().getString("p132BadgeStates") == "true"
        val list = compose.onNodeWithTag("badges-list")
        fun checkin(i: Int) = runBlocking {
            root.api.json("v1/checkins","POST",JSONObject()
                .put("positionId",positions.getString(i)).put("body","Synthetic P7 note").put("ratingQuarters",17)
                .put("occurredAt",fixture.getString("occurredAt")).put("visibility","private")
                .put("venueId",fixture.getJSONArray("venueIds").getString(i%2)),requestId=fixture.getJSONArray("requestIds").getString(i))
        }
        val loading = SemanticsMatcher.keyIsDefined(SemanticsProperties.ProgressBarRangeInfo) and
            !hasAnyAncestor(hasTestTag("badges-list"))
        fun loaded() = compose.waitUntil(30_000) {
            compose.onAllNodes(loading).fetchSemanticsNodes().isEmpty()
        }
        fun assertBadge(status: String) {
            val row = hasTestTag("badge-$illustratedBadge")
            list.performScrollToNode(row)
            compose.onNode(hasText(status) and hasAnyAncestor(row)).assertIsDisplayed()
            val image = hasContentDescription("Изображение медали") and hasAnyAncestor(row)
            compose.waitUntil(20_000) { compose.onAllNodes(image).fetchSemanticsNodes().isNotEmpty() }
            compose.onNode(image).assertWidthIsEqualTo(60.dp).assertHeightIsEqualTo(60.dp)
        }
        fun openBadges() {
            compose.runOnIdle { root.navigate(AccountScreen.BADGES) }
            compose.waitUntil(30_000) { list.isDisplayed() }
            loaded()
        }
        fun refreshBadges() {
            list.performScrollToIndex(0)
            compose.onNodeWithText("Обновить").performClick()
            loaded()
        }
        if (verifyStates) {
            openBadges()
            assertBadge("0 / 5 · Не начат")
            checkin(0)
            refreshBadges()
            assertBadge("1 / 5 · В процессе")
        }
        for (i in (if (verifyStates) 1 else 0) until positions.length()) checkin(i)
        runBlocking { root.api.json("v1/me/badge-pins", "PUT", JSONObject().put("ids", JSONArray())) }
        val earned = runBlocking { root.api.json("v1/me/badges").getJSONArray("items").objects().filter { !it.isNull("earnedAt") } }
        assertTrue(earned.size >= 4)
        if (verifyStates) {
            refreshBadges()
            assertBadge("5 / 5 · Получен")
        } else openBadges()
        loaded()
        for ((slot, badge) in earned.take(3).withIndex()) {
            val tag = "badge-pin-${badge.getString("id")}"
            list.performScrollToNode(hasTestTag(tag))
            compose.onNodeWithTag(tag).assertIsEnabled().performClick()
            loaded()
            // Pinned badges move to the beginning of the lazy list after the server response.
            list.performScrollToIndex(0)
            compose.onNodeWithText("Закреплено ${slot + 1} из 3. Порядок виден в профиле.").assertIsDisplayed()
            list.performScrollToNode(hasTestTag(tag))
            compose.onNodeWithTag(tag).assertTextContains("Открепить · место ${slot + 1}")
        }
        val fourth = "badge-pin-${earned[3].getString("id")}"
        list.performScrollToNode(hasTestTag(fourth))
        compose.onNodeWithTag(fourth).assertTextContains("Заменить закреплённый").performClick()
        compose.onNodeWithText("Какой значок заменить?").assertIsDisplayed()
        compose.onNodeWithText("2. ${earned[1].getString("title")}").performClick()
        loaded()
        list.performScrollToNode(hasTestTag(fourth))
        compose.onNodeWithTag(fourth).assertTextContains("Открепить · место 2")
        fun pins() = runBlocking {
            root.api.json("v1/me/badges").getJSONArray("items").objects()
                .filter { !it.isNull("pinSlot") }.sortedBy { it.getInt("pinSlot") }.map { it.getString("id") }
        }
        val expected = listOf(earned[0], earned[3], earned[2]).map { it.getString("id") }
        assertEquals(expected, pins())
        compose.activityRule.scenario.recreate()
        compose.waitUntil(30_000) { compose.onAllNodesWithTag("badges-list").fetchSemanticsNodes().isNotEmpty() }
        loaded()
        list.performScrollToNode(hasTestTag(fourth))
        compose.onNodeWithTag(fourth).assertTextContains("Открепить · место 2")
        assertEquals(expected, pins())
        TestEvidence.screenshot("p7-badges-three-pins.png")

        compose.onNodeWithTag("nav-PROFILE").performClick()
        compose.waitUntil(20_000) { root.state.value.screen == AccountScreen.PROFILE }
        val profile = compose.onNode(hasScrollToIndexAction())
        profile.performScrollToNode(hasText("Закреплённые значки"))
        val titles = listOf(earned[0], earned[3], earned[2]).map { it.getString("title") }
        compose.waitUntil(20_000) { titles.all { compose.onNodeWithText(it).isDisplayed() } }
        val leftEdges = titles.map { compose.onNodeWithText(it).fetchSemanticsNode().boundsInRoot.left }
        assertTrue("Pinned badges must follow the saved order in the profile", leftEdges.zipWithNext().all { (left, right) -> left < right })
        if (verifyStates) {
            val image = compose.onNodeWithContentDescription("Изображение медали", useUnmergedTree = true)
            compose.waitUntil(20_000) { image.isDisplayed() }
            image.assertWidthIsEqualTo(40.dp).assertHeightIsEqualTo(40.dp)
        }
        TestEvidence.screenshot("p132-profile-badges.png")
        val invite = "Пригласить друзей"
        profile.performScrollToNode(hasText("Друзья"))
        compose.onNodeWithText("Друзья").performClick()
        compose.waitUntil(20_000) { compose.onAllNodesWithText(invite).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText(invite).assertIsDisplayed().performClick()
        compose.onNodeWithText("Поделиться персональной ссылкой").assertIsDisplayed()
        compose.onNodeWithText("Показать мой QR-код").assertIsDisplayed()
        compose.onNodeWithText("Закрыть").performClick()
    }

    @Test fun loadedKeylessVenueListSurvivesOfflineRefreshAndRecovers() {
        assertFalse(mapConfigured)
        val fixture = login()
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        val network = compose.activity.getSystemService(ConnectivityManager::class.java)!!
        compose.runOnIdle { root.openVenueCities() }
        compose.waitUntil(30_000) {
            compose.onAllNodesWithText("P7 Synthetic city · 12").fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithText("P7 Synthetic city · 12").performClick()
        val model = compose.runOnIdle {
            ViewModelProvider(root.catalogOwner).get("places-${fixture.getString("userId")}", PlacesViewModel::class.java)
        }
        compose.waitUntil(30_000) { !model.state.value.busy && model.state.value.items.size == 12 }
        compose.onNodeWithText("Список").performClick()
        val ids = model.state.value.items.map { it.getString("id") }
        val openVenue = compose.onAllNodesWithText("Открыть место")
        assertTrue(openVenue.fetchSemanticsNodes().isNotEmpty())
        try {
            device.executeShellCommand("svc wifi disable")
            device.executeShellCommand("svc data disable")
            compose.waitUntil(20_000) { network.activeNetwork == null }
            compose.activityRule.scenario.moveToState(Lifecycle.State.CREATED)
            compose.activityRule.scenario.moveToState(Lifecycle.State.RESUMED)
            compose.waitUntil(30_000) {
                !model.state.value.busy && model.state.value.error != null
            }
            compose.onNodeWithText("Не удалось обновить места.", substring = true).assertIsDisplayed()
            assertEquals(ids, model.state.value.items.map { it.getString("id") })
            assertTrue(openVenue.fetchSemanticsNodes().isNotEmpty())
            TestEvidence.screenshot("p132-venues-offline.png")
        } finally {
            device.executeShellCommand("svc data enable")
            device.executeShellCommand("svc wifi enable")
        }
        compose.waitUntil(30_000) { network.activeNetwork != null }
        compose.onNodeWithText("Повторить").performClick()
        compose.waitUntil(30_000) {
            !model.state.value.busy && model.state.value.error == null && model.state.value.items.size == 12
        }
        openVenue.onFirst().performClick()
        compose.waitUntil(30_000) {
            compose.onAllNodesWithText("События заведения").fetchSemanticsNodes().isNotEmpty()
        }
        TestEvidence.screenshot("p132-venue-reconnected.png")
    }

    @Test fun homeShowsNearbyPlacesEventsAndBadgesWithNoMapKey() {
        assertFalse(mapConfigured)
        val fixture = login()
        val home = compose.onNodeWithTag("club-home")
        val eventName = "Synthetic P10.3 event"
        val badgeName = "P13.2 Synthetic local award"
        val partner = fixture.getJSONArray("venueIds").getString(0)
        val ordinary = fixture.getJSONArray("venueIds").getString(1)
        compose.onNodeWithTag("home-new-checkin").assertIsDisplayed()
        compose.onNodeWithTag("home-scanner").assertIsDisplayed()
        compose.runOnIdle { root.openVenueCities() }
        val city = compose.onNodeWithText("P7 Synthetic city · 12")
        compose.waitUntil(30_000) { city.isDisplayed() }
        city.performClick()
        compose.waitUntil(30_000) { root.discoveryCity?.name == "P7 Synthetic city" }
        compose.onNodeWithTag("nav-HOME").performClick()
        compose.waitUntil(30_000) { home.isDisplayed() }
        home.performScrollToNode(hasText("Места рядом"))
        val eventCard = hasText(eventName) and hasClickAction() and !hasText(badgeName)
        val event = compose.onNode(eventCard)
        compose.waitUntil(30_000) { compose.onAllNodes(eventCard).fetchSemanticsNodes().isNotEmpty() }
        event.performScrollTo().assertIsDisplayed().performClick()
        compose.onNodeWithText("Isolated device acceptance event").assertIsDisplayed()
        compose.onNodeWithText("Доступные значки · $badgeName").assertIsDisplayed()
        TestEvidence.screenshot("p132-places-content-home-event.png")
        compose.onNodeWithText("Закрыть").performClick()
        compose.onNodeWithText(badgeName).performScrollTo().assertIsDisplayed().performClick()
        compose.onNodeWithText("Для получения значка модератор подтверждает посещение.").assertIsDisplayed()
        TestEvidence.screenshot("p132-places-content-home-badge.png")
        compose.onNodeWithText("Закрыть").performClick()

        fun openMenu(venueId: String, name: String) {
            compose.runOnIdle { root.openVenues(venueId) }
            compose.waitUntil(30_000) { compose.onAllNodesWithText(name).fetchSemanticsNodes().isNotEmpty() }
            compose.onNodeWithText(name).performScrollTo().assertIsDisplayed()
            compose.onNodeWithText("Меню").performScrollTo().performClick()
        }

        openMenu(partner, "P7 Synthetic 0")
        val published = compose.onNodeWithText("P7 Synthetic position 0")
        compose.waitUntil(30_000) { compose.onAllNodesWithText("P7 Synthetic position 0").fetchSemanticsNodes().isNotEmpty() }
        published.performScrollTo().assertIsDisplayed()
        TestEvidence.screenshot("p132-places-content-published-menu.png")
        compose.onNodeWithText("К заведению").performScrollTo().performClick()
        compose.waitUntil(30_000) {
            compose.onAllNodesWithText("События заведения").fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithText("События заведения").performScrollTo().performClick()
        val venueEvent = hasText(eventName, substring = true) and hasClickAction()
        compose.waitUntil(30_000) { compose.onAllNodes(venueEvent).fetchSemanticsNodes().isNotEmpty() }
        compose.onNode(venueEvent).performClick()
        compose.onNodeWithText("Isolated device acceptance event").assertIsDisplayed()
        compose.onNodeWithText("Закрыть").performClick()
        compose.onNodeWithText("Закрыть").performClick()
        compose.onNodeWithTag("nav-HOME").performClick()
        compose.waitUntil(30_000) { home.isDisplayed() }
        openMenu(ordinary, "P7 Synthetic 1")
        val missing = compose.onNodeWithText("У заведения пока нет опубликованного меню.")
        compose.waitUntil(30_000) { missing.isDisplayed() }
        published.assertDoesNotExist()
        TestEvidence.screenshot("p132-places-content-unpublished-menu.png")
    }

    @Test fun accountSettingsKeepLocalAndServerChoicesAfterActivityRecreation() {
        login()
        compose.onNodeWithTag("home-settings").assertIsEnabled().performClick()
        compose.onNodeWithText("Настройки").assertIsDisplayed()
        fun select(label: String) {
            val option = hasText(label) and isEnabled() and SemanticsMatcher.keyIsDefined(SemanticsProperties.Selected)
            compose.waitUntil(20_000) { compose.onAllNodes(option).fetchSemanticsNodes().size == 1 }
            val row = compose.onNode(option)
            row.performScrollTo()
            if (compose.onAllNodes(option and isSelected()).fetchSemanticsNodes().isEmpty()) row.performClick()
            compose.waitUntil(20_000) { compose.onAllNodes(option and isSelected()).fetchSemanticsNodes().size == 1 }
        }
        select("Никто")
        select("Все")
        select("Тёмная")
        assertEquals("none", runBlocking { root.api.json("v1/me/checkin-tagging").getString("allow") })
        assertEquals(CheckinVisibility.PUBLIC, runBlocking { root.api.defaultCheckinVisibility() })
        compose.activityRule.scenario.recreate()
        assertRestoredSettings()
        TestEvidence.screenshot("p132-settings-restored.png")
        for (group in listOf("Конфиденциальность", "Внешний вид", "Геолокация", "Уведомления", "Аккаунт", "Помощь")) {
            compose.onNodeWithText(group).performScrollTo().assertIsDisplayed()
        }
        compose.onNodeWithText("Помощь и поддержка").performScrollTo().performClick()
        compose.waitUntil(20_000) {
            compose.onAllNodesWithText("Популярные вопросы").fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithText("Назад").performClick()
        compose.waitUntil(20_000) { root.state.value.screen == AccountScreen.SETTINGS }
        compose.onNodeWithText("Запросить удаление аккаунта").performScrollTo().performClick()
        compose.onNodeWithText("Отмена").assertIsDisplayed().performClick()
        compose.onNodeWithText("Выйти из аккаунта").performScrollTo().assertIsDisplayed()
    }

    @Test fun accountSettingsSurviveAForceStoppedProcess() {
        compose.runOnIdle { root = ViewModelProvider(compose.activity)[AccountViewModel::class.java] }
        compose.waitUntil(30_000) {
            val state = root.state.value
            state.screen == AccountScreen.HOME && !state.busy && !state.offline && state.profile != null
        }
        compose.onNodeWithTag("home-settings").assertIsEnabled().performClick()
        assertRestoredSettings()
        TestEvidence.screenshot("p132-settings-after-force-stop.png")
    }

    private fun assertRestoredSettings() {
        compose.waitUntil(20_000) { compose.onAllNodesWithText("Настройки").fetchSemanticsNodes().isNotEmpty() }
        assertEquals(ThemeMode.DARK, ThemePreference(compose.activity).mode)
        for (label in listOf("Никто", "Все", "Тёмная")) {
            val selected = hasText(label) and isSelected()
            compose.waitUntil(20_000) { compose.onAllNodes(selected).fetchSemanticsNodes().size == 1 }
            compose.onNode(selected).performScrollTo().assertIsDisplayed()
        }
    }
}
