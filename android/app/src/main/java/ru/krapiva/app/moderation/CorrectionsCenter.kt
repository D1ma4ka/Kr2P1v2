package ru.krapiva.app.moderation

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.account.ApiFailure
import ru.krapiva.app.catalog.text
import ru.krapiva.app.designsystem.ClubCard
import ru.krapiva.app.diary.DiaryDates
import ru.krapiva.app.diary.objects

private fun status(value: String) = when (value) {
    "accepted" -> "Принято"
    "rejected" -> "Отклонено"
    "needs_info" -> "Требуется уточнение"
    "restored" -> "Значение восстановлено"
    "clarified" -> "Отправлено уточнение"
    "submitted" -> "Предложение отправлено"
    else -> "На рассмотрении"
}

@Composable
internal fun CorrectionsEntry(api: AccountApi) {
    var open by remember { mutableStateOf(false) }
    TextButton({ open = true }) { Text("Мои исправления каталога") }
    if (open) CorrectionsCenter(api) { open = false }
}

@Composable
private fun CorrectionsCenter(api: AccountApi, close: () -> Unit) {
    val scope = rememberCoroutineScope()
    var hasAccess by remember { mutableStateOf(false) }
    var moderate by remember { mutableStateOf(false) }
    var selectedStatus by remember { mutableStateOf<String?>(null) }
    var rows by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var next by remember { mutableStateOf<String?>(null) }
    var review by remember { mutableStateOf<JSONObject?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val base = if (moderate) "v1/moderation/catalog-corrections" else "v1/me/catalog-corrections"
    fun refresh(cursor: String? = null) {
        busy = true
        error = null
        scope.launch {
            try {
                val path = "$base?limit=20" + (selectedStatus?.let { "&status=$it" } ?: "") +
                    (cursor?.let { "&cursor=$it" } ?: "")
                val result = api.json(path)
                val items = result.getJSONArray("items").objects()
                rows = if (cursor == null) items else (rows + items).distinctBy { it.getString("id") }
                next = result.text("nextCursor")
            } catch (cancel: CancellationException) {
                throw cancel
            } catch (_: Exception) {
                rows = emptyList()
                error = "Не удалось загрузить исправления"
            } finally {
                busy = false
            }
        }
    }
    LaunchedEffect(api) {
        try {
            api.json("v1/moderation/catalog-corrections?limit=1")
            hasAccess = true
        } catch (cancel: CancellationException) {
            throw cancel
        } catch (_: Exception) {
            hasAccess = false
        }
    }
    LaunchedEffect(base, selectedStatus) { rows = emptyList(); refresh() }
    Dialog(close, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(Modifier.fillMaxSize()) {
            Column(Modifier.safeDrawingPadding().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(if (moderate) "Модерация исправлений" else "Мои исправления", Modifier.weight(1f), style = MaterialTheme.typography.titleLarge)
                    TextButton(close) { Text("Закрыть") }
                }
                if (hasAccess) TextButton({
                    selectedStatus = if (moderate) null else "pending"
                    moderate = !moderate
                }, enabled = !busy) { Text(if (moderate) "Мои исправления" else "Модерация") }
                var filter by remember { mutableStateOf(false) }
                if (moderate) Box {
                    OutlinedButton({ filter = true }, enabled = !busy) { Text(selectedStatus?.let(::status) ?: "Все статусы") }
                    DropdownMenu(filter, { filter = false }) {
                        for (value in listOf(null, "pending", "needs_info", "accepted", "rejected")) {
                            DropdownMenuItem({ Text(value?.let(::status) ?: "Все статусы") }, { selectedStatus = value; filter = false })
                        }
                    }
                }
                if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                TextButton({ refresh() }, enabled = !busy) { Text("Обновить") }
                if (!busy && error == null && rows.isEmpty()) Text("Предложений пока нет")
                LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(rows, key = { it.getString("id") }) { row ->
                        ClubCard {
                            Text(row.getString("targetLabel"), style = MaterialTheme.typography.titleMedium)
                            Text(status(row.getString("status")))
                            row.text("decision")?.let { Text(it) }
                            TextButton({ review = row }) { Text("Подробнее") }
                        }
                    }
                    next?.let { cursor -> item { TextButton({ refresh(cursor) }, enabled = !busy) { Text("Ещё") } } }
                }
            }
        }
    }
    review?.let { row -> CorrectionReview(api, base, row, moderate, refresh = { review = null; refresh() }, close = { review = null }) }
}

@Composable
private fun CorrectionReview(api: AccountApi, base: String, row: JSONObject, moderator: Boolean, refresh: () -> Unit, close: () -> Unit) {
    val scope = rememberCoroutineScope()
    val id = row.getString("id")
    var history by remember(id) { mutableStateOf<List<JSONObject>?>(null) }
    var note by remember(id) { mutableStateOf("") }
    var proposed by remember(id) { mutableStateOf(row.optString("proposedValue")) }
    var busy by remember(id) { mutableStateOf(false) }
    var error by remember(id) { mutableStateOf<String?>(null) }
    val current = row.getString("status")
    LaunchedEffect(id) {
        try {
            history = api.json("$base/$id/history").getJSONArray("items").objects()
        } catch (cancel: CancellationException) {
            throw cancel
        } catch (_: Exception) {
            error = "История решений недоступна"
        }
    }
    fun decide(action: String) {
        busy = true
        error = null
        scope.launch {
            try {
                val input = JSONObject().put("version", row.getInt("version"))
                if (moderator) input.put("action", action).put("reason", note.trim()).put("value", proposed.trim())
                else input.put("note", note.trim())
                api.json("$base/$id/" + if (moderator) "decision" else "clarification", "POST", input)
                refresh()
            } catch (cancel: CancellationException) {
                throw cancel
            } catch (failure: Exception) {
                error = if (failure is ApiFailure) failure.message else "Не удалось сохранить решение"
            } finally {
                busy = false
            }
        }
    }
    AlertDialog(
        onDismissRequest = { if (!busy) close() },
        title = { Text(row.getString("targetLabel")) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                val label = CorrectionTarget.entries.firstOrNull { it.apiName == row.getString("targetType") }
                    ?.fields?.firstOrNull { it.first == row.getString("field") }?.second
                label?.let { Text(it, style = MaterialTheme.typography.titleMedium) }
                Text(status(current))
                if (moderator) {
                    val before = row.getJSONObject("beforeValue")
                    val values = before.keys().asSequence().mapNotNull { before.text(it) }.joinToString(" · ")
                    Text("В каталоге · " + values.ifBlank { "Пусто" })
                }
                row.text("proposedValue")?.let { Text("Предложено · $it") }
                row.text("comment")?.let { Text(it) }
                row.text("sourceUrl")?.let { Text(it) }
                row.text("evidenceId")?.let {
                    ru.krapiva.app.designsystem.ClubPhoto(api, it, "Фото к предложению", Modifier.fillMaxWidth().height(128.dp))
                }
                history.orEmpty().forEach {
                    Text(status(it.getString("action")) + " · " + DiaryDates.display(it.getString("createdAt")))
                    it.text("note")?.let { note -> Text(note) }
                }
                if (moderator && current in listOf("pending", "needs_info")) {
                    OutlinedTextField(proposed, { proposed = it.take(1000) }, label = { Text("Значение для каталога") })
                }
                if (moderator && current != "rejected" || !moderator && current == "needs_info") {
                    OutlinedTextField(note, { note = it.take(1500) }, label = { Text(if (moderator) "Причина решения" else "Уточнение") })
                }
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                if (moderator && current in listOf("pending", "needs_info")) {
                    TextButton({ decide("accepted") }, enabled = !busy && note.isNotBlank()) { Text("Принять") }
                    TextButton({ decide("rejected") }, enabled = !busy && note.isNotBlank()) { Text("Отклонить") }
                    TextButton({ decide("needs_info") }, enabled = !busy && note.isNotBlank()) { Text("Запросить уточнение") }
                }
                if (moderator && current == "accepted") {
                    TextButton({ decide("restored") }, enabled = !busy && note.isNotBlank()) { Text("Восстановить значение") }
                }
                if (!moderator && current == "needs_info") {
                    TextButton({ decide("clarified") }, enabled = !busy && note.isNotBlank()) { Text("Отправить уточнение") }
                }
            }
        },
        confirmButton = { TextButton(close, enabled = !busy) { Text("Закрыть") } },
    )
}

@Composable
internal fun CorrectionNotifications(api: AccountApi) {
    var rows by remember(api.ownerId()) { mutableStateOf<List<JSONObject>>(emptyList()) }
    var failure by remember { mutableStateOf(false) }
    var revision by remember { mutableIntStateOf(0) }
    LaunchedEffect(api.ownerId(), revision) {
        try {
            rows = api.json("v1/me/catalog-correction-events").getJSONArray("items").objects()
            failure = false
        } catch (cancel: CancellationException) {
            throw cancel
        } catch (_: Exception) {
            failure = true
        }
    }
    if (rows.isNotEmpty()) Text("Исправления каталога", style = MaterialTheme.typography.titleLarge)
    rows.forEach {
        ClubCard {
            Text(it.getString("targetLabel"))
            Text(status(it.getString("action")))
            it.text("note")?.let { note -> Text(note) }
        }
    }
    if (failure) TextButton({ revision++ }) { Text("Обновить решения по каталогу") }
    CorrectionsEntry(api)
}
