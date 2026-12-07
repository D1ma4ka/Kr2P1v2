package ru.krapiva.app.catalog

import android.net.Uri
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.diary.objects
import ru.krapiva.app.menu.MenuStyles
import java.util.UUID

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun CatalogFilterPanel(state: CatalogState, model: CatalogViewModel, api: AccountApi, onSearch: () -> Unit) {
    var expanded by rememberSaveable { mutableStateOf(false) }
    var facet by rememberSaveable { mutableStateOf<String?>(null) }
    val filters = state.filters
    val enabled = !state.busy
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Button(onSearch, Modifier.weight(1f).heightIn(min = 48.dp), enabled = !state.busy || state.searching) {
            Text("Найти")
        }
        OutlinedButton({ expanded = !expanded }, Modifier.weight(1f).heightIn(min = 48.dp)) {
            Text(if (expanded) "Скрыть фильтры" else "Фильтры")
        }
    }
    if (expanded) Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        val selectedStyles = filters.styleIds + listOf(filters.styleId).filter(String::isNotBlank)
        val selectedBreweries = filters.breweryIds + listOf(filters.breweryId).filter(String::isNotBlank)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            OutlinedButton({ facet = "styles" }, enabled = enabled) { Text("Стили${if (selectedStyles.isEmpty()) "" else " · ${selectedStyles.size}"}") }
            OutlinedButton({ facet = "breweries" }, enabled = enabled) { Text("Пивоварни${if (selectedBreweries.isEmpty()) "" else " · ${selectedBreweries.size}"}") }
        }
        facet?.let { kind ->
            val styles = kind == "styles"
            CatalogFacetPicker(api, kind, if (styles) selectedStyles else selectedBreweries, { facet = null }) { ids ->
                model.filters(if (styles) filters.copy(styleIds = ids, styleId = "", styleLabel = "")
                    else filters.copy(breweryIds = ids, breweryId = "", breweryLabel = ""))
                facet = null
            }
        }
        Text("Сортировка", style = MaterialTheme.typography.titleSmall)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf("newest" to "Новые", "name" to "Название", "abv" to "Крепость", "rating" to "Рейтинг",
                "popular" to "Популярность", "relevance" to "Релевантность").forEach { (key, label) ->
                FilterChip(filters.sort == key, { model.filters(filters.copy(sort = key)) }, label = { Text(label) },
                    enabled = enabled && (key != "relevance" || filters.q.isNotBlank()))
            }
        }
        Text("Формат подачи", style = MaterialTheme.typography.titleSmall)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            servingLabels.entries.take(3).forEach { (key, label) ->
                FilterChip(filters.packaging == key, { model.filters(filters.copy(packaging = key.takeUnless { filters.packaging == key }.orEmpty())) },
                    label = { Text(label) }, enabled = enabled)
            }
        }
        CatalogInput("Страна пивоварни", filters.country, enabled) { model.filters(filters.copy(country = it.take(100))) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Column(Modifier.weight(1f)) { CatalogInput("Крепость от, %", filters.abvMin, enabled) { model.filters(filters.copy(abvMin = it.replace(',', '.').take(6))) } }
            Column(Modifier.weight(1f)) { CatalogInput("Крепость до, %", filters.abvMax, enabled) { model.filters(filters.copy(abvMax = it.replace(',', '.').take(6))) } }
        }
        CatalogInput("Средняя оценка от", filters.ratingMin, enabled) { model.filters(filters.copy(ratingMin = it.replace(',', '.').take(4))) }
        CatalogInput("Моя оценка от", filters.personalRatingMin, enabled) { model.filters(filters.copy(personalRatingMin = it.replace(',', '.').take(4))) }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf("yes" to "Попробовано", "no" to "Не пробовал").forEach { (key, label) ->
                FilterChip(filters.tried == key, { model.filters(filters.copy(tried = key.takeUnless { filters.tried == key }.orEmpty())) },
                    label = { Text(label) }, enabled = enabled)
            }
            if (state.page != CatalogPage.WISHLIST) FilterChip(filters.wishlist == "yes", {
                model.filters(filters.copy(wishlist = if (filters.wishlist == "yes") "" else "yes"))
            }, label = { Text("В списке желаний") }, enabled = enabled)
        }
        CatalogAction("Применить фильтры", enabled) { expanded = false; model.refresh() }
        TextButton(model::resetFilters, enabled = enabled) { Text("Сбросить фильтры") }
    }
}

@Composable
private fun CatalogFacetPicker(api: AccountApi, kind: String, initial: Set<String>, close: () -> Unit, apply: (Set<String>) -> Unit) {
    var selected by remember(initial) { mutableStateOf(initial) }
    var query by rememberSaveable { mutableStateOf("") }
    var rows by remember(kind) { mutableStateOf(emptyList<JSONObject>()) }
    var next by remember(kind) { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(false) }
    var retry by remember { mutableIntStateOf(0) }
    val scope = rememberCoroutineScope()
    suspend fun load(cursor: String?) {
        loading = true
        error = false
        try {
            val path = "v1/$kind?q=${Uri.encode(query.trim())}&limit=50" + (cursor?.let { "&cursor=${Uri.encode(it)}" } ?: "")
            val data = api.catalogGet(path).first
            rows = ((if (cursor == null) emptyList() else rows) + data.getJSONArray("items").objects()).distinctBy { it.getString("id") }
            next = data.text("nextCursor")
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            error = true
        } finally { loading = false }
    }
    LaunchedEffect(kind, query, retry) {
        rows = emptyList()
        next = null
        if (query.isNotBlank()) delay(250)
        load(null)
    }
    val families = remember(rows, kind) {
        val labels = MenuStyles.families.associate { it.id to it.title }
        rows.groupBy { row ->
            if (kind == "styles") MenuStyles.classify(row.text("name"))?.family?.let(labels::get) ?: "Другие стили" else ""
        }
    }
    AlertDialog(
        onDismissRequest = close, title = { Text(if (kind == "styles") "Стили" else "Пивоварни") },
        text = {
            LazyColumn(Modifier.heightIn(max = 400.dp)) {
                item { CatalogInput("Поиск по названию", query, true) { query = it.take(120) } }
                families.forEach { (family, group) ->
                    if (family.isNotEmpty()) item { Text(family, Modifier.padding(top = 12.dp), style = MaterialTheme.typography.titleSmall) }
                    items(group, key = { it.getString("id") }) { row ->
                        val id = row.getString("id")
                        val checked = id in selected
                        val enabled = checked || selected.size < 20
                        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(enabled = enabled) {
                            selected = if (checked) selected - id else selected + id
                        }, verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(checked, onCheckedChange = null, modifier = Modifier.padding(end = 12.dp), enabled = enabled)
                            Text(row.getString("name"))
                        }
                    }
                }
                if (loading) item { LinearProgressIndicator(Modifier.fillMaxWidth()) }
                if (error) item { TextButton({ retry++ }) { Text("Повторить загрузку") } }
                if (next != null && !loading) item { TextButton({ scope.launch { load(next) } }) { Text("Загрузить ещё") } }
            }
        },
        confirmButton = { TextButton({ apply(selected) }) { Text("Выбрать · ${selected.size}") } },
        dismissButton = { TextButton({ selected = emptySet() }) { Text("Очистить") } },
    )
}

@Composable
internal fun CatalogPresets(api: AccountApi, filters: CatalogFilters, pageBusy: Boolean, offline: Boolean, apply: (CatalogFilters) -> Unit) {
    var expanded by rememberSaveable { mutableStateOf(false) }
    var presets by remember(api) { mutableStateOf(emptyList<JSONObject>()) }
    var ideas by remember(api) { mutableStateOf<JSONObject?>(null) }
    var edit by remember { mutableStateOf<JSONObject?>(null) }
    var editing by rememberSaveable { mutableStateOf(false) }
    var replace by rememberSaveable { mutableStateOf(false) }
    var id by rememberSaveable { mutableStateOf("") }
    var name by rememberSaveable { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var delete by remember { mutableStateOf<JSONObject?>(null) }
    val scope = rememberCoroutineScope()
    suspend fun load() {
        presets = api.json("v1/me/catalog-filters").getJSONArray("items").objects()
        ideas = api.json("v1/me/catalog-suggestions")
    }
    suspend fun run(action: suspend () -> Unit) {
        busy = true
        error = null
        try { action() } catch (e: Exception) {
            if (e is CancellationException) throw e
            error = e.localizedMessage?.takeIf { e is ru.krapiva.app.account.ApiFailure } ?: "Не удалось загрузить фильтры. Повторите попытку."
        } finally { busy = false }
    }
    LaunchedEffect(expanded, offline) { if (expanded && !offline) run { load() } }
    fun begin(value: JSONObject?, update: Boolean) {
        id = value?.getString("id") ?: UUID.randomUUID().toString()
        name = value?.getString("name").orEmpty()
        edit = value
        replace = update
        editing = true
    }
    TextButton({ expanded = !expanded }) { Text(if (expanded) "Скрыть мои фильтры" else "Мои фильтры") }
    if (!expanded) return
    if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
    error?.let { Text(it, color = MaterialTheme.colorScheme.error); TextButton({ scope.launch { run { load() } } }) { Text("Повторить") } }
    OutlinedButton({ begin(null, true) }, enabled = !busy && !offline && !pageBusy) { Text("Сохранить текущий фильтр") }
    presets.forEach { value ->
        var menu by remember(value.getString("id")) { mutableStateOf(false) }
        ListItem(
            headlineContent = { Text(value.getString("name")) },
            modifier = Modifier.clickable(enabled = !pageBusy) { apply(CatalogFilters.read(value.getJSONObject("filters"))) },
            trailingContent = {
                Box {
                    TextButton({ menu = true }, enabled = !busy && !offline) { Text("Ещё") }
                    DropdownMenu(menu, { menu = false }) {
                        DropdownMenuItem({ Text("Переименовать") }, { menu = false; begin(value, false) })
                        DropdownMenuItem({ Text("Заменить текущими фильтрами") }, { menu = false; begin(value, true) })
                        DropdownMenuItem({ Text("Удалить") }, { menu = false; delete = value })
                    }
                }
            },
        )
    }
    ideas?.let { data ->
        Text(if (data.getBoolean("personalized")) "На основе ваших интересов" else "Стартовые фильтры", style = MaterialTheme.typography.titleMedium)
        data.getJSONArray("items").objects().forEach { idea ->
            ListItem(
                headlineContent = { Text(idea.getString("title")) }, supportingContent = { Text(idea.getString("reason")) },
                modifier = Modifier.clickable(enabled = !pageBusy) { apply(CatalogFilters.read(idea.getJSONObject("filters"))) },
            )
        }
    }
    if (editing) AlertDialog(onDismissRequest = { if (!busy) editing = false }, title = { Text("Название фильтра") }, text = {
        CatalogInput("Название", name, !busy) { name = it.take(80) }
    }, confirmButton = {
        TextButton({ scope.launch { run {
            val prior = edit ?: presets.find { it.getString("id") == id }
            val data = JSONObject().put("name", name.trim()).put("filters", if (replace || prior == null) filters.toJson() else prior.getJSONObject("filters"))
            prior?.let { data.put("version", it.getInt("version")) }
            api.json("v1/me/catalog-filters/$id", "PUT", data)
            editing = false
            load()
        } } }, enabled = !busy && name.isNotBlank()) { Text("Сохранить") }
    }, dismissButton = { TextButton({ editing = false }, enabled = !busy) { Text("Отмена") } })
    delete?.let { value ->
        AlertDialog(onDismissRequest = { delete = null }, title = { Text("Удалить «${value.getString("name")}»?") }, confirmButton = {
            TextButton({ scope.launch { run {
                api.json("v1/me/catalog-filters/${value.getString("id")}", "DELETE")
                delete = null
                load()
            } } }, enabled = !busy) { Text("Удалить") }
        }, dismissButton = { TextButton({ delete = null }) { Text("Отмена") } })
    }
}
