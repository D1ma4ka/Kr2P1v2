package ru.krapiva.app.support

import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.account.ApiFailure
import ru.krapiva.app.catalog.text
import ru.krapiva.app.diary.objects
import ru.krapiva.app.designsystem.ClubCard
import ru.krapiva.app.designsystem.KraPivaBackdrop
import java.util.UUID

private val ideaStatuses = mapOf("reviewing" to "На рассмотрении", "accepted" to "Принято",
    "planned" to "Запланировано", "working" to "В разработке", "completed" to "Реализовано", "rejected" to "Отклонено")

private fun JSONObject.rows(key: String) = optJSONArray(key)?.objects().orEmpty()

@Composable
internal fun HelpCenter(api: AccountApi, ideasEnabled: Boolean, onBack: () -> Unit, navigate: (String) -> Unit) {
    val context = LocalContext.current
    var faq by remember { mutableStateOf(JSONObject()) }
    var query by remember { mutableStateOf("") }
    var category by remember { mutableStateOf<String?>(null) }
    var article by remember { mutableStateOf<JSONObject?>(null) }
    var showIdeas by remember { mutableStateOf(false) }
    var offline by remember { mutableStateOf(false) }
    LaunchedEffect(api) {
        faq = withContext(Dispatchers.IO) {
            JSONObject(context.assets.open("help/faq.json").bufferedReader().use { it.readText() })
        }
        try {
            val (items, cached) = api.catalogGet("v1/help")
            faq = items
            offline = cached
        } catch (failure: Exception) {
            if (failure is CancellationException) throw failure
            offline = true
        }
    }
    val close = { if (showIdeas) showIdeas = false else onBack() }
    BackHandler(onBack = close)
    KraPivaBackdrop {
        Column(Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 12.dp)) {
            TextButton(close) { Text("Назад") }
            Text(if (showIdeas) "Предложения пользователей" else "Помощь и поддержка",
                style = MaterialTheme.typography.headlineSmall)
            if (showIdeas) {
                Ideas(api, faq.rows("categories"))
            } else {
                val categories = faq.rows("categories")
                val searching = query.isNotBlank() || category != null
                val matching = faq.rows("items").filter { item ->
                    val categoryMatches = category == null || item.optString("category") == category
                    val textMatches = query.trim().split(Regex("\\s+")).all { token ->
                        item.optString("title").contains(token, true) || item.optString("body").contains(token, true)
                    }
                    categoryMatches && textMatches && (searching || item.optBoolean("popular"))
                }
                LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    item {
                        OutlinedTextField(query, { query = it.take(100) }, Modifier.fillMaxWidth(),
                            label = { Text("Поиск по справке") }, singleLine = true)
                        HelpCategoryPicker(categories, category, "Все категории") { category = it }
                        if (offline) Text("Офлайн-справка", style = MaterialTheme.typography.labelMedium)
                        if (!searching) Text("Популярные вопросы", style = MaterialTheme.typography.titleMedium)
                        if (searching && matching.isEmpty()) Text("По вашему запросу ничего не найдено.")
                    }
                    items(matching, key = { it.getString("id") }) { item ->
                        OutlinedButton({ article = item }, Modifier.fillMaxWidth()) { Text(item.getString("title")) }
                    }
                    item {
                        if (ideasEnabled) Button({ showIdeas = true }) { Text("Предложить улучшение") }
                        FeedbackEntry(api)
                    }
                }
            }
        }
    }
    article?.let { row ->
        val destination = row.text("destination")
        AlertDialog(onDismissRequest = { article = null }, title = { Text(row.getString("title")) },
            text = { Text(row.getString("body"), Modifier.verticalScroll(rememberScrollState())) },
            confirmButton = {
                if (destination != null && destination != "support") TextButton({
                    article = null
                    navigate(destination)
                }) { Text("Открыть раздел") }
                else if (destination == "support") FeedbackEntry(api)
            },
            dismissButton = { TextButton({ article = null }) { Text("Закрыть") } })
    }
}

@Composable
private fun HelpCategoryPicker(categories: List<JSONObject>, selected: String?, placeholder: String,
    includingAll: Boolean = true, onSelect: (String?) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    val title = categories.firstOrNull { it.optString("id") == selected }?.optString("title") ?: placeholder
    androidx.compose.foundation.layout.Box {
        OutlinedButton({ expanded = true }) { Text(title) }
        DropdownMenu(expanded, { expanded = false }) {
            if (includingAll) DropdownMenuItem(text = { Text(placeholder) }, onClick = {
                onSelect(null)
                expanded = false
            })
            categories.forEach {
                DropdownMenuItem(text = { Text(it.getString("title")) }, onClick = {
                    onSelect(it.getString("id"))
                    expanded = false
                })
            }
        }
    }
}

@Composable
private fun Ideas(api: AccountApi, categories: List<JSONObject>) {
    var mine by remember { mutableStateOf(false) }
    var popular by remember { mutableStateOf(true) }
    var refresh by remember { mutableStateOf(0) }
    var ideas by remember(mine, popular) { mutableStateOf<List<JSONObject>>(emptyList()) }
    var form by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(true) }
    var voting by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(mine, popular, refresh) {
        problem = null
        loading = true
        try {
            val filter = if (mine) "mine=true" else "sort=" + if (popular) "popular" else "new"
            ideas = api.json("v1/help/ideas?$filter").rows("items")
        } catch (failure: Exception) {
            if (failure is CancellationException) throw failure
            problem = "Не удалось загрузить предложения."
        } finally { loading = false }
    }
    LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(!mine, { mine = false }, label = { Text("Опубликованные") }, enabled = !voting)
                FilterChip(mine, { mine = true }, label = { Text("Мои") }, enabled = !voting)
            }
            if (!mine) TextButton({ popular = !popular }, enabled = !voting) {
                Text(if (popular) "Сначала популярные" else "Сначала новые")
            }
            Button({ form = true }, enabled = categories.isNotEmpty()) { Text("Отправить предложение") }
            if (loading) Text("Загружаем предложения…")
            problem?.let {
                Text(it, color = MaterialTheme.colorScheme.error)
                TextButton({ refresh++ }) { Text("Повторить") }
            }
            if (!loading && problem == null && ideas.isEmpty()) Text("Предложений пока нет.")
        }
        items(ideas, key = { it.getString("id") }) { idea ->
            ClubCard {
                Text(idea.getString("title"), style = MaterialTheme.typography.titleMedium)
                Text(idea.getString("description"))
                Text(ideaStatuses[idea.getString("status")].orEmpty())
                if (idea.text("mergedInto") != null) Text("Предложение объединено с другой идеей.")
                idea.text("officialReply")?.let {
                    Text("Ответ команды", style = MaterialTheme.typography.labelLarge)
                    Text(it)
                }
                if (!mine) {
                    val voted = idea.optBoolean("voted")
                    TextButton({
                        voting = true
                        scope.launch {
                            try {
                                api.json("v1/help/ideas/${idea.getString("id")}/vote", if (voted) "DELETE" else "PUT")
                                refresh++
                            } catch (failure: Exception) {
                                if (failure is CancellationException) throw failure
                                problem = "Не удалось обновить голос."
                            } finally { voting = false }
                        }
                    }, enabled = !voting) {
                        Text(if (voted) "Отменить голос (${idea.getInt("votes")})" else "Поддержать (${idea.getInt("votes")})")
                    }
                }
            }
        }
    }
    if (form) IdeaForm(api, categories) { sent ->
        form = false
        if (sent) { mine = true; refresh++ }
    }
}

@Composable
private fun IdeaForm(api: AccountApi, categories: List<JSONObject>, close: (Boolean) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val id = remember { UUID.randomUUID().toString() }
    var title by remember { mutableStateOf("") }
    var description by remember { mutableStateOf("") }
    var category by remember { mutableStateOf<String?>(null) }
    var image by remember { mutableStateOf<Uri?>(null) }
    var busy by remember { mutableStateOf(false) }
    var submitted by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { image = it ?: image }
    AlertDialog(
        onDismissRequest = { if (!busy) close(submitted) },
        title = { Text("Предложить улучшение") },
        text = {
            Column(Modifier.heightIn(max = 420.dp).verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(title, { title = it.take(120) }, label = { Text("Название") },
                    singleLine = true, enabled = !busy && !submitted)
                OutlinedTextField(description, { description = it.take(3000) }, label = { Text("Описание") },
                    minLines = 3, enabled = !busy && !submitted)
                if (!busy && !submitted) HelpCategoryPicker(categories, category, "Выбрать категорию", false) { category = it }
                TextButton({ picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
                    enabled = !busy) { Text(if (image == null) "Прикрепить изображение" else "Заменить изображение") }
                if (image != null) TextButton({ image = null }, enabled = !busy) { Text("Убрать изображение") }
                Text("Текст идеи появится после рассмотрения. Изображение доступно команде модерации.")
                problem?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = {
            TextButton({
                busy = true
                problem = null
                scope.launch {
                    try {
                        val attachment = image?.let { readFeedbackImage(context.contentResolver, it) }
                        val payload = JSONObject().put("category", category).put("title", title.trim())
                            .put("description", description.trim())
                        val result = api.json("v1/help/ideas/$id", "PUT", payload)
                        submitted = true
                        if (attachment != null && !result.optBoolean("hasImage")) {
                            api.bytes("v1/help/ideas/$id/image", "POST", attachment.first, attachment.second)
                        }
                        close(true)
                    } catch (failure: Exception) {
                        if (failure is CancellationException) throw failure
                        problem = when {
                            submitted -> "Предложение принято. Изображение можно заменить или убрать."
                            failure is ApiFailure && failure.status == 429 -> "Дневной лимит предложений исчерпан."
                            failure is IllegalArgumentException -> failure.message ?: "Проверьте изображение."
                            else -> "Не удалось отправить предложение. Повторите попытку."
                        }
                    } finally { busy = false }
                }
            }, enabled = !busy && category != null && title.isNotBlank() && description.isNotBlank()) {
                Text(if (submitted && image == null) "Готово" else "Отправить")
            }
        },
        dismissButton = { TextButton({ close(submitted) }, enabled = !busy) { Text("Закрыть") } })
}
