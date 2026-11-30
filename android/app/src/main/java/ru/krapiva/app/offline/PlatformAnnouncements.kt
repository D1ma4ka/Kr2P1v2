package ru.krapiva.app.offline

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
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
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.designsystem.ClubCard
import ru.krapiva.app.diary.objects

@Composable
internal fun PlatformAnnouncements(api: AccountApi) {
    val scope = rememberCoroutineScope()
    var items by remember(api) { mutableStateOf(emptyList<JSONObject>()) }
    var preference by remember(api) { mutableStateOf<Boolean?>(null) }
    var updating by remember(api) { mutableStateOf(false) }
    var error by remember(api) { mutableStateOf(false) }

    suspend fun refresh() {
        items = api.json("v1/me/platform-announcements").optJSONArray("items")?.objects().orEmpty()
    }

    LaunchedEffect(api) {
        try {
            refresh()
            preference = api.json("v1/me/platform-announcement-preference").getBoolean("enabled")
        } catch (failure: Exception) {
            if (failure is CancellationException) throw failure
        }
    }

    if (items.isEmpty() && preference == null) return
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("Объявления KraPiva", style = MaterialTheme.typography.titleLarge)
        items.forEach { item ->
            ClubCard {
                if (item.optBoolean("required")) Text("Важное сообщение", style = MaterialTheme.typography.labelLarge)
                Text(item.optString("title"), style = MaterialTheme.typography.titleMedium)
                Text(item.optString("body"))
            }
        }
        preference?.let { enabled ->
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("Новости и объявления", Modifier.weight(1f))
                Switch(enabled, onCheckedChange = { selected ->
                    updating = true
                    error = false
                    scope.launch {
                        try {
                            val response = api.json(
                                "v1/me/platform-announcement-preference",
                                "PUT",
                                JSONObject().put("enabled", selected),
                            )
                            preference = response.getBoolean("enabled")
                            refresh()
                        } catch (failure: Exception) {
                            if (failure is CancellationException) throw failure
                            error = true
                        } finally {
                            updating = false
                        }
                    }
                }, enabled = !updating)
            }
        }
        if (error) Text("Не удалось обновить объявления. Повторите позже.", color = MaterialTheme.colorScheme.error)
    }
}
