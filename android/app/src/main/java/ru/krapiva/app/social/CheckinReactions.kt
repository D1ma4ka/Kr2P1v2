package ru.krapiva.app.social

import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.account.ApiFailure
import ru.krapiva.app.catalog.text
import ru.krapiva.app.designsystem.ClubCard
import ru.krapiva.app.designsystem.KraPivaColors
import ru.krapiva.app.diary.objects
import ru.krapiva.app.organizations.NotificationOption

internal enum class CheckinReaction(val wire: String, val emoji: String, val label: String) {
    TOAST("toast", "🍻", "Тост"),
    FIRE("fire", "🔥", "Огонь"),
    LIKE("like", "❤️", "Нравится"),
    CURIOUS("curious", "🤔", "Интересно"),
    LAUGH("laugh", "😂", "Смешно");

    val display: String get() = "$emoji $label"

    companion object {
        fun fromWire(wire: String?): CheckinReaction? = entries.firstOrNull { it.wire == wire }
    }
}

@Composable
internal fun CheckinReactions(
    row: JSONObject, api: AccountApi, enabled: Boolean, react: (String?) -> Unit, openProfile: (String) -> Unit,
) {
    val id = row.getString("id")
    val selected = CheckinReaction.fromWire(row.text("ownReaction"))
    val counts = row.optJSONObject("reactionCounts")
    val total = row.optInt("reactionCount")
    val prominent = CheckinReaction.entries
        .filter { (counts?.optInt(it.wire) ?: 0) > 0 }
        .sortedByDescending { counts?.optInt(it.wire) ?: 0 }
        .take(3)
    var menu by remember(id) { mutableStateOf(false) }
    var list by remember(id) { mutableStateOf(false) }
    Column {
        Row(verticalAlignment = Alignment.CenterVertically) {
            FilterChip(
                selected = selected == CheckinReaction.TOAST,
                onClick = { react(if (selected == CheckinReaction.TOAST) null else CheckinReaction.TOAST.wire) },
                enabled = enabled, label = { Text(CheckinReaction.TOAST.display) },
            )
            Box {
                TextButton({ menu = true }, enabled = enabled) { Text("Выбрать реакцию") }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                    for (reaction in CheckinReaction.entries) {
                        DropdownMenuItem(
                            text = { Text(reaction.display) },
                            onClick = { menu = false; react(reaction.wire) },
                            trailingIcon = if (reaction == selected) ({ Text("✓") }) else null,
                        )
                    }
                    if (selected != null) DropdownMenuItem(
                        text = { Text("Убрать реакцию") }, onClick = { menu = false; react(null) },
                    )
                }
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (total > 0) TextButton({ list = true }, enabled = enabled) {
                Text("Реакции · $total ${prominent.joinToString("") { it.emoji }}")
            } else Text("Реакции · 0", style = MaterialTheme.typography.bodySmall, color = KraPivaColors.Muted)
            if (selected != null && selected != CheckinReaction.TOAST) {
                Text("Ваша · ${selected.emoji}", style = MaterialTheme.typography.bodySmall)
            }
        }
    }
    if (list) ReactorsDialog(api, id, { list = false }) { user ->
        list = false
        openProfile(user)
    }
}

@Composable
private fun ReactorsDialog(api: AccountApi, id: String, close: () -> Unit, openProfile: (String) -> Unit) {
    var rows by remember(id) { mutableStateOf<List<JSONObject>>(emptyList()) }
    var cursor by remember(id) { mutableStateOf<String?>(null) }
    var next by remember(id) { mutableStateOf<String?>(null) }
    var busy by remember(id) { mutableStateOf(true) }
    var error by remember(id) { mutableStateOf<String?>(null) }
    var retry by remember(id) { mutableIntStateOf(0) }
    LaunchedEffect(api, id, cursor, retry) {
        busy = true
        error = null
        next = null
        rows = emptyList()
        try {
            val path = "v1/social/checkins/$id/reactions?limit=20" +
                (cursor?.let { "&cursor=${Uri.encode(it)}" } ?: "")
            val response = api.json(path)
            rows = response.getJSONArray("items").objects()
            next = response.text("nextCursor")
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            error = if (e is ApiFailure && e.status == 404) "Чекин недоступен." else "Реакции не загрузились."
        } finally {
            busy = false
        }
    }
    AlertDialog(
        onDismissRequest = close,
        title = { Text("Реакции на чекин") },
        text = {
            Column {
                if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                error?.let {
                    Text(it, color = MaterialTheme.colorScheme.error)
                    TextButton({ retry++ }) { Text("Повторить") }
                }
                if (!busy && error == null && rows.isEmpty()) Text("Нет доступных профилей.")
                LazyColumn(Modifier.heightIn(max = 320.dp)) {
                    items(rows, key = { it.getString("userId") }) { row ->
                        TextButton({ openProfile(row.getString("userId")) }, modifier = Modifier.fillMaxWidth()) {
                            val name = row.getString("displayName")
                            val reaction = CheckinReaction.fromWire(row.text("type"))
                            Text(listOfNotNull(reaction?.emoji, name).joinToString(" "))
                        }
                    }
                }
                next?.let { page -> TextButton({ cursor = page }) { Text("Следующая страница") } }
            }
        },
        confirmButton = { TextButton(close) { Text("Закрыть") } },
    )
}

@Composable
internal fun ReactionNotifications(api: AccountApi, openCheckin: (String) -> Unit) {
    val scope = rememberCoroutineScope()
    val setting = "v1/me/reaction-notification-settings"
    var enabled by remember(api) { mutableStateOf<Boolean?>(null) }
    var busy by remember(api) { mutableStateOf(true) }
    var error by remember(api) { mutableStateOf(false) }
    var rows by remember(api) { mutableStateOf<List<JSONObject>>(emptyList()) }
    suspend fun refresh(value: Boolean? = null) {
        busy = true
        error = false
        try {
            enabled = if (value == null) api.json(setting).getBoolean("enabled")
                else api.json(setting, "PUT", JSONObject().put("enabled", value)).getBoolean("enabled")
            rows = if (enabled == true) api.json("v1/me/reaction-notifications").getJSONArray("items").objects()
                else emptyList()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            rows = emptyList()
            error = true
        } finally {
            busy = false
        }
    }
    LaunchedEffect(api) { refresh() }
    Text("Реакции на мои чекины", style = MaterialTheme.typography.titleLarge)
    enabled?.let { current ->
        NotificationOption("Уведомления о реакциях", current, !busy) { scope.launch { refresh(it) } }
    }
    if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
    if (error) {
        Text("Уведомления о реакциях не загрузились", color = MaterialTheme.colorScheme.error)
        TextButton({ scope.launch { refresh() } }) { Text("Повторить") }
    }
    if (enabled == true && !busy && !error && rows.isEmpty()) Text("Пока нет новых реакций.")
    rows.forEach { row ->
        ClubCard(Modifier.fillMaxWidth()) {
            Text(row.getString("positionName"), style = MaterialTheme.typography.titleMedium)
            Text("Реакции · ${row.getInt("count")}")
            TextButton({ openCheckin(row.getString("checkinId")) }) { Text("Открыть чекин") }
        }
    }
}
