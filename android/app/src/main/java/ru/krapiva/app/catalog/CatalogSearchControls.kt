package ru.krapiva.app.catalog

import android.net.Uri
import androidx.compose.foundation.horizontalScroll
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
import java.util.Locale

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
    var quick by rememberSaveable { mutableStateOf<String?>(null) }
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        for ((key, title) in catalogGroups) {
            val value = state.filters.summary(key)
            AssistChip({ quick = key; expanded = true }, { Text(if (value == "Все") title else "$title · $value") })
        }
        FilterChip(state.filters.tried == "no", {
            model.filters(state.filters.copy(tried = if (state.filters.tried == "no") "" else "no"))
            onSearch()
        }, { Text("Не пробовал") }, enabled = !state.busy || state.searching)
    }
    val applied = state.filters
    val chips = buildMap<String, CatalogFilters> {
        for (kind in listOf("breweries", "styles", "countries")) {
            if (applied.summary(kind) == "Все") continue
            val cleared = applied.copy(emptyGroups = applied.emptyGroups - kind)
            put("${catalogGroups[kind]} · ${applied.summary(kind)}", if (kind == "styles")
                cleared.singleStyle()
                else if (kind == "countries") cleared.copy(country = "")
                else cleared.copy(breweryIds = emptySet(), breweryId = "", breweryLabel = ""))
        }
        val fields = mapOf("abvMin" to "ABV от", "abvMax" to "ABV до",
            "ibuMin" to "IBU от", "ibuMax" to "IBU до", "volumeMin" to "мл от", "volumeMax" to "мл до",
            "packaging" to "Упаковка", "tried" to "Пробовал", "wishlist" to "Хочу", "ratingMin" to "Оценка от", "personalRatingMin" to "Моя от")
        for ((key, label) in fields) {
            val json = applied.toJson()
            val value = json.remove(key)?.toString() ?: continue
            val title = when (value) { "yes" -> "да"; "no" -> "нет"; else -> servingLabels[value] ?: value.replace("|", ", ") }
            put("$label · $title", CatalogFilters.read(json))
        }
    }
    if (chips.isNotEmpty()) Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        chips.forEach { (name, value) ->
            InputChip(true, { model.filters(value); onSearch() }, { Text("$name ×") }, enabled = !state.busy || state.searching)
        }
    }
    if (expanded) CatalogFilterDialog(state.filters, api, state.page == CatalogPage.WISHLIST, {
        expanded = false; quick = null
    }, quick, !state.busy || state.searching) {
        quick = null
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
    fun wholeRange(min: String, max: String, limit: Int): Boolean {
        fun bound(s: String) = s.isEmpty() || (s.all(Char::isDigit) && (s.toIntOrNull() ?: -1) in 0..limit)
        return bound(min) && bound(max) && (min.isEmpty() || max.isEmpty() || min.toInt() <= max.toInt())
    }
    return styleIds.size <= 20 && styleFamilies.size <= 20 && wholeRange(ibuMin, ibuMax, 1000) && wholeRange(volumeMin, volumeMax, 100000) &&
        country.split('|').let { it.size <= 20 && it.all { c -> c.length <= 100 && (country.isEmpty() || c.isNotBlank()) } } &&
        valid(abvMin, 100) && valid(abvMax, 100) &&
        (abvMin.isEmpty() || abvMax.isEmpty() || abvMin.toDouble() <= abvMax.toDouble()) &&
        valid(ratingMin, 5) && valid(personalRatingMin, 5)
}

private val catalogGroups = linkedMapOf("breweries" to "Пивоварни", "styles" to "Стили", "packaging" to "Упаковка",
    "sort" to "Сортировка", "countries" to "Страны", "ranges" to "Другие условия")
private val catalogSorts = linkedMapOf(
    "name" to "Название А–Я", "name_desc" to "Название Я–А", "newest" to "Сначала новые", "oldest" to "Сначала старые",
    "abv" to "Крепость ↑", "abv_desc" to "Крепость ↓", "ibu" to "Горечь ↑", "ibu_desc" to "Горечь ↓",
    "rating" to "Рейтинг ↓", "rating_asc" to "Рейтинг ↑", "popular" to "Популярность ↓",
    "popular_asc" to "Популярность ↑", "relevance" to "Релевантность")

private fun CatalogFilters.ids(kind: String) = if (kind == "styles") styleIds + listOf(styleId).filter(String::isNotBlank)
    else if (kind == "countries") country.split('|').filter(String::isNotBlank).toSet()
    else breweryIds + listOf(breweryId).filter(String::isNotBlank)

private fun CatalogFilters.summary(kind: String): String = when (kind) {
    in emptyGroups -> "Ничего"
    "styles" -> listOfNotNull(
        styleFamilies.size.takeIf { it > 0 }?.let { "Семейств · $it" },
        ids(kind).size.takeIf { it > 0 }?.let { "Стилей · $it" },
    ).joinToString(", ").ifEmpty { "Все" }
    "sort" -> catalogSorts[sort] ?: sort
    "packaging" -> servingLabels[packaging] ?: "Все"
    "ranges" -> listOf(abvMin, abvMax, ibuMin, ibuMax, volumeMin, volumeMax, ratingMin, personalRatingMin, tried, wishlist)
        .count(String::isNotBlank).takeIf { it > 0 }?.toString() ?: "Все"
    else -> ids(kind).size.takeIf { it > 0 }?.toString() ?: "Все"
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CatalogFilterDialog(initial: CatalogFilters, api: AccountApi, wishlist: Boolean,
    dismiss: () -> Unit, quick: String? = null, ready: Boolean = true, apply: (CatalogFilters) -> Unit) {
    var draft by rememberSaveable { mutableStateOf(initial.toJson().toString()) }
    var category by rememberSaveable { mutableStateOf(quick) }
    var editing by rememberSaveable { mutableStateOf(draft) }
    val kind = category
    val current = if (kind == null) draft else editing
    val filters = remember(current) { CatalogFilters.read(JSONObject(current)) }
    fun update(next: CatalogFilters) { editing = next.toJson().toString() }
    fun back() { if (kind != null) category = null else dismiss() }
    Dialog(onDismissRequest = ::back, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(Modifier.fillMaxSize()) {
            Column(Modifier.safeDrawingPadding().imePadding().padding(horizontal = 16.dp, vertical = 8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    TextButton(::back) { Text(if (kind == null) "Закрыть" else "Назад") }
                    if (kind == null) Text("Фильтры", Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
                    else Spacer(Modifier.weight(1f))
                    if (kind == null) TextButton({ draft = CatalogFilters(q = initial.q).toJson().toString() }) { Text("Очистить") }
                    else TextButton({ draft = editing; category = null }, enabled = filters.validRanges()) { Text("Сохранить") }
                }
                catalogGroups[kind]?.let { title ->
                    Text(title, Modifier.fillMaxWidth().padding(bottom = 8.dp), style = MaterialTheme.typography.titleLarge)
                }
                if (kind == null) {
                    Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
                        catalogGroups.forEach { (key, title) ->
                            ListItem(headlineContent = { Text(title) }, supportingContent = { Text(filters.summary(key)) },
                                modifier = Modifier.clickable { editing = draft; category = key })
                            HorizontalDivider()
                        }
                    }
                    Button({ apply(filters) }, Modifier.fillMaxWidth().heightIn(min = 52.dp), enabled = ready && filters.validRanges()) {
                        Text(if (ready) "Показать результаты" else "Дождитесь загрузки")
                    }
                } else if (kind == "styles" || kind == "breweries" || kind == "countries") {
                    CatalogFacetPicker(api, kind, filters, wishlist) { ids, none, selectedFamilies ->
                        val groups = if (none) filters.emptyGroups + kind else filters.emptyGroups - kind
                        update(if (kind == "styles") filters.copy(styleIds = ids, styleFamilies = selectedFamilies, styleId = "", styleLabel = "", emptyGroups = groups)
                            else if (kind == "countries") filters.copy(country = ids.joinToString("|"), emptyGroups = groups)
                            else filters.copy(breweryIds = ids, breweryId = "", breweryLabel = "", emptyGroups = groups))
                    }
                } else Column(Modifier.weight(1f).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    val enabled = true
                    if (kind == "sort" || kind == "packaging") {
                        val options = if (kind == "sort") catalogSorts else mapOf("" to "Все") + servingLabels.entries.take(3).associate { it.toPair() }
                        for ((key, name) in options) {
                            val active = if (kind == "sort") filters.sort == key else filters.packaging == key
                            val allowed = key != "relevance" || filters.q.isNotBlank()
                            ListItem(headlineContent = { Text(name) }, leadingContent = { RadioButton(active, null, enabled = allowed) },
                                modifier = Modifier.clickable(enabled = allowed) {
                                    update(if (kind == "sort") filters.copy(sort = key) else filters.copy(packaging = key))
                                })
                        }
                    } else {
                        CatalogInput("Горечь от, IBU", filters.ibuMin, true) { update(filters.copy(ibuMin = it.take(4))) }
                        CatalogInput("Горечь до, IBU", filters.ibuMax, true) { update(filters.copy(ibuMax = it.take(4))) }
                        CatalogInput("Объём от, мл", filters.volumeMin, true) { update(filters.copy(volumeMin = it.take(6))) }
                        CatalogInput("Объём до, мл", filters.volumeMax, true) { update(filters.copy(volumeMax = it.take(6))) }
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
                        if (!filters.validRanges()) Text("Проверьте страны, диапазоны и оценки.", color = MaterialTheme.colorScheme.error)
                    }
                }
            }
        }
    }
}

// Keep rows and status in the same snapshot, including inside the lazy list.
private data class CatalogFacetPage(
    val rows: List<JSONObject> = emptyList(),
    val next: String? = null,
    val loading: Boolean = true,
    val error: Boolean = false,
)

@Composable
private fun CatalogFacetPicker(api: AccountApi, kind: String, filters: CatalogFilters, wishlist: Boolean, change: (Set<String>, Boolean, Set<String>) -> Unit) {
    val selected = filters.ids(kind)
    val chosen = if (kind == "styles") filters.styleFamilies else emptySet()
    val countries = kind == "countries"
    var query by rememberSaveable { mutableStateOf("") }
    val requestQuery = if (countries) "" else query.trim()
    // A changed condition or session must not reuse a completed page or counts from a previous request.
    val conditions = if (wishlist) filters.copy(wishlist = "yes") else filters
    val scope = when (kind) {
        "styles" -> conditions.singleStyle()
        "countries" -> conditions.copy(country = "", emptyGroups = conditions.emptyGroups - kind)
        else -> conditions.copy(breweryId = "", breweryIds = emptySet(), emptyGroups = conditions.emptyGroups - kind)
    }
    var page by remember(api, scope, kind, requestQuery) { mutableStateOf(CatalogFacetPage()) }
    var pageRequest by remember(api, scope, kind, requestQuery) { mutableStateOf<String?>(null) }
    var retry by remember { mutableIntStateOf(0) }
    val cursor = pageRequest
    LaunchedEffect(api, scope, kind, requestQuery, retry, cursor) {
        val previous = if (cursor == null) CatalogFacetPage() else page
        page = previous.copy(loading = true, error = false)
        if (cursor == null && requestQuery.isNotBlank()) delay(250)
        try {
            val result = if (countries) {
                api.json("v1/positions/countries", "POST", JSONObject().put("filters", scope.toJson()))
            } else {
                val path = "v1/$kind?q=${Uri.encode(requestQuery)}&limit=50" +
                    (cursor?.let { "&cursor=${Uri.encode(it)}" } ?: "")
                api.catalogGet(path, cancellableRead = true).first
            }
            val combined = previous.rows + result.getJSONArray("items").objects()
            page = CatalogFacetPage(combined.distinctBy { it.getString("id") }, result.text("nextCursor"), loading = false)
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            page = previous.copy(loading = false, error = true)
        }
    }
    val (rows, next, loading, error) = page
    val visible = if (countries) {
        val totals = rows.associate { it.getString("id") to it.getInt("count") }
        (selected + totals.keys).distinctBy { it.lowercase(Locale.ROOT) }.map { id ->
            JSONObject().put("id", id).put("name", countryTitle(id))
        }.filter { it.getString("name").contains(query.trim(), true) || it.getString("id").contains(query.trim(), true) }
            .sortedBy { it.getString("name") }
    } else rows
    val families = remember(visible, kind) {
        val labels = MenuStyles.families.associate { it.id to it.title }
        visible.groupBy { row ->
            if (kind != "styles") "" else row.text("familyKey") ?:
                MenuStyles.classify(row.text("name"))?.family?.let(labels::get)
                ?: row.getString("name").substringBefore(" - ", "Другие стили")
        }
    }
    var counts by remember(api, scope, kind, requestQuery) { mutableStateOf(emptyMap<String, Int>()) }
    var countError by remember(api, scope, kind, requestQuery) { mutableStateOf(false) }
    var recount by remember { mutableIntStateOf(0) }
    LaunchedEffect(api, scope, kind, requestQuery, rows, recount) {
        countError = false
        if (countries) {
            counts = rows.associate { it.getString("id").lowercase(Locale.ROOT) to it.getInt("count") }
            return@LaunchedEffect
        }
        for (batch in rows.filterNot { it.getString("id") in counts }.chunked(50)) {
            val ids = batch.map { it.getString("id") }
            try {
                val result = api.json("v1/positions/facet-counts", "POST", JSONObject().put("group", kind)
                    .put("ids", org.json.JSONArray(ids)).put("filters", scope.toJson()))
                val totals = result.getJSONArray("items").objects().associate { it.getString("id") to it.getInt("count") }
                counts = counts + ids.associateWith { totals[it] ?: 0 }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                countError = true
            }
        }
    }
    CatalogInput("Поиск по названию", query, true) { query = it.take(120) }
    Row(verticalAlignment = Alignment.CenterVertically) {
        TextButton({ change(emptySet(), false, emptySet()) }) { Text("Все") }
        TextButton({ change(emptySet(), true, emptySet()) }) { Text("Снять всё") }
        Text(filters.summary(kind), style = MaterialTheme.typography.bodySmall)
    }
    LazyColumn(Modifier.fillMaxWidth()) {
        if (countError) item {
            OutlinedButton({ recount++ }) { Text("Повторить загрузку счётчиков") }
        }
        if (selected.size >= 20 || chosen.size >= 20) item {
            Text("Достигнут лимит · 20. Снимите часть отметок для замены.")
        }
        families.forEach { (family, group) ->
            val key = group.first().text("familyKey")
            val whole = key != null && key in chosen
            if (key != null) item(key = "family-$key") {
                val enabled = whole || chosen.size < 20
                ListItem(
                    headlineContent = { Text(group.first().getString("familyTitle"), style = MaterialTheme.typography.titleSmall) },
                    supportingContent = { Text("Всё семейство") },
                    trailingContent = { Checkbox(whole, null, enabled = enabled) },
                    modifier = Modifier.clickable(enabled = enabled) {
                        val next = if (whole) chosen - key else chosen + key
                        change(selected, selected.isEmpty() && next.isEmpty(), next)
                    },
                    colors = ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.secondaryContainer),
                )
            } else if (family.isNotEmpty()) item { Text(family, style = MaterialTheme.typography.titleSmall) }
            items(group, key = { it.getString("id") }) { row ->
                val id = row.getString("id")
                val checked = whole || id in selected
                val enabled = !whole && (checked || (selected.size < 20 && (!countries || (selected + id).joinToString("|").length <= 1000)))
                ListItem(headlineContent = { Text(row.getString("name")) },
                    supportingContent = { (if (countries) counts[id.lowercase(Locale.ROOT)] else counts[id])?.let { Text("Позиций · $it") } },
                    trailingContent = { Checkbox(checked, null, enabled = enabled) },
                    modifier = Modifier.clickable(enabled = enabled) {
                        val nextIds = if (checked) selected - id else selected + id
                        change(nextIds, nextIds.isEmpty() && chosen.isEmpty(), chosen)
                    })
            }
        }
        if (loading) item { LinearProgressIndicator(Modifier.fillMaxWidth()) }
        if (visible.isEmpty() && !loading && !error) item { Text("Совпадений нет") }
        if (error || (!loading && rows.isEmpty() && requestQuery.isBlank())) item {
            TextButton({ retry++ }) { Text("Повторить загрузку") }
        }
        if (next != null && !loading && !error) item { TextButton({ pageRequest = next }) { Text("Загрузить ещё") } }
    }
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
        presets = api.json("v1/me/catalog-filters?families=1").getJSONArray("items").objects()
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

private val isoCountries by lazy { Locale.getISOCountries().toSet() }

internal fun countryTitle(raw: String): String {
    val code = raw.trim().uppercase(Locale.ROOT)
    if (code !in isoCountries) return raw
    return Locale.Builder().setRegion(code).build().getDisplayCountry(Locale.forLanguageTag("ru"))
}
