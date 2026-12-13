package ru.krapiva.app.menu

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.clickable
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.window.DialogProperties
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.Saver
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import org.json.JSONObject

internal val menuFilterSaver = Saver<MenuFilter, String>(
    save = { it.encode().toString() },
    restore = { runCatching { MenuFilter.decode(JSONObject(it)) }.getOrNull() },
)

internal data class FilterChipAction(val label: String, val cleared: MenuFilter)

internal fun MenuFilter.chips(): List<FilterChipAction> = buildList {
    fun addCondition(active: Boolean, label: String, cleared: MenuFilter) {
        if (active) add(FilterChipAction(label, cleared))
    }
    for (group in emptyGroups) {
        addCondition(true, "${menuGroups[group] ?: group} · ничего", copy(emptyGroups = emptyGroups - group))
    }
    addCondition(sections.isNotEmpty(), "Разделы (${sections.size})", copy(sections = emptySet()))
    addCondition(query.isNotBlank(), "Поиск: $query", copy(query = ""))
    addCondition(families.isNotEmpty() || styles.isNotEmpty(), "Стили (${families.size + styles.size})", copy(families = emptySet(), styles = emptySet()))
    addCondition(breweries.isNotEmpty(), "Пивоварни (${breweries.size})", copy(breweries = emptySet()))
    addCondition(countries.isNotEmpty(), "Страны (${countries.size})", copy(countries = emptySet()))
    addCondition(formats.isNotEmpty(), "Подача или упаковка (${formats.size})", copy(formats = emptySet()))
    addCondition(tried != Tried.ALL, tried.title, copy(tried = Tried.ALL))
    addCondition(abv.active, "ABV", copy(abv = MenuRange()))
    addCondition(volumeMl.active, "Объём", copy(volumeMl = MenuRange()))
    addCondition(ibu.active, "IBU", copy(ibu = MenuRange()))
    addCondition(ratingMin.isNotBlank(), "Рейтинг от $ratingMin", copy(ratingMin = ""))
    addCondition(price.active, "Цена ${currency.orEmpty()}", copy(price = MenuRange(), currency = null))
    addCondition(available, "В наличии", copy(available = false))
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ActiveMenuFilters(filter: MenuFilter, update: (MenuFilter) -> Unit) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        for (chip in filter.chips()) {
            InputChip(true, { update(chip.cleared) }, { Text("${chip.label} ×") })
        }
    }
}

internal val menuGroups = linkedMapOf("sections" to "Разделы меню", "breweries" to "Пивоварни", "styles" to "Стили",
    "formats" to "Подача и упаковка", "sort" to "Сортировка", "countries" to "Страны", "ranges" to "Другие условия")

internal fun MenuFilter.selection(group: String): Set<String> = when (group) {
    "styles" -> styles + families.map { "family:$it" }
    "sections" -> sections
    "breweries" -> breweries
    "formats" -> formats
    "countries" -> countries
    else -> emptySet()
}

internal fun MenuFilter.select(group: String, ids: Set<String>, none: Boolean = false): MenuFilter {
    val result = when (group) {
        "styles" -> copy(styles = ids.filterNot { it.startsWith("family:") }.toSet(),
            families = ids.filter { it.startsWith("family:") }.map { it.removePrefix("family:") }.toSet())
        "sections" -> copy(sections = ids)
        "breweries" -> copy(breweries = ids)
        "formats" -> copy(formats = ids)
        "countries" -> copy(countries = ids)
        else -> this
    }
    return result.copy(emptyGroups = if (none) emptyGroups + group else emptyGroups - group)
}

private fun MenuPosition.choices(group: String, labels: Map<String, String>): List<MenuChoice> = when (group) {
    "sections" -> listOf(MenuChoice(sectionId, labels[sectionId] ?: "Без раздела"))
    "breweries" -> listOf(MenuChoice(breweryId, brewery))
    "countries" -> listOfNotNull(country?.let { MenuChoice(normalized(it), ru.krapiva.app.catalog.countryTitle(it)) })
    "formats" -> buildList {
        packaging?.let { formatKey(it) }?.let { add(MenuChoice("pack:$it", "Упаковка · ${formatTitle(it)}")) }
        servings.mapNotNull { it.servingFormat?.let(::formatKey) }.distinct().forEach {
            add(MenuChoice("serve:$it", "Подача · ${formatTitle(it)}"))
        }
    }
    "styles" -> {
        val family = MenuStyles.classify(style)?.family
        listOfNotNull(MenuStyles.families.find { it.id == family }?.let { MenuChoice("family:$family", "Все · ${it.title}") },
            MenuStyles.key(this)?.let { MenuChoice(it, style ?: it) })
    }
    else -> emptyList()
}

@Composable
private fun MenuChoices(rows: List<MenuPosition>, labels: Map<String, String>, group: String, filter: MenuFilter, change: (MenuFilter) -> Unit) {
    val selected = filter.selection(group)
    val context = filter.select(group, emptySet())
    val choices = remember(rows, labels, group) {
        rows.flatMap { it.choices(group, labels) }.distinctBy { it.id }.sortedBy { normalized(it.title) }
    }
    val counts = remember(rows, group, context) {
        filterMenu(rows, context.copy(sort = MenuSort.MENU)).flatMap { row ->
            row.choices(group, labels).map { it.id to row.positionId }
        }.distinct().groupingBy { it.first }.eachCount()
    }
    var query by rememberSaveable(group) { mutableStateOf("") }
    OutlinedTextField(query, { query = it.take(120) }, label = { Text("Поиск по названию") }, singleLine = true, modifier = Modifier.fillMaxWidth())
    Row(verticalAlignment = Alignment.CenterVertically) {
        TextButton({ change(context) }) { Text("Все") }
        TextButton({ change(context.select(group, emptySet(), true)) }) { Text("Снять всё") }
        Text(if (group in filter.emptyGroups) "Ничего" else if (selected.isEmpty()) "Все" else "Выбрано · ${selected.size}")
    }
    val missing = selected - choices.map { it.id }.toSet()
    val shown = (choices + missing.map { MenuChoice(it, "Нет в этом меню · $it") }).filter { choice ->
        normalized(query) in normalized(choice.title) || (group == "styles" && MenuStyles.styles.any { it.id == choice.id && it.matchesSearch(query) })
    }
    LazyColumn {
        if (shown.isEmpty()) item { Text("Нет совпадений") }
        items(shown, key = MenuChoice::id) { choice ->
            val checked = choice.id in selected
            ListItem(headlineContent = { Text(choice.title) }, supportingContent = { Text("Позиций · ${counts[choice.id] ?: 0}") },
                trailingContent = { Checkbox(checked, null) }, modifier = Modifier.clickable {
                    val next = if (checked) selected - choice.id else selected + choice.id
                    change(filter.select(group, next, next.isEmpty()))
                })
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun MenuFilterDialog(
    rows: List<MenuPosition>, sections: Map<String, String>, initial: MenuFilter, quick: String?,
    relevanceAvailable: Boolean, dismiss: () -> Unit, apply: (MenuFilter) -> Unit,
) {
    var draft by rememberSaveable(stateSaver = menuFilterSaver) { mutableStateOf(initial) }
    var group by rememberSaveable { mutableStateOf(quick) }
    var filter by rememberSaveable(stateSaver = menuFilterSaver) { mutableStateOf(initial) }
    val key = group
    fun back() { if (key == null) dismiss() else group = null }
    Dialog(onDismissRequest = ::back, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(Modifier.fillMaxSize()) {
            Column(Modifier.safeDrawingPadding().imePadding().padding(12.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    TextButton(::back) { Text(if (key == null) "Закрыть" else "Назад") }
                    if (key == null) Text("Фильтры", Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
                    else Spacer(Modifier.weight(1f))
                    if (key == null) TextButton({ draft = MenuFilter() }) { Text("Очистить") }
                    else TextButton({ draft = filter; group = null }, enabled = filter.valid()) { Text("Сохранить") }
                }
                menuGroups[key]?.let { title ->
                    Text(title, Modifier.fillMaxWidth().padding(bottom = 8.dp), style = MaterialTheme.typography.titleLarge)
                }
                if (key == null) {
                    Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
                        OutlinedTextField(draft.query, { draft = draft.copy(query = it.take(120)) }, label = { Text("Название пива") },
                            singleLine = true, modifier = Modifier.fillMaxWidth())
                        for ((id, title) in menuGroups) {
                            val summary = when (id) {
                                "sort" -> draft.sort.title
                                "ranges" -> draft.chips().filter { it.label.startsWith("Цена") || it.label in listOf("Объём", "ABV", "IBU", "В наличии") || it.label.startsWith("Рейтинг") }
                                    .joinToString { it.label }.ifBlank { "Без ограничений" }
                                in draft.emptyGroups -> "Ничего"
                                else -> draft.selection(id).size.takeIf { it > 0 }?.let { "Выбрано · $it" } ?: "Все"
                            }
                            ListItem(headlineContent = { Text(title) }, supportingContent = { Text(summary) },
                                modifier = Modifier.clickable { filter = draft; group = id })
                            HorizontalDivider()
                        }
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            for (value in Tried.entries) FilterChip(draft.tried == value, { draft = draft.copy(tried = value) }, { Text(value.title) })
                        }
                    }
                    val total = remember(rows, draft) { filterMenu(rows, draft.copy(sort = MenuSort.MENU)).distinctBy { it.positionId }.size }
                    Button({ apply(draft) }, Modifier.fillMaxWidth().heightIn(min = 52.dp), enabled = draft.valid()) {
                        Text("Показать результаты · $total")
                    }
                } else if (key == "sort") {
                    LazyColumn {
                        items(MenuSort.entries.filter { it != MenuSort.RELEVANCE || relevanceAvailable || it == filter.sort }) { sort ->
                            ListItem(headlineContent = { Text(sort.title) }, leadingContent = { RadioButton(filter.sort == sort, null) },
                                modifier = Modifier.clickable { filter = filter.copy(sort = sort) })
                        }
                    }
                } else if (key == "ranges") {
                    val currencyChoices = (rows.flatMap { it.servings }.mapNotNull { it.currency } + listOfNotNull(initial.currency)).distinct().sorted()
                    Column(Modifier.weight(1f).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Крепость, горечь, объём и рейтинг")
                        RangeFields("ABV, %", filter.abv) { filter = filter.copy(abv = it) }
                        RangeFields("IBU", filter.ibu) { filter = filter.copy(ibu = it) }
                        RangeFields("Объём, мл", filter.volumeMl) { filter = filter.copy(volumeMl = it) }
                        NumberField("Средний рейтинг от", filter.ratingMin) { filter = filter.copy(ratingMin = it) }
                        Text("Цена")
                        if (currencyChoices.isEmpty()) Text("В меню нет цен.")
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            for (currency in currencyChoices) {
                                FilterChip(currency == filter.currency, { filter = filter.copy(currency = currency) }, { Text(currency) })
                            }
                        }
                        RangeFields("Цена", filter.price) {
                            filter = filter.copy(price = it, currency = filter.currency ?: currencyChoices.singleOrNull())
                        }
                        if (filter.price.active && filter.currency == null) Text("Выберите валюту диапазона.")
                        FilterChip(filter.available, { filter = filter.copy(available = !filter.available) }, { Text("Только в наличии") })

                        if (!filter.valid()) Text("Проверьте границы диапазонов и валюту.", color = MaterialTheme.colorScheme.error)
                    }
                } else MenuChoices(rows, sections, key, filter) { filter = it }
            }
        }
    }
}

@Composable
private fun RangeFields(label: String, range: MenuRange, update: (MenuRange) -> Unit) {
    NumberField("$label от", range.min) { update(range.copy(min = it)) }
    NumberField("$label до", range.max) { update(range.copy(max = it)) }
}

@Composable
private fun NumberField(label: String, value: String, update: (String) -> Unit) {
    OutlinedTextField(value, { update(it.take(15)) }, label = { Text(label) }, singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
}
