package ru.krapiva.app.widgets

import android.appwidget.AppWidgetHost
import android.appwidget.AppWidgetHostView
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import android.graphics.drawable.ColorDrawable
import android.net.ConnectivityManager
import android.view.View
import androidx.compose.ui.graphics.toArgb
import android.os.Bundle
import android.os.ParcelFileDescriptor
import android.view.Gravity
import android.widget.FrameLayout
import android.widget.TextView
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.lifecycle.ViewModelProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import ru.krapiva.app.MainActivity
import ru.krapiva.app.R
import ru.krapiva.app.TestEvidence
import ru.krapiva.app.account.AccountViewModel
import ru.krapiva.app.designsystem.Dark
import ru.krapiva.app.designsystem.Light
import ru.krapiva.app.designsystem.ThemeMode
import ru.krapiva.app.designsystem.ThemePreference
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean

@RunWith(AndroidJUnit4::class)
class WidgetAcceptanceTest {
    @get:Rule val compose = createAndroidComposeRule<MainActivity>()

    @Test fun widgetsOpenTheAppAndClearPersonalContentOnLogout() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        assumeTrue(InstrumentationRegistry.getArguments().getString("widgetsAcceptance") == "true")
        val fixture = ParcelFileDescriptor.AutoCloseInputStream(
            instrumentation.uiAutomation.executeShellCommand("cat /data/local/tmp/p4-android.json")
        ).use { JSONObject(String(it.readBytes())) }
        val activity = compose.activity
        val launchIntent = Intent(activity.intent)
        val manager = AppWidgetManager.getInstance(activity)
        val host = AppWidgetHost(activity, 1273)
        val ids = mutableListOf<Int>()
        var hostView: AppWidgetHostView? = null
        lateinit var model: AccountViewModel
        val preference = ThemePreference(activity)
        val originalTheme = preference.mode
        fun shell(command: String) {
            ParcelFileDescriptor.AutoCloseInputStream(instrumentation.uiAutomation.executeShellCommand(command))
                .use { it.readBytes() }
        }
        fun hostWidget(provider: Class<*>, heightDp: Int = 160, widthDp: Int = 220): AppWidgetHostView {
            var view: AppWidgetHostView? = null
            compose.runOnIdle {
                val id = host.allocateAppWidgetId()
                ids += id
                assertTrue(manager.bindAppWidgetIdIfAllowed(id, ComponentName(activity, provider), Bundle().apply {
                    putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, widthDp)
                    putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, heightDp)
                }))
                val info = manager.getAppWidgetInfo(id)
                assertEquals("Widget must not register periodic polling", 0, info.updatePeriodMillis)
                view = host.createView(activity, id, info)
                val density = activity.resources.displayMetrics.density
                val width = (widthDp * density).toInt()
                val height = (heightDp * density).toInt()
                activity.addContentView(view, FrameLayout.LayoutParams(width, height, Gravity.CENTER))
                hostView = view
                WidgetViews.refresh(activity)
            }
            return checkNotNull(view)
        }
        fun removeWidgetView() {
            compose.runOnIdle {
                hostView?.let { (it.parent as? FrameLayout)?.removeView(it) }
                hostView = null
            }
        }
        fun color(view: AppWidgetHostView) =
            (view.findViewById<View>(R.id.widget_root)?.background as? ColorDrawable)?.color

        fun theme(widget: AppWidgetHostView, mode: ThemeMode) {
            val palette = if (mode == ThemeMode.DARK) Dark else Light
            compose.runOnIdle { preference.select(mode); WidgetViews.refresh(activity) }
            compose.waitUntil(15_000) { color(widget) == palette.surface.toArgb() }
        }

        fun widgetText(view: AppWidgetHostView, id: Int) = view.findViewById<TextView>(id)?.text?.toString().orEmpty()

        try {
            compose.runOnIdle {
                host.startListening()
                model = ViewModelProvider(activity)[AccountViewModel::class.java]
            }
            compose.waitUntil(20_000) { !model.state.value.busy }
            compose.runOnIdle { model.login(fixture.getString("email"), fixture.getString("password")) }
            compose.waitUntil(20_000) { model.state.value.profile != null && !model.state.value.busy }

            compose.runOnIdle { preference.select(ThemeMode.LIGHT) }
            val quick = hostWidget(QuickActionsWidget::class.java, 128, 158)
            compose.waitUntil(15_000) { quick.findViewById<TextView>(R.id.widget_collections)?.hasOnClickListeners() == true }
            val quickButtons = listOf(R.id.widget_scanner, R.id.widget_checkin, R.id.widget_collections, R.id.widget_room)
            compose.runOnIdle { quickButtons.forEach { assertTrue(quick.findViewById<View>(it).hasOnClickListeners()) } }
            theme(quick, ThemeMode.LIGHT)
            TestEvidence.screenshot("p12-7-widget-actions.png")
            theme(quick, ThemeMode.DARK)
            TestEvidence.screenshot("p12-7-widget-actions-dark.png")
            compose.runOnIdle { quick.findViewById<TextView>(R.id.widget_collections).performClick() }
            removeWidgetView()
            compose.waitUntil(15_000) { compose.onAllNodesWithText("Личные подборки").fetchSemanticsNodes().isNotEmpty() }

            val statistics = hostWidget(PersonalStatsWidget::class.java)
            compose.waitUntil(15_000) { widgetText(statistics, R.id.widget_primary).contains("Разреши показ") }
            try {
                runBlocking {
                    assertTrue(model.api.catalogGet("v1/client-settings").first.getBoolean("homeWidgets"))
                    for ((visibility, field) in listOf("private" to "positionId", "public" to "secondPositionId")) {
                        val input = JSONObject().put("positionId", fixture.getString(field))
                            .put("ratingQuarters", 16).put("body", "Синтетическая запись")
                            .put("occurredAt", "2026-11-07T12:00:00Z").put("visibility", visibility)
                        model.api.json("v1/checkins", "POST", input, requestId = UUID.randomUUID().toString())
                    }
                    model.api.catalogGet("v1/me/home")
                    model.api.editLocalDocument(WIDGET_PREFS) { it.put("statistics", true).put("recent", true) }
                }
                compose.waitUntil(15_000) { widgetText(statistics, R.id.widget_secondary).contains("Synthetic Android Второе") }
                assertFalse(widgetText(statistics, R.id.widget_secondary).contains("Тёмный Ёж"))
                theme(statistics, ThemeMode.LIGHT)
                TestEvidence.screenshot("p12-7-widget-statistics.png")
                theme(statistics, ThemeMode.DARK)
                TestEvidence.screenshot("p12-7-widget-statistics-dark.png")
                theme(statistics, ThemeMode.LIGHT)

            } finally { removeWidgetView() }

            val compactStats = hostWidget(PersonalStatsWidget::class.java, 110, 158)
            compose.waitUntil(15_000) {
                widgetText(compactStats, R.id.widget_title) == "Моя статистика" &&
                    compactStats.findViewById<View>(R.id.widget_secondary)?.visibility == View.GONE
            }
            removeWidgetView()

            val pet = runBlocking {
                val state = model.api.catalogGet("v1/pets/state").first
                model.api.catalogGet("v1/pets/catalog")
                val item = model.api.json("v1/pets/purchase", "POST",
                    JSONObject().put("definitionId", "baseball_cap").put("requestId", UUID.randomUUID().toString()))
                model.api.json("v1/pets/wear/head", "PUT", JSONObject().put("itemId", item.getString("itemId")))
                model.api.catalogGet("v1/pets/state")
                val pet = state.getJSONObject("pet")
                model.api.editLocalDocument(WIDGET_PREFS) { it.put("pet", true).put("coins", true) }
                model.api.editLocalDocument(WIDGET_MOOD) { it.put("petId", pet.getString("id")).put("mood", "Любопытство") }
                pet
            }
            val compactPet = hostWidget(PetHomeWidget::class.java, 112, 158)
            compose.waitUntil(15_000) {
                widgetText(compactPet, R.id.widget_title) == pet.getString("name") &&
                    widgetText(compactPet, R.id.widget_primary).contains("Любопытство") &&
                    compactPet.findViewById<View>(R.id.widget_secondary)?.visibility == View.GONE
            }
            removeWidgetView()

            val largePet = hostWidget(PetHomeWidget::class.java, 180, 280)
            compose.waitUntil(15_000) {
                widgetText(largePet, R.id.widget_secondary).startsWith("Одежда") &&
                    largePet.findViewById<View>(R.id.widget_pet_art)?.visibility == View.VISIBLE &&
                    color(largePet) == Light.surface.toArgb()
            }
            TestEvidence.screenshot("p12-7-widget-pet-light.png")
            theme(largePet, ThemeMode.DARK)
            TestEvidence.screenshot("p12-7-widget-pet-dark.png")
            runBlocking {
                model.api.editLocalDocument(WIDGET_MOOD) { it.put("mood", "Удовлетворение") }
            }
            compose.waitUntil(15_000) {
                widgetText(largePet, R.id.widget_primary).contains("Удовлетворение")
            }

            val connectivity = activity.getSystemService(ConnectivityManager::class.java)
            try {
                shell("cmd connectivity airplane-mode enable")
                compose.waitUntil(20_000) { connectivity.activeNetwork == null }
                val refreshed = AtomicBoolean(false)
                compose.runOnIdle { WidgetViews.refresh(activity) { refreshed.set(true) } }
                compose.waitUntil(15_000) {
                    refreshed.get() && widgetText(largePet, R.id.widget_secondary).startsWith("Одежда")
                }
                TestEvidence.screenshot("p12-7-widget-pet-offline.png")
            } finally {
                shell("cmd connectivity airplane-mode disable")
            }
            compose.waitUntil(25_000) { connectivity.activeNetwork != null }
            compose.runOnIdle { largePet.findViewById<View>(R.id.widget_root).performClick() }
            removeWidgetView()
            compose.waitUntil(20_000) {
                compose.onAllNodesWithText(pet.getString("name")).fetchSemanticsNodes().isNotEmpty()
            }

            val outgoing = hostWidget(PetHomeWidget::class.java, 180, 280)
            compose.waitUntil(15_000) { widgetText(outgoing, R.id.widget_title) == pet.getString("name") }
            compose.runOnIdle { model.logout() }
            compose.waitUntil(20_000) { model.state.value.profile == null && !model.state.value.busy }
            compose.waitUntil(15_000) {
                widgetText(outgoing, R.id.widget_title) == "KraPet" &&
                    widgetText(statistics, R.id.widget_primary).contains("Разреши показ")
            }
            assertFalse(widgetText(outgoing, R.id.widget_secondary).startsWith("Одежда"))
            TestEvidence.screenshot("p12-7-widget-pet-signed-out.png")
            removeWidgetView()
            compose.onNodeWithText("Войти").assertExists()
        } finally {
            removeWidgetView()
            compose.runOnIdle {
                preference.select(originalTheme)
                ids.forEach(host::deleteAppWidgetId)
                host.stopListening()
                // ActivityScenario matches lifecycle callbacks to its original launch intent.
                activity.intent = launchIntent
            }
        }
    }
}
