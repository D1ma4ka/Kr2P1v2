package ru.krapiva.app.diary

import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.catalog.text
import ru.krapiva.app.designsystem.ClubGlyph
import ru.krapiva.app.designsystem.ClubIcon
import ru.krapiva.app.designsystem.ClubPhoto

@Composable
internal fun CompanionPicker(api: AccountApi, current: Array<String>, onDone: (Array<String>) -> Unit, onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    var query by rememberSaveable { mutableStateOf("") }
    var selected by rememberSaveable { mutableStateOf(current) }
    var rows by remember { mutableStateOf(emptyList<JSONObject>()) }
    var next by remember { mutableStateOf<String?>(null) }
    var requested by remember { mutableIntStateOf(0) }
    var busy by remember { mutableStateOf(true) }
    var failure by remember { mutableStateOf(false) }

    suspend fun load(term: String, cursor: String? = null) {
        val path = "v1/friends?limit=30&q=${Uri.encode(term.trim())}" +
            (cursor?.let { "&cursor=${Uri.encode(it)}" } ?: "")
        try {
            val page = api.json(path)
            if (term != query) return
            val previous = if (cursor == null) emptyList() else rows
            rows = (previous + page.getJSONArray("items").objects()).distinctBy { it.getString("userId") }
            next = page.text("nextCursor")
            failure = false
        } catch (cancel: CancellationException) {
            throw cancel
        } catch (_: Exception) {
            if (term == query) failure = true
        } finally {
            if (term == query) busy = false
        }
    }
    LaunchedEffect(query, requested) {
        busy = true
        failure = false
        rows = emptyList()
        next = null
        delay(250)
        load(query)
    }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("С кем вы были?") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(query, { query = it.take(80) }, label = { Text("Имя или никнейм") },
                    singleLine = true, modifier = Modifier.fillMaxWidth())
                Text("Выбрано ${selected.size} из 10. Отметки появятся после согласия друзей.")
                if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                if (failure) {
                    Text("Не удалось загрузить друзей", color = MaterialTheme.colorScheme.error)
                    TextButton({ requested++ }) { Text("Повторить") }
                }
                if (!busy && !failure && rows.isEmpty()) Text("Друзья не найдены")
                LazyColumn(
                    Modifier.fillMaxWidth().heightIn(max = 300.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    items(rows, key = { it.getString("userId") }) { row ->
                        val id = row.getString("userId")
                        val checked = id in selected
                        fun toggle() {
                            selected = if (checked) selected.filterNot { it == id }.toTypedArray()
                            else (selected.toList() + id).toTypedArray()
                        }
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            CompanionAvatar(api, row, Modifier.size(36.dp))
                            Column(Modifier.weight(1f)) {
                                Text(row.getString("displayName"), maxLines = 2, overflow = TextOverflow.Ellipsis)
                                row.text("handle")?.let { Text("@$it", style = MaterialTheme.typography.bodySmall) }
                            }
                            Checkbox(checked, { toggle() }, enabled = checked || selected.size < 10)
                        }
                    }
                    next?.let { cursor ->
                        item {
                            TextButton({
                                busy = true
                                scope.launch { load(query, cursor) }
                            }, enabled = !busy) { Text("Ещё друзья") }
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton({ onDone(selected) }) { Text("Готово") } },
        dismissButton = { TextButton(onClose) { Text("Отмена") } },
    )
}

@Composable
internal fun CheckinCompanions(api: AccountApi, data: JSONObject, enabled: Boolean, openProfile: (String) -> Unit) {
    val rows = data.optJSONArray("companions")?.objects().orEmpty()
    if (rows.isEmpty()) return
    var expanded by remember(data.getString("id")) { mutableStateOf(false) }
    Text("Вместе с", style = MaterialTheme.typography.labelLarge)
    Row(verticalAlignment = Alignment.CenterVertically) {
        for (friend in rows.take(4)) {
            CompanionAvatar(api, friend, Modifier.size(44.dp).padding(3.dp).clickable(enabled = enabled) {
                openProfile(friend.getString("userId"))
            })
        }
        if (rows.size > 4) TextButton({ expanded = true }, enabled = enabled) { Text("+${rows.size - 4}") }
    }
    TextButton({ expanded = true }, enabled = enabled, contentPadding = PaddingValues(0.dp)) {
        Text(rows.joinToString(", ") { it.text("handle")?.let { handle -> "@$handle" } ?: it.getString("displayName") },
            maxLines = 2, overflow = TextOverflow.Ellipsis)
    }
    if (expanded) AlertDialog(
        onDismissRequest = { expanded = false },
        title = { Text("Вместе с") },
        text = {
            LazyColumn(Modifier.heightIn(max = 320.dp)) {
                items(rows, key = { it.getString("userId") }) { friend ->
                    TextButton({
                        expanded = false
                        openProfile(friend.getString("userId"))
                    }) {
                        Text(friend.text("handle")?.let { "@$it" } ?: friend.getString("displayName"))
                    }
                }
            }
        },
        confirmButton = { TextButton({ expanded = false }) { Text("Закрыть") } },
    )
}

@Composable
internal fun CompanionAvatar(api: AccountApi, friend: JSONObject, modifier: Modifier) {
    val avatar = friend.text("avatarAssetId")
    if (avatar != null) ClubPhoto(api, avatar, friend.getString("displayName"), modifier.clip(CircleShape))
    else Box(modifier.clip(CircleShape).background(MaterialTheme.colorScheme.surfaceVariant), contentAlignment = Alignment.Center) {
        ClubGlyph(ClubIcon.PERSON, Modifier.size(22.dp), description = friend.getString("displayName"))
    }
}
