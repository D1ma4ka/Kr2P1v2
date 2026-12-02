package ru.krapiva.app.widgets

import android.content.Context
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi

private suspend fun cache(api: AccountApi, path: String) {
    try { api.catalogGet(path) }
    catch (error: Exception) { if (error is CancellationException) throw error }
}

internal suspend fun refreshWidgetData(api: AccountApi, context: Context) {
    if (!WidgetViews.hasPersonalWidgets(context)) return
    val owner = api.ownerId() ?: return
    val prefs = api.localDocument(WIDGET_PREFS, owner)
    val flags = try { api.catalogGet("v1/client-settings").first } catch (error: Exception) {
        if (error is CancellationException) throw error
        return
    }
    if (!flags.optBoolean("homeWidgets") || api.ownerId() != owner) return
    coroutineScope {
        if (prefs.optBoolean("statistics")) {
            launch { cache(api, "v1/me/home") }
            launch { cache(api, "v1/me/badges") }
        }
        if (prefs.optBoolean("pet") && flags.optBoolean("pets")) {
            launch { cache(api, "v1/pets/state") }
            launch { cache(api, "v1/pets/catalog") }
        }
    }
}

@Composable
internal fun WidgetSettings(api: AccountApi) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var preferences by remember(api) { mutableStateOf<JSONObject?>(null) }
    var available by remember(api) { mutableStateOf(false) }
    var errorMessage by remember(api) { mutableStateOf<String?>(null) }
    var saving by remember(api) { mutableStateOf(false) }
    LaunchedEffect(api) {
        try {
            available = api.catalogGet("v1/client-settings").first.optBoolean("homeWidgets")
            if (available) preferences = api.localDocument(WIDGET_PREFS)
        } catch (error: Exception) {
            if (error is CancellationException) throw error
        }
    }
    val current = preferences ?: return
    if (!available) return
    Text("Домашние виджеты", style = MaterialTheme.typography.titleLarge)
    Text("Сведения могут быть видны на домашнем экране. Быстрые действия доступны без показа личных данных.")
    val fields = listOf("statistics" to "Показывать личную статистику",
        "recent" to "Показывать последнюю публичную запись",
        "pet" to "Показывать питомца", "coins" to "Показывать KrapiCoin")
    for ((key, label) in fields) {
        val parentAllowed = when (key) {
            "recent" -> current.optBoolean("statistics")
            "coins" -> current.optBoolean("pet")
            else -> true
        }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween) {
            Text(label, Modifier.weight(1f))
            Switch(parentAllowed && current.optBoolean(key), {
                saving = true
                errorMessage = null
                scope.launch {
                    try {
                        preferences = api.editLocalDocument(WIDGET_PREFS) { data ->
                            data.put(key, it)
                            if (key == "statistics" && !it) data.remove("recent")
                            if (key == "pet" && !it) data.remove("coins")
                        }
                        if (it) refreshWidgetData(api, context)
                    } catch (error: Exception) {
                        if (error is CancellationException) throw error
                        errorMessage = "Не удалось обновить настройки виджета."
                    } finally { saving = false }
                }
            }, enabled = parentAllowed && !saving)
        }
    }
    errorMessage?.let { Text(it, color = MaterialTheme.colorScheme.error) }
}
