package ru.krapiva.app.diary

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.account.ApiFailure
import ru.krapiva.app.catalog.text
import ru.krapiva.app.designsystem.ClubCard
import ru.krapiva.app.moderation.ReportAction

@Composable
internal fun CheckinTaggingSetting(api: AccountApi) {
    val owner = api.ownerId()
    val scope = rememberCoroutineScope()
    var allowed by remember(owner) { mutableStateOf<String?>(null) }
    var error by remember(owner) { mutableStateOf<String?>(null) }
    var busy by remember(owner) { mutableStateOf(true) }

    fun load(choice: String? = null) {
        busy = true
        scope.launch {
            try {
                val result = if (choice == null) api.json("v1/me/checkin-tagging") else {
                    api.json("v1/me/checkin-tagging", "PUT", JSONObject().put("allow", choice))
                }
                allowed = result.getString("allow")
                error = null
            } catch (cancel: CancellationException) {
                throw cancel
            } catch (_: Exception) {
                error = if (choice == null) "Настройка недоступна" else "Не удалось сохранить настройку"
            } finally {
                busy = false
            }
        }
    }
    LaunchedEffect(owner) { load() }
    Text("Кто может отмечать меня в чекинах", style = MaterialTheme.typography.titleMedium)
    if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
    error?.let {
        Text(it, color = MaterialTheme.colorScheme.error)
        TextButton({ load() }, enabled = !busy) { Text("Обновить настройку") }
    }
    allowed?.let { current ->
        Column(Modifier.selectableGroup()) {
            for ((value, label) in listOf("friends" to "Друзья", "none" to "Никто")) {
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 48.dp)
                        .selectable(value == current, enabled = !busy, role = Role.RadioButton) { load(value) },
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    RadioButton(value == current, onClick = null)
                    Text(label, Modifier.padding(start = 12.dp))
                }
            }
        }
    }
}

@Composable
internal fun CheckinTagNotifications(api: AccountApi, openCheckin: (String) -> Unit) {
    val owner = api.ownerId()
    val scope = rememberCoroutineScope()
    var rows by remember(owner) { mutableStateOf<List<JSONObject>>(emptyList()) }
    var next by remember(owner) { mutableStateOf<String?>(null) }
    var busy by remember(owner) { mutableStateOf(true) }
    var error by remember(owner) { mutableStateOf<String?>(null) }

    fun refresh(cursor: String? = null, choice: Pair<String, String>? = null) {
        busy = true
        error = null
        scope.launch {
            try {
                choice?.let { (id, status) ->
                    api.json("v1/me/checkin-tags/$id", "PUT", JSONObject().put("status", status))
                }
                val reply = api.json("v1/me/checkin-tags?limit=20" + (cursor?.let { "&cursor=$it" } ?: ""))
                val found = reply.getJSONArray("items").objects()
                rows = if (cursor == null) found else (rows + found).distinctBy { it.getString("checkinId") }
                next = reply.text("nextCursor")
            } catch (cancel: CancellationException) {
                throw cancel
            } catch (failure: Exception) {
                if (failure is ApiFailure && failure.status == 404 && choice != null) {
                    rows = rows.filterNot { it.getString("checkinId") == choice.first }
                }
                error = "Не удалось обновить отметки. Повторите запрос."
            } finally {
                busy = false
            }
        }
    }
    LaunchedEffect(owner) { refresh() }
    Text("Отметки в чекинах", style = MaterialTheme.typography.titleLarge)
    if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
    TextButton({ refresh() }, enabled = !busy) { Text("Обновить отметки") }
    error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
    if (!busy && rows.isEmpty() && error == null) Text("Отметок пока нет")
    rows.forEach { row ->
        val id = row.getString("checkinId")
        val pending = row.getString("status") == "pending"
        val sender = row.text("handle")?.let { "@$it" } ?: row.text("displayName")
        ClubCard {
            Text(
                when {
                    sender == null -> "Подтверждённая отметка"
                    pending -> "Пользователь $sender отметил вас в чекине"
                    else -> "Вы подтвердили отметку в чекине $sender"
                },
                style = MaterialTheme.typography.titleMedium,
            )
            if (pending) {
                Text("Отметка свяжет ваш профиль с записью, включая указанное в ней место. Чекин останется в дневнике автора.")
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    TextButton({ refresh(choice = id to "accepted") }, enabled = !busy) { Text("Подтвердить") }
                    TextButton({ refresh(choice = id to "rejected") }, enabled = !busy) { Text("Отклонить") }
                }
            } else TextButton({ refresh(choice = id to "removed") }, enabled = !busy) { Text("Удалить отметку") }
            if (row.getBoolean("sourceVisible")) {
                TextButton({ openCheckin(id) }, enabled = !busy) { Text("Открыть исходный чекин") }
                row.text("tagId")?.let { tag -> ReportAction(api, "companion", tag, buttonLabel = "Пожаловаться на отметку") }
            }
        }
    }
    next?.let { cursor -> TextButton({ refresh(cursor) }, enabled = !busy) { Text("Ещё отметки") } }
}
