package ru.krapiva.app.catalog

import android.graphics.BitmapFactory
import android.net.Uri
import android.os.SystemClock
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import ru.krapiva.app.R
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.account.NavigationMark
import ru.krapiva.app.designsystem.*
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.horizontalScroll
import ru.krapiva.app.diary.objects

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CatalogApp(api: AccountApi, userId: String, upload: suspend (Uri) -> String, onProfile: () -> Unit, expired: () -> Unit, providedModel: CatalogViewModel? = null, onHome: (() -> Unit)? = null, onCheckin: ((JSONObject?) -> Unit)? = null, requestedPosition: String? = null, consumePosition: () -> Unit = {}, bottomBar: @Composable () -> Unit = {},onSettings: () -> Unit = onProfile,onOwnCheckin: (String) -> Unit = {}, standalonePosition: Boolean = false, requestedBrewery: String? = null, consumeBrewery: () -> Unit = {}, requestedScanner: Boolean = false, consumeScanner: () -> Unit = {}, onVenue: (String) -> Unit = {}, onPeople: () -> Unit = {}) {
    val styles = ru.krapiva.app.experience.LocalTraining.current?.takeIf { it.enabled }?.preferences?.styles.orEmpty()
    val suggestedFilters = styles.firstOrNull()?.let { CatalogFilters(styleId = it.id, styleLabel = it.name) }
    val model: CatalogViewModel = providedModel ?: viewModel(key = "catalog-$userId-$standalonePosition", factory = object : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST") override fun <T : ViewModel> create(modelClass: Class<T>): T = CatalogViewModel(CatalogRepository(api), upload, expired, standalonePosition, suggestedFilters) as T
    })
    val state by model.state.collectAsStateWithLifecycle()
    val savedLists = rememberSaveableStateHolder()
    LaunchedEffect(model) { model.resumeSearch() }
    var firstComparisonId by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    var firstComparisonName by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    var secondComparisonId by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    fun clearComparison() {
        firstComparisonId = null
        firstComparisonName = null
        secondComparisonId = null
    }
    val first = firstComparisonId
    val second = secondComparisonId
    if (first != null && second != null) PositionComparison(api, first, second) { secondComparisonId = null }
    LaunchedEffect(requestedPosition,state.busy) { if (!state.busy) requestedPosition?.let { model.detail(it, standalone = standalonePosition); consumePosition() } }
    LaunchedEffect(requestedBrewery, state.busy) { if (!state.busy) requestedBrewery?.let { model.detail(it, brewery = true, standalone = standalonePosition); consumeBrewery() } }
    LaunchedEffect(requestedScanner, state.busy) {
        if (requestedScanner && !state.busy) {
            model.open(CatalogPage.SCANNER, replace = standalonePosition)
            consumeScanner()
        }
    }
    val back = { if (!model.back()) onProfile() }
    BackHandler(onBack = back)
    KraPivaBackdrop {
        Column(Modifier.safeDrawingPadding().imePadding()) {
            ClubHeader(
                if (state.page in searchSections) "Поиск" else null, onSettings,
                onBack = back.takeIf { standalonePosition || state.page !in searchSections },
                backEnabled = !state.busy || state.searching,
            )
            if (state.page == CatalogPage.POSITIONS && firstComparisonName != null) {
                ListItem(
                    headlineContent = { Text("Открой карточку второй упаковки") },
                    supportingContent = { Text(firstComparisonName.orEmpty()) },
                    trailingContent = { TextButton(::clearComparison) { Text("Сбросить") } },
                )
            }
            if (state.busy) LinearProgressIndicator(Modifier.fillMaxWidth().testTag("catalog-loading"))
            state.error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(16.dp).semantics { liveRegion = LiveRegionMode.Assertive }) }
            if (standalonePosition && state.page in setOf(CatalogPage.POSITION, CatalogPage.BREWERY) &&
                state.error != null && state.detail == null) {
                TextButton(model::retryStandalone, enabled = !state.busy) { Text("Повторить загрузку позиции") }
            }
            state.notice?.let { Text(it, modifier = Modifier.padding(16.dp).semantics { liveRegion = LiveRegionMode.Polite }) }
            if (state.offline) Text("Нет связи с сервером · сохранённая копия, до 24 часов. Статус мог измениться.", color = KraPivaColors.Muted, modifier = Modifier.padding(horizontal = 16.dp))
            Box(Modifier.weight(1f).fillMaxWidth()) {
                when (state.page) {
                    CatalogPage.POSITIONS, CatalogPage.BREWERIES, CatalogPage.VENUES, CatalogPage.WISHLIST, CatalogPage.STYLES, CatalogPage.PROPOSALS -> {
                        savedLists.SaveableStateProvider(state.page.name) {
                            CatalogList(state, model, api, onCheckin, onVenue, onPeople)
                        }
                    }
                    CatalogPage.POSITION, CatalogPage.BREWERY -> Detail(
                        state, model, api, upload, onCheckin, onOwnCheckin,
                        expired = expired,
                        firstComparisonId = firstComparisonId,
                    ) { card ->
                        val id = card.getString("canonicalId")
                        when (firstComparisonId) {
                            null -> {
                                firstComparisonId = id
                                firstComparisonName = card.getString("name")
                            }
                            id -> clearComparison()
                            else -> secondComparisonId = id
                        }
                    }
                    CatalogPage.PROPOSAL -> ProposalForm(state, model, onCheckin)
                    CatalogPage.SCANNER -> ScannerScreen(state, model, api, upload)
                }
            }
            bottomBar()
        }
    }
}
@Composable internal fun CatalogTitle(value: String) { Text(value, style = MaterialTheme.typography.headlineMedium, modifier = Modifier.semantics { heading() }) }
@Composable internal fun CatalogAction(label: String, enabled: Boolean = true, onClick: () -> Unit) {
    Button(onClick, Modifier.fillMaxWidth().heightIn(min = 52.dp), enabled = enabled) { Text(label) }
}
@Composable internal fun CatalogInput(label: String, value: String, enabled: Boolean = true, onChange: (String) -> Unit) {
    OutlinedTextField(value, onChange, label = { Text(label) }, enabled = enabled, modifier = Modifier.fillMaxWidth())
}
@Composable
private fun CatalogList(state: CatalogState, model: CatalogViewModel, api: AccountApi, onCheckin: ((JSONObject?) -> Unit)?, onVenue: (String) -> Unit, onPeople: () -> Unit) {
    val keyboard = androidx.compose.ui.platform.LocalSoftwareKeyboardController.current
    val focus = androidx.compose.ui.platform.LocalFocusManager.current
    fun search() {
        if (state.page == CatalogPage.POSITIONS) markSearch("submit")
        model.submitSearch()
        keyboard?.hide()
        focus.clearFocus()
    }
    var showHistory by rememberSaveable { mutableStateOf(false) }
    val grouped = state.page == CatalogPage.POSITIONS && state.filters.q.isNotBlank()
    var allBreweries by rememberSaveable(state.filters.q) { mutableStateOf(false) }
    var allVenues by rememberSaveable(state.filters.q) { mutableStateOf(false) }
    var allBeer by rememberSaveable(state.filters.q) { mutableStateOf(false) }
    val scroll = androidx.compose.foundation.lazy.rememberLazyListState()
    var lastQuery by rememberSaveable { mutableStateOf(state.filters.q) }
    LaunchedEffect(state.filters.q) {
        if (lastQuery != state.filters.q) {
            lastQuery = state.filters.q
            scroll.scrollToItem(0)
        }
    }
    LazyColumn(Modifier.fillMaxSize().testTag("catalog-results"), state = scroll, contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                if(state.page !in searchSections) CatalogTitle(when (state.page) { CatalogPage.BREWERIES -> "Пивоварни"; CatalogPage.STYLES -> "Выбрать стиль"; CatalogPage.PROPOSALS -> "Мои предложения"; else -> "Каталог пива" })
                if (state.page == CatalogPage.POSITIONS || state.page == CatalogPage.WISHLIST) {
                    if (state.page == CatalogPage.POSITIONS) ru.krapiva.app.experience.TrainingHint("catalog", "Ищи по названию или открой фильтры по стилю и пивоварне.")
                    val interests = ru.krapiva.app.experience.LocalTraining.current?.takeIf { it.enabled }?.preferences?.styles.orEmpty()
                    if (state.page == CatalogPage.POSITIONS && interests.isNotEmpty()) Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        for (style in interests) {
                            val selected = state.filters.styleId == style.id
                            FilterChip(selected, {
                                model.filters(state.filters.copy(styleId = if (selected) "" else style.id,
                                    styleLabel = if (selected) "" else style.name, styleIds = emptySet(), emptyGroups = state.filters.emptyGroups - "styles"))
                                search()
                            }, { Text(style.name) }, enabled = !state.busy)
                        }
                    }
                    OutlinedTextField(
                        state.filters.q,
                        model::searchQuery,
                        label = { Text("Пиво, пивоварни и места") },
                        placeholder = { Text("Например, Заговор") },
                        enabled = !state.busy || state.searching,
                        singleLine = true,
                        keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(imeAction = androidx.compose.ui.text.input.ImeAction.Search),
                        keyboardActions = androidx.compose.foundation.text.KeyboardActions(onSearch = { search() }),
                        modifier = Modifier.fillMaxWidth(),
                        shape = ClubTokens.CardShape,
                        leadingIcon = { ClubGlyph(ClubIcon.SEARCH) },
                        trailingIcon = {
                            IconButton({ model.open(CatalogPage.SCANNER) }, enabled = !state.busy || state.searching) {
                                ClubGlyph(ClubIcon.SCAN, description = "Сканировать штрихкод")
                            }
                        },
                    )
                    CatalogFilterPanel(state, model, api, ::search)
                    if (state.page == CatalogPage.POSITIONS) {
                        CatalogPresets(api, state.filters, state.busy, state.offline, apply = {
                            model.filters(it)
                            search()
                        }) {
                        var menu by remember { mutableStateOf(false) }
                        Box {
                            OutlinedButton({ menu = true }) { Text("Ещё") }
                            DropdownMenu(menu, { menu = false }) {
                                DropdownMenuItem({ Text("Мои предложения") }, { menu = false; model.open(CatalogPage.PROPOSALS) })
                                DropdownMenuItem({ Text("Найти людей") }, { menu = false; onPeople() })
                            }
                        }
                        }
                    }
                    if (state.page == CatalogPage.POSITIONS && (state.queries.isNotEmpty() || state.recent.isNotEmpty())) {
                        OutlinedButton(
                            { showHistory = !showHistory },
                            Modifier.fillMaxWidth().heightIn(min = 48.dp),
                        ) { Text(if (showHistory) "Скрыть историю" else "История и недавние") }
                        if (showHistory) {
                            val recentLabels by produceState<Map<String, String>>(emptyMap(), state.recent) {
                                try { value = ru.krapiva.app.offline.availablePositionLabels(api) }
                                catch (error: Exception) {
                                    if (error is kotlinx.coroutines.CancellationException) throw error
                                }
                            }
                            state.queries.forEach { query ->
                                TextButton(
                                    { model.filters(state.filters.copy(q = query)); search() },
                                    Modifier.fillMaxWidth().heightIn(min = 48.dp),
                                    enabled = !state.busy,
                                ) { Text(query) }
                            }
                            state.recent.take(5).forEachIndexed { index, id ->
                                TextButton(
                                    { model.detail(id) },
                                    Modifier.fillMaxWidth().heightIn(min = 48.dp),
                                    enabled = !state.busy,
                                ) { Text(recentLabels[id] ?: "Недавняя позиция ${index + 1}") }
                            }
                            TextButton(model::clearHistory, enabled = !state.busy) {
                                Text("Очистить историю поиска и просмотров")
                            }
                        }
                    }
                } else if (state.page != CatalogPage.PROPOSALS) {
                    OutlinedTextField(
                        state.pickerQuery, model::pickerQuery, label = { Text("Поиск по названию") },
                        singleLine = true, enabled = !state.busy || state.searching,
                        keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(imeAction = androidx.compose.ui.text.input.ImeAction.Search),
                        keyboardActions = androidx.compose.foundation.text.KeyboardActions(onSearch = { search() }),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    CatalogAction("Найти", !state.busy || state.searching) { search() }
                }
                if (state.page == CatalogPage.PROPOSALS) TextButton({ model.refresh() }, enabled = !state.busy) { Text("Обновить") }
                if (grouped) Text("Пиво", style = MaterialTheme.typography.titleLarge)
                if (state.items.isEmpty() && !state.busy) {
                    val emptyMessage = when {
                        state.error != null -> "Список не загружен. Повторите запрос."
                        state.page == CatalogPage.WISHLIST && !state.appliedFilters.hasConstraints() ->
                            "Список желаний пока пуст"
                        else -> "Ничего не найдено"
                    }
                    Text(emptyMessage, style = MaterialTheme.typography.titleLarge)
                    if (state.page == CatalogPage.POSITIONS && state.error == null) {
                        OutlinedButton({ model.proposal() }, Modifier.heightIn(min = 48.dp)) { Text("Добавить позицию") }
                    }
                }
            }
        }
        items(if (grouped && !allBeer) state.items.take(3) else state.items, key = { it.getString("id") }) { item ->
            when (state.page) {
                CatalogPage.POSITIONS, CatalogPage.WISHLIST -> {
                    // A returning row with an older snapshot reads its current controls again.
                    val recentSummary = remember(item) { SystemClock.elapsedRealtime() - state.cardSummaryLoadedAt <= 5_000 }
                    val summary = item.optJSONObject("cardSummary").takeIf {
                        (recentSummary || state.offline) && state.cardSummaryRevision == api.diaryRevision
                    }
                    val modifier = if (ru.krapiva.app.BuildConfig.DEBUG && state.page == CatalogPage.POSITIONS &&
                        item === state.items.firstOrNull() && !state.busy &&
                        android.util.Log.isLoggable(SEARCH_LOG_TAG, android.util.Log.DEBUG)) {
                        val onPlaced = remember(item) {
                            var logged = false
                            val callback: (LayoutCoordinates) -> Unit = { coordinates ->
                                if (!logged && !coordinates.boundsInWindow().isEmpty) {
                                    logged = true
                                    markSearch("first_result_placed")
                                }
                            }
                            callback
                        }
                        Modifier.onGloballyPositioned(onPlaced)
                    } else Modifier
                    BeerPositionCard(item, model.repository, state.offline, !state.busy, modifier = modifier,
                        rating = { CatalogRating(api, item.getString("id"), state.offline, summary) },
                        trailing = {
                            WishlistMark(api, item.getString("id"), state.offline, summary?.getBoolean("wished")) {
                                if (state.page == CatalogPage.WISHLIST || state.filters.wishlist.isNotBlank()) model.refresh()
                            }
                        }, onClick = { model.detail(item.getString("id")) })
                }
                CatalogPage.VENUES -> ListItem(
                    headlineContent = { Text(item.getString("name")) },
                    supportingContent = { Text(listOfNotNull(item.text("city"), item.text("address")).joinToString(" · ")) },
                    trailingContent = { ClubGlyph(ClubIcon.CHEVRON) },
                    modifier = Modifier.clickable { onVenue(item.getString("id")) },
                )
                CatalogPage.PROPOSALS -> Card(Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = KraPivaColors.Surface)) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(item.getJSONObject("proposedData").getString("name"), style = MaterialTheme.typography.titleLarge)
                        Text(when (item.getString("status")) { "pending" -> "Ожидает проверки"; "accepted" -> "Принято"; else -> "Отклонено" })
                        item.text("decisionReason")?.let { Text(it) }
                        val data = item.getJSONObject("proposedData")
                        val position = item.text("positionId") ?: item.text("temporaryPositionId")?.takeIf { item.getString("status") == "pending" }
                        if (position != null && onCheckin != null) TextButton({
                            onCheckin(JSONObject().put("id", position).put("name", data.getString("name"))
                                .put("breweryName", data.getString("breweryName")).put("status", item.getString("status"))
                                .put("servingFormat", servingLabels[data.text("servingFormat")]))
                        }, enabled = !state.busy) { Text("Сделать чекин") }
                        if (item.getString("status") == "pending") TextButton({ model.proposal(item) }, enabled = !state.busy && !state.offline) { Text("Исправить предложение") }
                        item.text("positionId")?.let { id -> TextButton({ model.detail(id) }, enabled = !state.busy) { Text("Открыть позицию") } }
                    }
                }
                else -> Card(Modifier.fillMaxWidth().clickable(enabled = !state.busy) { if (state.page == CatalogPage.STYLES) model.selectStyle(item) else model.detail(item.getString("id"), true) }, colors = CardDefaults.cardColors(containerColor = KraPivaColors.Surface)) {
                    Column(Modifier.fillMaxWidth().padding(16.dp).heightIn(min = 48.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(item.getString("name"), style = MaterialTheme.typography.titleLarge)
                        listOfNotNull(item.text("country"), item.text("city")).takeIf { it.isNotEmpty() }?.let { Text(it.joinToString(" · "), color = KraPivaColors.Muted) }
                    }
                }
            }
        }
        if (grouped && !allBeer && state.items.size > 3) item {
            OutlinedButton({ allBeer = true }) { Text("Показать все · пиво") }
        } else if (state.next != null && state.appliedFilters == state.filters && state.appliedPickerQuery == state.pickerQuery) {
            item { CatalogAction("Загрузить ещё", !state.busy) { model.refresh(true) } }
        }
        if (grouped) {
            for ((page, title) in listOf(CatalogPage.BREWERIES to "Пивоварни", CatalogPage.VENUES to "Заведения")) {
                val group = state.groups[page] ?: CatalogGroup(loading = true)
                item(key = "section-$page") {
                    Text(title + (group.total?.let { " · $it" } ?: ""), style = MaterialTheme.typography.titleLarge)
                    if (group.offline) Text("Сохранённая копия")
                }
                val expanded = if (page == CatalogPage.BREWERIES) allBreweries else allVenues
                items(if (expanded) group.rows else group.rows.take(3), key = { "$page-${it.getString("id")}" }) { entry ->
                    ListItem(
                        headlineContent = { Text(entry.getString("name")) },
                        supportingContent = { Text(listOfNotNull(entry.text("country"), entry.text("city"), entry.text("address")).joinToString(" · ")) },
                        trailingContent = { ClubGlyph(ClubIcon.CHEVRON) },
                        modifier = Modifier.clickable {
                            val id = entry.getString("id")
                            if (page == CatalogPage.BREWERIES) model.openBrewery(id) else onVenue(id)
                        },
                    )
                }
                item(key = "more-$page") {
                    when {
                        group.loading -> LinearProgressIndicator(Modifier.fillMaxWidth())
                        group.failed -> OutlinedButton({ model.loadGroup(page) }) { Text("Не удалось загрузить · повторить") }
                        group.rows.isEmpty() -> Text("Ничего не найдено")
                        !expanded && group.rows.size > 3 -> OutlinedButton({
                            if (page == CatalogPage.BREWERIES) allBreweries = true else allVenues = true
                        }) { Text("Показать все · ${title.lowercase()}") }
                        group.next != null -> OutlinedButton({ model.loadGroup(page) }) { Text("Загрузить ещё") }
                    }
                }
            }
        }
    }
}
@Composable internal fun CatalogImage(data: JSONObject, repository: CatalogRepository, offline: Boolean, large: Boolean = false) {
    val id = data.text("imageAssetId")
    var bitmap by remember(id, offline) { mutableStateOf<android.graphics.Bitmap?>(null) }
    var failed by remember(id, offline) { mutableStateOf(false) }
    LaunchedEffect(id, offline, data) {
        if (id != null && (large || bitmap == null)) try {
            val bytes = repository.photo(id, offline)
            bitmap = bytes?.let { withContext(Dispatchers.IO) { BitmapFactory.decodeByteArray(it, 0, it.size) } }
            failed = bitmap == null
        } catch (error: Exception) { if (error is kotlinx.coroutines.CancellationException) throw error; failed = true }
    }
    val modifier = if (large) Modifier.fillMaxWidth().height(if (id == null) 96.dp else 180.dp) else Modifier.size(76.dp)
    if (bitmap != null) Image(bitmap!!.asImageBitmap(), "Фото ${data.optString("name")}", modifier.clip(ClubTokens.ControlShape), contentScale = ContentScale.Crop)
    else {
        Image(painterResource(R.drawable.ic_brand_mark), if (id == null) "Фотография отсутствует" else "Фотография недоступна", modifier.padding(8.dp))
        if (failed && large) Text("Не удалось загрузить фото. Обновите карточку.", color = KraPivaColors.Muted)
    }
}
@Composable internal fun BeerPositionCard(data: JSONObject, repository: CatalogRepository, offline: Boolean, enabled: Boolean,rating: @Composable (() -> Unit)? = null,trailing: @Composable (() -> Unit)? = null, modifier: Modifier = Modifier, onClick: () -> Unit) {
    ClubCard(modifier.fillMaxWidth().clickable(enabled = enabled, onClick = onClick)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                CatalogImage(data, repository, offline)
                trailing?.invoke()
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(data.getString("name"), style = MaterialTheme.typography.titleMedium, maxLines = 3,
                    overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                Text(data.getString("breweryName"), color = KraPivaColors.Muted)
                Text(listOfNotNull(data.text("styleName"), data.text("abv")?.let { "$it%" },
                    data.text("packaging")?.let { servingLabels[it] ?: it },
                    data.text("volumeMl")?.let { "$it мл" }).joinToString(" · "), color = KraPivaColors.Muted)
                rating?.invoke()
            }
        }
    }
}
@Composable private fun Detail(state: CatalogState, model: CatalogViewModel, api: AccountApi, upload: suspend (Uri) -> String, onCheckin: ((JSONObject?) -> Unit)?, onOwnCheckin: (String) -> Unit,
    expired: () -> Unit, firstComparisonId: String?, onCompare: (JSONObject) -> Unit,
) {
    val data = state.detail ?: return
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        CatalogImage(data, model.repository, state.offline, true)
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.weight(1f)) { CatalogTitle(data.getString("name")) }
            val target = if (state.page == CatalogPage.POSITION) ru.krapiva.app.moderation.CorrectionTarget.POSITION
                else ru.krapiva.app.moderation.CorrectionTarget.BREWERY
            ru.krapiva.app.moderation.CorrectionMenu(api, target, data.getString("id"), upload, state.code.takeIf { it.isNotBlank() })
        }
        if (state.page == CatalogPage.POSITION && onCheckin != null) {
            CatalogAction("Сделать чекин", !state.busy) { onCheckin(data) }
        }
        Text("Проверено по источнику", color = KraPivaColors.HopLight)
        if (state.page == CatalogPage.POSITION) {
            TextButton({ model.detail(data.getString("breweryId"), true) }, enabled = !state.busy) { Text(data.getString("breweryName")) }
            for ((field,label) in listOf("brand" to "Бренд", "styleName" to "Стиль", "abv" to "ABV, %", "ibu" to "IBU", "packaging" to "Упаковка", "volumeMl" to "Объём, мл", "edition" to "Выпуск", "variant" to "Вариант")) {
                data.text(field)?.let {
                    val value = if (field == "packaging") servingLabels[it] ?: it else it
                    Text("$label: $value")
                }
            }
            ru.krapiva.app.diary.PositionDiaryActions(api, data.getString("canonicalId"))
            ru.krapiva.app.moderation.ReportAction(api,"position",data.getString("id"))
            val comparisonLabel = when (firstComparisonId) {
                null -> "Сравнить с другой упаковкой"
                data.getString("canonicalId") -> "Убрать из сравнения"
                else -> "Сравнить выбранные упаковки"
            }
            OutlinedButton({ onCompare(data) }, Modifier.fillMaxWidth().heightIn(min = 48.dp), enabled = !state.busy) {
                Text(comparisonLabel)
            }
            if (firstComparisonId == data.getString("canonicalId")) {
                Text("Открой карточку второй упаковки в каталоге.", color = KraPivaColors.Muted)
            }
            if (data.getString("requestedId") != data.getString("canonicalId")) Text("Дубликат объединён. Показана актуальная позиция.", color = KraPivaColors.Muted)
        } else {
            listOfNotNull(data.text("country"),data.text("city")).takeIf { it.isNotEmpty() }?.let { Text(it.joinToString(" · ")) }
            if (data.text("duplicateOf") == null) ru.krapiva.app.organizations.FollowOrganization(
                api, ru.krapiva.app.organizations.OrganizationKind.BREWERY, data.getString("id"))
            CatalogAction("Позиции пивоварни", !state.busy, model::selectBrewery)
            ru.krapiva.app.places.VenueEvents(api, data.getString("id"), expired, brewery = true)
            ru.krapiva.app.account.ProfileLinks(data, organization = true)
        }
        data.text("address")?.let { Text(it) }
        data.text("website")?.let { Text(it) }
        data.text("communityNote")?.let { Text(it) }
        if (data.text("duplicateOf") != null) Text("Возможный дубликат отмечен модератором")
        data.text("description")?.let { Text(it) }
        Text("Источник: ${data.getString("source")}", color = KraPivaColors.Muted)
        data.text("imageSource")?.let { Text("Источник фото: $it", color = KraPivaColors.Muted) }
        if(state.page == CatalogPage.POSITION) key(data) {
            ru.krapiva.app.offline.AddToCollection(api,data.getString("canonicalId"))
            PositionPersonalHistory(api,data.getString("canonicalId"),onOwnCheckin)
        }
        TextButton({ model.refresh() }, enabled = !state.busy) { Text("Обновить карточку") }
    }
}
