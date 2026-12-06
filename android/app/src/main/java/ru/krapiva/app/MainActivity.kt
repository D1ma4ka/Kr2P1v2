package ru.krapiva.app

import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Bundle
import android.content.Intent
import android.content.res.Configuration
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.graphics.toArgb
import ru.krapiva.app.designsystem.ThemePreference
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import ru.krapiva.app.designsystem.Dark
import ru.krapiva.app.designsystem.KraPivaTheme
import ru.krapiva.app.designsystem.Light
import ru.krapiva.app.account.AccountApp
import ru.krapiva.app.account.ProfileLink
import ru.krapiva.app.account.ProfileQrLinks
import ru.krapiva.app.widgets.WIDGET_ACTION
import ru.krapiva.app.widgets.WIDGET_DESTINATION
import ru.krapiva.app.widgets.WidgetDestination
import ru.krapiva.app.widgets.WidgetViews
import ru.krapiva.app.support.Diagnostics

class MainActivity : ComponentActivity() {
    private var profileLink by mutableStateOf<ProfileLink?>(null)
    private fun readProfileLink(value: Intent?) {
        if (value?.action == Intent.ACTION_VIEW) {
            value.dataString?.let(ProfileQrLinks(BuildConfig.PROFILE_LINK_HOST)::parse)?.let { profileLink = it }
        }
    }
    private var reminderRequest by mutableStateOf<Pair<String,String>?>(null)
    private fun readReminder(value: Intent?) {
        val owner=value?.getStringExtra("reminderOwner");val page=value?.getStringExtra("reminderPage")
        if(owner!=null && page in setOf("DRAFTS","COLLECTIONS")) reminderRequest=owner to page!!
    }
    private var widgetRequest by mutableStateOf<WidgetDestination?>(null)
    private fun readWidget(value: Intent?) {
        if (value?.action == WIDGET_ACTION) {
            val destination = value.getStringExtra(WIDGET_DESTINATION)
            widgetRequest = WidgetDestination.entries.firstOrNull { it.name == destination }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        readReminder(intent)
        readProfileLink(intent)
        readWidget(intent)
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        Diagnostics.install(applicationContext)
        readReminder(intent)
        readWidget(intent)
        if (savedInstanceState == null) readProfileLink(intent)
        else profileLink = savedInstanceState.getString("pending_profile_link")?.let {
            ProfileLink(it, savedInstanceState.getString("pending_profile_invitation"))
        }
        val appearance = ThemePreference(this)
        val systemDark = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK ==
            Configuration.UI_MODE_NIGHT_YES
        updateSystemBars(appearance.mode.isDark(systemDark))
        setContent {
            val mode = appearance.mode
            val dark = mode.isDark(isSystemInDarkTheme())
            LaunchedEffect(dark) { updateSystemBars(dark) }
            KraPivaTheme(mode, { value -> appearance.select(value); WidgetViews.refresh(this) }) {
                AccountApp(reminderRequest=reminderRequest,consumeReminder={
                reminderRequest=null;intent.removeExtra("reminderOwner");intent.removeExtra("reminderPage")
            }, profileLink = profileLink?.profileId, invitationId = profileLink?.invitationId,
                consumeProfileLink = { profileLink = null; intent.data = null },
                widgetRequest = widgetRequest, consumeWidget = {
                    widgetRequest = null
                    intent.removeExtra(WIDGET_DESTINATION)
                })
            }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        outState.putString("pending_profile_link", profileLink?.profileId)
        outState.putString("pending_profile_invitation", profileLink?.invitationId)
        super.onSaveInstanceState(outState)
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        WidgetViews.refresh(this)
    }

    private fun updateSystemBars(dark: Boolean) {
        val palette = if (dark) Dark else Light
        val background = palette.background.toArgb()
        val status = if (dark) SystemBarStyle.dark(Color.TRANSPARENT)
        else SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
        val navigation = SystemBarStyle.auto(lightScrim = background, darkScrim = background) { dark }
        enableEdgeToEdge(statusBarStyle = status, navigationBarStyle = navigation)
        window.setBackgroundDrawable(ColorDrawable(background))
    }
}
