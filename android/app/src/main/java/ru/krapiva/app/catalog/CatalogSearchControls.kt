package ru.krapiva.app.catalog

import android.net.Uri
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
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
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Button(onSearch, Modifier.weight(1f).heightIn(min = 48.dp), enabled = !state.busy || state.searching) {
            Text("Найти")
        }
        OutlinedButton({ expanded = !expanded }, Modifier.weight(1f).heightIn(min = 48.dp)) {
            Text(if (expanded) "Скрыть фильтры" else "Фильтры")
        }
    }
    if (expanded) CatalogFilterDialog(state.filters, api, state.page == CatalogPage.WISHLIST, { expanded = false }) {
        expanded = false
        model.filters(it)
        onSearch()
    }
}

internal fun CatalogFilters.forPreset(includeQuery: Boolean) = if (includeQuery) this else
    copy(q = "", sort = if (sort == "relevance") "newest" else sort)

internal fun CatalogFilters.validRanges(): Boolean {
    fun valid(value: String, max: Int) = value.isEmpty() ||
        (value.matches(Regex("[0-9]{1,3}([.][0-9]{1,2})?")) && value.toDouble() <= max &&
            (value.substringBefore('.').length <= max.toString().length))
    return valid(abvMin, 100) && valid(abvMax, 100) &&
        (abvMin.isEmpty() || abvMax.isEmpty() || abvMin.toDouble() <= abvMax.toDouble()) &&
        valid(ratingMin, 5) && valid(personalRatingMin, 5)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CatalogFilterDialog(initial: CatalogFilters, api: AccountApi, wishlist: Boolean,
    dismiss: () -> Unit, apply: (CatalogFilters) -> Unit) {
    var draft by rememberSaveable { mutableStateOf(initial.toJson().toString()) }
    val filters = remember(draft) { CatalogFilters.read(JSONObject(draft)) }
    fun update(next: CatalogFilters) { draft = next.toJson().toString() }
    var facet by rememberSaveable { mutableStateOf<String?>(null) }
    val enabled = true
    Dialog(onDismissRequest = dismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(Modifier.fillMaxSize()) {
            Column(Modifier.safeDrawingPadding().imePadding().padding(horizontal = 16.dp, vertical = 8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Фильтры пива", Modifier.weight(1f), style = MaterialTheme.typography.titleLarge)
                    OutlinedButton(dismiss) { Text("Отмена") }
                }
                Column(Modifier.weight(1f).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        val labels = mapOf("country" to "Страна", "ratingMin" to "Оценка от", "personalRatingMin" to "Моя от",
                            "abvMin" to "ABV от", "abvMax" to "ABV до", "packaging" to "Подача", "tried" to "Пробовал", "wishlist" to "Хочу")
                        val values = filters.toJson()
                        for ((key, title) in labels) {
                            val value = values.text(key) ?: continue
                            val label = when (value) { "yes" -> "да"; "no" -> "нет"; else -> servingLabels[value] ?: value }
                            InputChip(true, { values.remove(key); update(CatalogFilters.read(values)) }, { Text("$title · $label ×") })
                        }
                    }
                    val selectedStyles = filters.styleIds + listOf(filters.styleId).filter(String::isNotBlank)
                    val selectedBreweries = filters.breweryIds + listOf(filters.breweryId).filter(String::isNotBlank)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        OutlinedButton({ facet = "styles" }, enabled = enabled) { Text("Стили${if (selectedStyles.isEmpty()) "" else " · ${selectedStyles.size}"}") }
                        OutlinedButton({ facet = "breweries" }, enabled = enabled) { Text("Пивоварни${if (selectedBreweries.isEmpty()) "" else " · ${selectedBreweries.size}"}") }
                    }
                    facet?.let { kind ->
                        val styles = kind == "styles"
                        CatalogFacetPicker(api, kind, if (styles) selectedStyles else selectedBreweries, { facet = null }) { ids ->
                            update(if (styles) filters.copy(styleIds = ids, styleId = "", styleLabel = "")
                                else filters.copy(breweryIds = ids, breweryId = "", breweryLabel = ""))
                            facet = null
                        }
                    }
                    Text("Сортировка", style = MaterialTheme.typography.titleSmall)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("newest" to "Новые", "name" to "Название", "abv" to "Крепость", "rating" to "Рейтинг",
                            "popular" to "Популярность", "relevance" to "Релевантность").forEach { (key, label) ->
                            FilterChip(filters.sort == key, { update(filters.copy(sort = key)) }, label = { Text(label) },
                                enabled = enabled && (key != "relevance" || filters.q.isNotBlank()))
                        }
                    }
                    Text("Формат подачи", style = MaterialTheme.typography.titleSmall)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        servingLabels.entries.take(3).forEach { (key, label) ->
                            FilterChip(filters.packaging == key, { update(filters.copy(packaging = key.takeUnless { filters.packaging == key }.orEmpty())) },
                                label = { Text(label) }, enabled = enabled)
                        }
                    }
                    CatalogInput("Страна пивоварни", filters.country, enabled) { update(filters.copy(country = it.take(100))) }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Column(Modifier.weight(1f)) { CatalogInput("Крепость от, %", filters.abvMin, enabled) { update(filters.copy(abvMin = it.replace(',', '.').take(6))) } }
                        Column(Modifier.weight(1f)) { CatalogInput("Крепость до, %", filters.abvMax, enabled) { update(filters.copy(abvMax = it.replace(',', '.').take(6))) } }
                    }
                    CatalogInput("Средняя оценка от", filters.ratingMin, enabled) { update(filters.copy(ratingMin = it.replace(',', '.').take(4))) }
                    CatalogInput("Моя оценка от", filters.personalRatingMin, enabled) { update(filters.copy(personalRatingMin = it.replace(',', '.').take(4))) }
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("yes" to "Попробовано", "no" to "Не пробовал").forEach { (key, label) ->
                            FilterChip(filters.tried == key, { update(filters.copy(tried = key.takeUnless { filters.tried == key }.orEmpty())) },
                                label = { Text(label) }, enabled = enabled)
                        }
                        if (!wishlist) FilterChip(filters.wishlist == "yes", {
                            update(filters.copy(wishlist = if (filters.wishlist == "yes") "" else "yes"))
                        }, label = { Text("В списке желаний") }, enabled = enabled)
                    }
                    if (!filters.validRanges()) Text("Проверьте крепость (0–100%) и оценки (0–5).", color = MaterialTheme.colorScheme.error)
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton({ update(CatalogFilters(q = initial.q)) }, Modifier.weight(1f)) { Text("Сбросить") }
                    Button({ apply(filters) }, Modifier.weight(1.4f), enabled = filters.validRanges()) { Text("Применить фильтры") }
                }
            }
        }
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
            val pathQuery = query
            val path = "v1/$kind?q=${Uri.encode(query.trim())}&limit=50" + (cursor?.let { "&cursor=${Uri.encode(it)}" } ?: "")
            val data = api.catalogGet(path, cancellableRead = true).first
            if (pathQuery != query) return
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
            if (kind == "styles") MenuStyles.classify(row.text("name"))?.family?.let(labels::get) ?: row.getString("name").substringBefore(" - ", "Другие стили") else ""
        }
    }
    AlertDialog(
        onDismissRequest = close, title = { Text(if (kind == "styles") "Стили" else "Пивоварни") },
        text = {
            LazyColumn(Modifier.heightIn(max = 400.dp)) {
                item { CatalogInput("Поиск по названию", query, true) { query = it.take(120) } }
                families.forEach { (family, group) ->
                    if (family.isNotEmpty()) item {
                        val ids = group.map { it.getString("id") }.toSet()
                        val checked = selected.containsAll(ids)
                        OutlinedButton({
                            selected = if (checked) selected - ids else selected + ids
                        }, enabled = checked || (selected + ids).size <= 20) {
                            Text("$family · ${selected.intersect(ids).size}/${ids.size} на странице")
                        }
                    }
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
                if (rows.isEmpty() && !loading && !error) item { Text("Совпадений нет") }
                if (error) item { TextButton({ retry++ }) { Text("Повторить загрузку") } }
                if (next != null && !loading) item { TextButton({ scope.launch { load(next) } }) { Text("Загрузить ещё") } }
            }
        },
        confirmButton = { TextButton({ apply(selected) }) { Text("Выбрать · ${selected.size}") } },
        dismissButton = { TextButton({ selected = emptySet() }) { Text("Очистить") } },
    )
}

@Composable
internal fun CatalogPresets(api: AccountApi, filters: CatalogFilters, pageBusy: Boolean, offline: Boolean, apply: (CatalogFilters) -> Unit, more: @Composable () -> Unit) {
    var expanded by rememberSaveable { mutableStateOf(false) }
    var presets by remember(api) { mutableStateOf(emptyList<JSONObject>()) }
    var ideas by remember(api) { mutableStateOf<JSONObject?>(null) }
    var candidate by rememberSaveable { mutableStateOf("") }
    var review by rememberSaveable { mutableStateOf(false) }
    var includeQuery by rememberSaveable { mutableStateOf(false) }
    var editingConditions by rememberSaveable { mutableStateOf(false) }
    var version by rememberSaveable { mutableIntStateOf(-1) }
    var advisor by rememberSaveable { mutableStateOf(false) }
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
    fun begin(value: JSONObject?, update: Boolean, copy: Boolean = false) {
        id = value?.getString("id") ?: UUID.randomUUID().toString()
        name = value?.getString("name").orEmpty()
        version = value?.getInt("version") ?: -1
        candidate = (value?.getJSONObject("filters") ?: filters.toJson()).toString()
        includeQuery = value != null && !value.getJSONObject("filters").text("q").isNullOrBlank()
        if (copy) {
            id = UUID.randomUUID().toString()
            name = name.take(72) + " · копия"
            version = -1
        }
        replace = update
        editing = true
    }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedButton({ expanded = !expanded }, Modifier.weight(1f)) { Text(if (expanded) "Скрыть мои фильтры" else "Мои фильтры") }
        more()
    }
    if (!expanded) return
    if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
    error?.let { Text(it, color = MaterialTheme.colorScheme.error); TextButton({ scope.launch { run { load() } } }) { Text("Повторить") } }
    OutlinedButton({ begin(null, true) }, enabled = !busy && !offline && !pageBusy) { Text("Сохранить текущий фильтр") }
    FilledTonalButton({ advisor = !advisor }, enabled = !busy && !offline) { Text("Подобрать под мой вкус") }
    presets.forEach { value ->
        var menu by remember(value.getString("id")) { mutableStateOf(false) }
        ListItem(
            headlineContent = { Text(value.getString("name")) },
            modifier = Modifier.clickable(enabled = !pageBusy) { apply(CatalogFilters.read(value.getJSONObject("filters"))) },
            trailingContent = {
                Box {
                    OutlinedButton({ menu = true }, enabled = !busy && !offline) { Text("Изменить") }
                    DropdownMenu(menu, { menu = false }) {
                        DropdownMenuItem({ Text("Переименовать") }, { menu = false; begin(value, false) })
                        DropdownMenuItem({ Text("Изменить условия") }, { menu = false; begin(value, true); editingConditions = true })
                        DropdownMenuItem({ Text("Создать копию") }, { menu = false; begin(value, true, copy = true) })
                        DropdownMenuItem({ Text("Удалить") }, { menu = false; delete = value })
                    }
                }
            },
        )
    }
    if (advisor) ideas?.let { data ->
        Text(if (data.getBoolean("personalized")) "На основе ваших интересов" else "Стартовые фильтры", style = MaterialTheme.typography.titleMedium)
        data.getJSONArray("items").objects().forEach { idea ->
            ListItem(
                headlineContent = { Text(idea.getString("title")) }, supportingContent = { Text(idea.getString("reason")) },
                modifier = Modifier.clickable(enabled = !pageBusy) { candidate = idea.getJSONObject("filters").toString(); review = true },
            )
        }
    }
    if (review || editingConditions) CatalogFilterDialog(CatalogFilters.read(JSONObject(candidate)), api, false, {
        if (editingConditions) editing = false
        review = false
        editingConditions = false
    }) {
        if (review) apply(it) else candidate = it.toJson().toString()
        review = false
        editingConditions = false
    }
    if (editing && !editingConditions) AlertDialog(onDismissRequest = { if (!busy) editing = false }, title = { Text("Название фильтра") }, text = {
        Column {
            CatalogInput("Название", name, !busy) { name = it.take(80) }
            if (replace && JSONObject(candidate).text("q") != null) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(includeQuery, { includeQuery = it }, enabled = !busy)
                    Text("Включить текст запроса", Modifier.clickable(enabled = !busy) { includeQuery = !includeQuery })
                }
            }
            error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        }
    }, confirmButton = {
        TextButton({ scope.launch { run {
            val conditions = if (replace) CatalogFilters.read(JSONObject(candidate)).forPreset(includeQuery).toJson()
                else JSONObject(candidate)
            val data = JSONObject().put("name", name.trim()).put("filters", conditions)
            if (version >= 0) data.put("version", version)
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
