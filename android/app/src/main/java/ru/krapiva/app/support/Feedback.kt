package ru.krapiva.app.support

import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.catalog.text
import ru.krapiva.app.diary.objects
import java.time.Instant
import java.util.UUID

private const val feedbackDraft = "feedback-draft-v1"
private val categories = linkedMapOf("account" to "Аккаунт", "catalog" to "Каталог", "diary" to "Дневник",
    "social" to "Лента", "pet" to "Питомец", "other" to "Другое")
private val statuses = mapOf("new" to "Новое", "reviewing" to "На рассмотрении", "confirmed" to "Подтверждено",
    "working" to "В работе", "fixed" to "Исправлено", "needs_info" to "Требуется уточнение", "closed" to "Закрыто")

@Composable
internal fun FeedbackEntry(api: AccountApi, offerConsent: Boolean = false) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var enabled by remember(api) { mutableStateOf(false) }
    var consent by remember(api) { mutableStateOf(false) }
    var error by remember(api) { mutableStateOf<String?>(null) }
    var form by remember(api) { mutableStateOf(false) }
    var history by remember(api) { mutableStateOf(false) }
    LaunchedEffect(api) {
        try {
            enabled = api.catalogGet("v1/client-settings").first.optBoolean("customerSupport")
            if (enabled && offerConsent) consent = api.localDocument(DIAGNOSTIC_PREFERENCES).optBoolean("enabled")
        } catch (failure: Exception) { if (failure is CancellationException) throw failure }
    }
    if (!enabled) return
    TextButton({ form = true }) { Text("Сообщить об ошибке") }
    if (offerConsent) {
        TextButton({ history = true }) { Text("Мои обращения") }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("Отправлять обезличенные данные о сбоях", Modifier.weight(1f))
            Switch(consent, { allow ->
                scope.launch {
                    try {
                        val selected = api.editLocalDocument(DIAGNOSTIC_PREFERENCES) {
                            it.put("enabled", allow)
                            if (allow) it.put("deviceId", UUID.randomUUID().toString()).put("since", System.currentTimeMillis())
                            else { it.remove("deviceId"); it.remove("since") }
                        }
                        consent = selected.optBoolean("enabled")
                        Diagnostics.configure(selected)
                        error = null
                        if (allow) Diagnostics.flush(api, context.applicationContext)
                    } catch (failure: Exception) {
                        if (failure is CancellationException) throw failure
                        error = "Не удалось сохранить выбор."
                    }
                }
            })
        }
        Text("Отправляются тип сбоя, версия, раздел и строки кода без текста сообщения об ошибке.")
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
    }
    if (form) FeedbackForm(api) { sent -> form = false; history = sent }
    if (history) FeedbackHistory(api) { history = false }
}

@Composable
private fun FeedbackForm(api: AccountApi, close: (Boolean) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var id by remember { mutableStateOf(UUID.randomUUID().toString()) }
    var title by remember { mutableStateOf("") }
    var details by remember { mutableStateOf("") }
    var category by remember { mutableStateOf("other") }
    var attachDiagnostics by remember { mutableStateOf(false) }
    var preview by remember { mutableStateOf(false) }
    var occurredAt by remember { mutableStateOf(Instant.now().toString()) }
    var diagnosticId by remember { mutableStateOf(UUID.randomUUID().toString()) }
    var screenshot by remember { mutableStateOf<Uri?>(null) }
    var loaded by remember { mutableStateOf(false) }
    var submitted by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    fun releaseImage(uri: Uri?) {
        if (uri != null) runCatching {
            context.contentResolver.releasePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
    }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) {
            if (screenshot != uri) releaseImage(screenshot)
            runCatching { context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) }
            screenshot = uri
        }
    }
    fun draft() = JSONObject().put("id", id).put("title", title).put("details", details).put("category", category)
        .put("diagnostics", attachDiagnostics).put("occurredAt", occurredAt).put("diagnosticId", diagnosticId)
        .put("screenshot", screenshot?.toString())
        .put("submitted", submitted)
    suspend fun persist(value: JSONObject) {
        api.editLocalDocument(feedbackDraft) { stored ->
            stored.keys().asSequence().toList().forEach(stored::remove)
            value.keys().forEach { stored.put(it, value.get(it)) }
        }
    }
    LaunchedEffect(api) {
        try {
            val saved = api.localDocument(feedbackDraft)
            id = saved.optString("id", id)
            title = saved.optString("title")
            details = saved.optString("details")
            category = saved.optString("category", "other")
            attachDiagnostics = saved.optBoolean("diagnostics")
            occurredAt = saved.optString("occurredAt", occurredAt)
            diagnosticId = saved.optString("diagnosticId", diagnosticId)
            screenshot = saved.text("screenshot")?.let(Uri::parse)
            submitted = saved.optBoolean("submitted")
        } catch (error: Exception) {
            if (error is CancellationException) throw error
            problem = "Не удалось загрузить черновик."
        } finally { loaded = true }
    }
    LaunchedEffect(loaded, title, details, category, attachDiagnostics, screenshot, busy) {
        if (!loaded || busy) return@LaunchedEffect
        val copy = draft()
        try {
            delay(350)
            persist(copy)
        } catch (error: Exception) { if (error is CancellationException) throw error }
    }
    fun finish() {
        busy = true
        scope.launch {
            try {
                persist(draft())
                close(false)
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                problem = "Не удалось сохранить черновик."
            } finally { busy = false }
        }
    }
    fun send() {
        busy = true
        problem = null
        scope.launch {
            try {
                persist(draft())
                val data = JSONObject().put("title", title.trim()).put("category", category)
                    .put("details", details.trim()).put("diagnostics",
                        if (attachDiagnostics) Diagnostics.manualMetadata(occurredAt, diagnosticId) else JSONObject.NULL)
                val report = api.json("v1/me/feedback/$id", "PUT", data)
                submitted = true
                persist(draft())
                val image = screenshot
                if (image != null && !report.getBoolean("hasScreenshot")) {
                    val type = context.contentResolver.getType(image) ?: "image/jpeg"
                    require(type in setOf("image/jpeg", "image/png", "image/webp"))
                    val bytes = withContext(Dispatchers.IO) {
                        context.contentResolver.openInputStream(image)?.use { source ->
                            val maximum = 8 * 1024 * 1024
                            val buffer = java.io.ByteArrayOutputStream()
                            val chunk = ByteArray(8192)
                            var count = source.read(chunk)
                            while (count >= 0 && buffer.size() + count <= maximum) {
                                buffer.write(chunk, 0, count)
                                count = source.read(chunk)
                            }
                            require(count < 0 && buffer.size() > 0) { "Размер изображения должен быть до 8 МБ." }
                            buffer.toByteArray()
                        } ?: error("Изображение недоступно.")
                    }
                    api.bytes("v1/me/feedback/$id/screenshot", "POST", bytes, type)
                }
                releaseImage(image)
                persist(JSONObject())
                close(true)
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                problem = if (submitted) "Обращение принято. Вложение можно отправить повторно."
                    else "Не удалось отправить. Черновик сохранён."
            } finally { busy = false }
        }
    }
    AlertDialog(
        onDismissRequest = { if (!busy && loaded) finish() },
        title = { Text("Сообщить об ошибке") },
        text = {
            Column(Modifier.heightIn(max = 360.dp).verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (!loaded || busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                problem?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                if (submitted) Text("Обращение № ${id.take(8)}")
                OutlinedTextField(title, { title = it.take(120) }, label = { Text("Краткое описание") },
                    singleLine = true, enabled = loaded && !busy && !submitted)
                for ((value, label) in categories) FilterChip(category == value, { category = value },
                    { Text(label) }, enabled = loaded && !busy && !submitted)
                OutlinedTextField(details, { details = it.take(4000) }, label = { Text("Подробности") },
                    maxLines = 4, enabled = loaded && !busy && !submitted)
                TextButton({ picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
                    enabled = loaded && !busy) {
                    Text(if (screenshot == null) "Прикрепить скриншот" else "Заменить скриншот")
                }
                if (screenshot != null) {
                    Text("Скриншот выбран.")
                    TextButton({ releaseImage(screenshot); screenshot = null }, enabled = !busy) { Text("Убрать скриншот") }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(attachDiagnostics, { attachDiagnostics = it }, enabled = loaded && !busy && !submitted)
                    Text("Приложить технические данные")
                }
                TextButton({ preview = !preview }) { Text("Состав технических данных") }
                if (preview) {
                    val metadata = Diagnostics.manualMetadata(occurredAt, diagnosticId)
                    Text("KraPiva ${metadata.getString("appVersion")} · Android ${metadata.getString("osVersion")}\n" +
                        "Раздел · ${metadata.getString("section")}\nВремя · ${metadata.getString("occurredAt")}\n" +
                        "Сеанс · ${metadata.getString("sessionId")}")
                }
            }
        },
        confirmButton = {
            TextButton(::send, enabled = loaded && !busy && title.isNotBlank() && details.isNotBlank()) {
                Text(if (submitted) "Завершить отправку" else "Отправить")
            }
        },
        dismissButton = { TextButton(::finish, enabled = loaded && !busy) { Text("Сохранить черновик") } },
    )
}

@Composable
private fun FeedbackHistory(api: AccountApi, close: () -> Unit) {
    var rows by remember(api) { mutableStateOf<List<JSONObject>?>(null) }
    var error by remember(api) { mutableStateOf(false) }
    LaunchedEffect(api) {
        try { rows = api.json("v1/me/feedback").getJSONArray("items").objects() }
        catch (failure: Exception) {
            if (failure is CancellationException) throw failure
            error = true
        }
    }
    AlertDialog(onDismissRequest = close, title = { Text("Мои обращения") }, text = {
        Column(Modifier.heightIn(max = 320.dp).verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (error) Text("Не удалось загрузить обращения.")
            else if (rows == null) LinearProgressIndicator(Modifier.fillMaxWidth())
            else if (rows.isNullOrEmpty()) Text("У тебя пока нет обращений.")
            else for (item in rows.orEmpty()) {
                Text("№ ${item.getString("id").take(8)} · ${item.getString("title")}")
                Text(statuses[item.getString("status")].orEmpty(), style = MaterialTheme.typography.bodySmall)
            }
        }
    }, confirmButton = { TextButton(close) { Text("Закрыть") } })
}
