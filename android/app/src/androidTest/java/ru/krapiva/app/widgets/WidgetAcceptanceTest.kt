package ru.krapiva.app.widgets

import android.appwidget.AppWidgetHost
import android.appwidget.AppWidgetHostView
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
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
import java.util.UUID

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
        fun hostWidget(provider: Class<*>): AppWidgetHostView {
            var view: AppWidgetHostView? = null
            compose.runOnIdle {
                val id = host.allocateAppWidgetId()
                ids += id
                assertTrue(manager.bindAppWidgetIdIfAllowed(id, ComponentName(activity, provider), Bundle().apply {
                    putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 220)
                    putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 160)
                }))
                view = host.createView(activity, id, manager.getAppWidgetInfo(id))
                val height = (190 * activity.resources.displayMetrics.density).toInt()
                activity.addContentView(view,
                    FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, height, Gravity.CENTER))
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
        fun widgetText(view: AppWidgetHostView, id: Int) = view.findViewById<TextView>(id)?.text?.toString().orEmpty()

        try {
            compose.runOnIdle {
                host.startListening()
                model = ViewModelProvider(activity)[AccountViewModel::class.java]
            }
            compose.waitUntil(20_000) { !model.state.value.busy }
            compose.runOnIdle { model.login(fixture.getString("email"), fixture.getString("password")) }
            compose.waitUntil(20_000) { model.state.value.profile != null && !model.state.value.busy }

            val quick = hostWidget(QuickActionsWidget::class.java)
            compose.waitUntil(15_000) { quick.findViewById<TextView>(R.id.widget_collections)?.hasOnClickListeners() == true }
            TestEvidence.screenshot("p12-7-widget-actions.png")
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
                TestEvidence.screenshot("p12-7-widget-statistics.png")

                compose.runOnIdle { model.logout() }
                compose.waitUntil(20_000) { model.state.value.profile == null && !model.state.value.busy }
                compose.waitUntil(15_000) { widgetText(statistics, R.id.widget_primary).contains("Разреши показ") }
                assertFalse(widgetText(statistics, R.id.widget_secondary).contains("Synthetic Android"))
                TestEvidence.screenshot("p12-7-widget-signed-out.png")
            } finally { removeWidgetView() }
            compose.onNodeWithText("Войти").assertExists()
        } finally {
            removeWidgetView()
            compose.runOnIdle {
                ids.forEach(host::deleteAppWidgetId)
                host.stopListening()
                // ActivityScenario matches lifecycle callbacks to its original launch intent.
                activity.intent = launchIntent
            }
        }
    }
}
