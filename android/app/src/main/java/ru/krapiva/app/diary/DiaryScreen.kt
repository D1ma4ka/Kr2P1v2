package ru.krapiva.app.diary

import android.graphics.BitmapFactory
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.account.NavigationMark
import ru.krapiva.app.account.RatingHistogram
import ru.krapiva.app.account.StyleDonut
import ru.krapiva.app.account.styleShares
import ru.krapiva.app.account.ratingSummary
import java.time.YearMonth
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import ru.krapiva.app.catalog.CatalogRepository
import ru.krapiva.app.catalog.BeerPositionCard
import ru.krapiva.app.catalog.WishlistMark
import androidx.compose.ui.platform.testTag
import ru.krapiva.app.catalog.text
import ru.krapiva.app.designsystem.*

@Composable
fun DiaryApp(api: AccountApi,userId: String,request: Int,entry: String,position: JSONObject?,upload: suspend (Uri) -> String,onProfile: () -> Unit,onCatalog: () -> Unit,onPosition: (String) -> Unit,expired: () -> Unit,providedModel: DiaryViewModel? = null,onSocial: (String?) -> Unit = {}, onHome: () -> Unit = onProfile, bottomBar: @Composable ((() -> Unit) -> Unit) -> Unit = {},venue: JSONObject?=null,onVenue: (String)->Unit={},onBadges: ()->Unit={},onPlaces: ()->Unit={}, returnFromMenu: (() -> Unit)? = null, onSocialProfile: (String) -> Unit = {}, initialFilters: DiaryFilters = DiaryFilters(), returnToProfile: Boolean = false, onExitEntry: (() -> Unit)? = null, diaryTab: Boolean = false) {
    val model = providedModel ?: viewModel<DiaryViewModel>(key = if (diaryTab) "diary-tab-$userId" else "diary-$userId",factory = object: ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST") override fun <T: ViewModel> create(modelClass: Class<T>): T = DiaryViewModel(api,upload,expired) as T
    })
    val state by model.state.collectAsStateWithLifecycle()
    val savedLists = rememberSaveableStateHolder()
    LaunchedEffect(request) { model.entry(request,entry,position,venue,initialFilters) }
    val haptics = LocalHapticFeedback.current
    var acknowledgedSave by rememberSaveable(userId) { mutableStateOf<String?>(null) }
    val saved = state.data?.takeIf { state.saveConfirmed }?.let { "${it.getString("id")}:${it.getInt("version")}" }
    LaunchedEffect(saved) {
        if (saved != null && saved != acknowledgedSave) {
            acknowledgedSave = saved
            haptics.performHapticFeedback(HapticFeedbackType.Confirm)
        }
    }
    if(state.success && state.data != null) {
        BackHandler { model.dismissSuccess(); returnFromMenu?.invoke() }
        CheckinSuccess(state.data!!,api,model::dismissSuccess,{ model.new() },{ model.dismissSuccess();onSocial(null) })
        return
    }
    state.publishCandidates?.let { candidates ->
        AlertDialog(
            onDismissRequest = model::cancelPublishCheck,
            title = { Text(if(candidates.isEmpty()) "Проверь карточку пива" else "Похоже, это пиво уже есть в KraPiva!") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if(candidates.isEmpty()) Text("Совпадений не найдено. Проверьте исходные данные перед публикацией.")
                    else {
                        Text("Выберите одну подходящую позицию или укажите, что это другое пиво.")
                        candidates.take(5).forEach { candidate ->
                            OutlinedButton({ model.confirmPublish(candidate.getString("id")) },modifier=Modifier.fillMaxWidth()) {
                                Column(horizontalAlignment=Alignment.Start) {
                                    Text(candidate.getString("name"));Text(candidate.getString("breweryName"),color=KraPivaColors.Muted)
                                    Text(listOfNotNull(candidate.text("styleName"),candidate.text("abv")?.let{"$it%"},candidate.text("packaging"),candidate.text("volumeMl")?.let{"$it мл"}).joinToString(" · "),color=KraPivaColors.Muted)
                                }
                            }
                        }
                    }
                }
            },
            confirmButton = { TextButton({ model.confirmPublish() }) { Text(if(candidates.isEmpty()) "Подтвердить проверку" else "Это другое пиво") } },
            dismissButton = { TextButton(model::cancelPublishCheck) { Text("Исправить черновик") } }
        )
    }
    var leave by remember { mutableStateOf(false) }
    var pendingNavigation by remember { mutableStateOf<(() -> Unit)?>(null) }
    val back = {
        if (state.page == DiaryPage.EDITOR) {
            pendingNavigation = returnFromMenu ?: onExitEntry?.takeIf { entry == "new" }
            leave = true
        } else if (returnFromMenu != null) returnFromMenu()
        else if (state.page == DiaryPage.DETAIL && model.backFromDetail()) Unit
        else if (returnToProfile && state.page.name == entry) onProfile()
        else if (onExitEntry != null && (state.page.name == entry ||
                state.page == DiaryPage.DETAIL && entry.startsWith("detail:") || state.page == DiaryPage.PICK && entry == "new")) onExitEntry()
        else if (state.page == DiaryPage.HOME) onProfile()
        else model.open(DiaryPage.HOME)
    }
    BackHandler { back() }
    KraPivaBackdrop {
        Column(Modifier.safeDrawingPadding().imePadding()) {
            if(state.page != DiaryPage.EDITOR) {
                val personal = state.page in setOf(DiaryPage.DIARY, DiaryPage.UNIQUE, DiaryPage.HOME)
                if (personal) {
                    Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        for ((page, label) in listOf(DiaryPage.UNIQUE to "Моё пиво", DiaryPage.HOME to "Списки", DiaryPage.DIARY to "Чекины")) {
                            FilterChip(state.page == page, {
                                if (state.page != page) model.open(page, if (page == DiaryPage.HOME) DiaryFilters() else state.filters)
                            }, label = { Text(label) }, enabled = !state.busy)
                        }
                    }
                } else ClubHeader("Моё пиво", onCheckin = { model.new() })
                if (state.page == DiaryPage.HOME) {
                    OutlinedButton(onBadges) { Text("Достижения") }
                    OutlinedButton(onPlaces) { Text("Места и карта") }
                }
                if (personal) Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                    TextButton(back, enabled = !state.busy) { Text("Назад") }
                    TextButton({ model.new() }, enabled = !state.busy) { Text("Чекин") }
                } else TextButton(back, enabled = !state.busy) { Text("Назад") }
            }
            if(state.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
            state.error?.let { Text(it,color = KraPivaColors.Error,modifier = Modifier.padding(16.dp).semantics { liveRegion = LiveRegionMode.Assertive }) }
            state.notice?.let { Text(it,color = KraPivaColors.Amber,modifier = Modifier.padding(horizontal = 16.dp).semantics { liveRegion = LiveRegionMode.Polite }) }
            if(state.offline) Text("Нет связи · сохранённая копия до 24 часов. Данные могли измениться.",modifier = Modifier.padding(horizontal = 16.dp),color = KraPivaColors.Muted)
            Box(Modifier.weight(1f)) {
                when(state.page) {
                    DiaryPage.NOTIFICATIONS -> ru.krapiva.app.offline.NotificationsScreen(api, openCheckin = { onSocial(it) }, openVenue = onVenue, openPosition = onPosition) { model.open(DiaryPage.valueOf(it)) }
                    DiaryPage.YEAR -> ru.krapiva.app.offline.YearScreen(api)
                    DiaryPage.DISCOVERY -> ru.krapiva.app.offline.DiscoveryScreen(api,onPosition,onCatalog)
                    DiaryPage.TASTE -> ru.krapiva.app.offline.TasteScreen(api)
                    DiaryPage.COLLECTIONS -> ru.krapiva.app.offline.CollectionsScreen(api,onPosition,onCatalog)
                    DiaryPage.EDITOR -> DiaryEditor(state,model,back,{ pendingNavigation = { model.new() };leave = true })
                    DiaryPage.DETAIL -> CheckinDetail(state,model,onPosition,onSocial,onVenue,onSocialProfile)
                    DiaryPage.STATISTICS -> StatisticsScreen(state,model)
                    else -> savedLists.SaveableStateProvider(state.page.name) { DiaryList(state,model,onPosition,onSocial) }
                }
            }
            bottomBar { action ->
                if(state.page == DiaryPage.EDITOR) { pendingNavigation = action;leave = true } else action()
            }
        }
    }
    if(leave) AlertDialog(containerColor = KraPivaColors.Surface,onDismissRequest = { leave = false;pendingNavigation = null },title = { Text("Выйти из редактора?") },text = { Text("Перед выходом изменения будут сохранены в зашифрованный черновик. На сервер они отправляются отдельно.") },confirmButton = { TextButton({ leave = false;val action = pendingNavigation;pendingNavigation = null;model.leaveEditor { if(action != null)action() else model.open(DiaryPage.HOME) } }) { Text("Выйти") } },dismissButton = { TextButton({ leave = false;pendingNavigation = null }) { Text("Остаться") } })
}
@Composable internal fun DiaryTitle(value: String) { Text(value,style = MaterialTheme.typography.headlineMedium,modifier = Modifier.semantics { heading() }) }
@Composable internal fun DiaryButton(text: String,enabled: Boolean = true,action: () -> Unit) { Button(action,Modifier.fillMaxWidth().heightIn(min = 52.dp),enabled = enabled) { Text(text) } }
@Composable internal fun DiaryCard(content: @Composable ColumnScope.() -> Unit) { ClubCard(Modifier.fillMaxWidth(),content = content) }
@Composable private fun Summary(stats: JSONObject) {
    DiaryCard { Text("Всего чекинов: ${stats.getInt("totalCheckins")}");Text("Уникальных позиций: ${stats.getInt("uniquePositions")}");Text("Средняя оценка: ${DiaryNumbers.average(stats.text("averageRating"))}");Text("Без оценки: ${stats.getInt("unratedCheckins")}",color = KraPivaColors.Muted) }
}
@Composable private fun DiaryList(state: DiaryState,model: DiaryViewModel,onPosition: (String) -> Unit,onSocial: (String?) -> Unit) {
    LazyColumn(Modifier.fillMaxSize().testTag("diary-list"),contentPadding = PaddingValues(16.dp),verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { if(state.page != DiaryPage.HOME) DiaryTitle(when(state.page) { DiaryPage.HOME -> "Мои записи";DiaryPage.DIARY,DiaryPage.UNIQUE -> "История";DiaryPage.WISHLIST -> "Хочу попробовать";DiaryPage.PICK -> "Выберите позицию для чекина";else -> "Черновики" }) }
        if(state.page == DiaryPage.HOME) {
            state.statistics?.let { stats -> item { Summary(stats);Text("Получено значков: ${stats.getInt("earnedBadges")}",color = KraPivaColors.Muted) } }
            item {
                DiarySection("Попробованное") {
                    DiarySectionAction("Попробованное пиво", ClubIcon.BOTTLE) { model.open(DiaryPage.UNIQUE) }
                    DiarySectionAction("История чекинов", ClubIcon.GLASS) { model.open(DiaryPage.DIARY) }
                }
            }
            item {
                DiarySection("Мои списки") {
                    DiarySectionAction("Список желаний", ClubIcon.BOOKMARK) { model.open(DiaryPage.WISHLIST) }
                    DiarySectionAction("Подборки", ClubIcon.CATALOG) { model.open(DiaryPage.COLLECTIONS) }
                }
            }
            item { Text("Последние чекины",style = MaterialTheme.typography.titleLarge) }
        } else if(state.page == DiaryPage.PICK) item { OutlinedTextField(state.pickerQuery,model::pickerQuery,label = { Text("Поиск позиции") },modifier = Modifier.fillMaxWidth());DiaryButton("Найти позицию",!state.busy) { model.refresh() } }
        else if(state.page != DiaryPage.DRAFTS) item { DiaryFilterPanel(state,model) }
        if (state.page != DiaryPage.HOME || state.error != null) {
            item { TextButton({ model.refresh() },enabled = !state.busy) { Text("Обновить") } }
        }
        if (state.items.isEmpty() && !state.busy && state.error == null) item {
            Text(if (state.page == DiaryPage.WISHLIST) "Список желаний пока пуст" else "Пока нет записей", color = KraPivaColors.Muted)
        }
        items(state.items,key = { it.optString("id",it.optString("draftId")) }) { item ->
            when(state.page) {
                DiaryPage.PICK -> BeerPositionCard(item,CatalogRepository(model.api),state.offline,!state.busy) { model.select(item) }
                DiaryPage.WISHLIST -> {
                    val id = item.getString("id")
                    BeerPositionCard(item, CatalogRepository(model.api), state.offline, !state.busy,
                        trailing = { WishlistMark(model.api, id, state.offline, true) { model.refresh() } },
                        onClick = { onPosition(id) })
                }
                DiaryPage.UNIQUE -> DiaryCard {
                    Text(item.getString("name"), style = MaterialTheme.typography.titleLarge)
                    Text(item.getString("breweryName"))
                    item.text("styleName")?.let { Text(it, color = KraPivaColors.Muted) }
                    Text("Чекинов: ${item.getInt("checkins")} · средняя ${DiaryNumbers.average(item.text("averageRating"))}")
                    OutlinedButton({ onPosition(item.getString("id")) }, enabled = !state.busy) { Text("Открыть позицию") }
                    OutlinedButton({ model.open(DiaryPage.DIARY, state.filters.copy(positionId = item.getString("id"))) }, enabled = !state.busy) {
                        Text("Все чекины этого пива")
                    }
                }
                DiaryPage.DRAFTS -> DiaryCard {
                    Text(item.optString("positionName", "Черновик"))
                    val published = item.optString("status") == "published"
                    Text(
                        if (published) "Чекин уже сохранён на сервере" else "Не отправлено",
                        color = if (published) MaterialTheme.colorScheme.onSurfaceVariant else KraPivaColors.Amber,
                    )
                    Text(item.optString("body"))
                    TextButton({ model.edit(item) },enabled = !state.busy) { Text("Продолжить черновик") };TextButton({ model.removeDraft(item.getString("draftId")) },enabled = !state.busy) { Text("Удалить черновик") }
                }
                DiaryPage.DIARY, DiaryPage.HOME -> ListItem(
                    headlineContent = { Text(item.getString("positionName")) },
                    supportingContent = { Text("${item.getString("breweryName")} · ${DiaryDates.display(item.getString("occurredAt"))}") },
                    trailingContent = { item.text("ratingQuarters")?.toIntOrNull()?.let { Text(DiaryNumbers.rating(it)) } },
                    modifier = Modifier.clickable(enabled = !state.busy, role = Role.Button) { model.detail(item.getString("id")) },
                )
                else -> ClubCheckinCard(item,model.api,state.offline,!state.busy) { model.detail(item.getString("id")) }
            }
        }
        if (state.next != null && state.page != DiaryPage.HOME && state.appliedFilters == state.filters) item {
            DiaryButton("Загрузить ещё", !state.busy) { model.refresh(true) }
        }
        if (state.page == DiaryPage.HOME) {
            item {
                DiarySection("Статистика и инструменты") {
                    for ((page, title) in listOf(
                        DiaryPage.DRAFTS to "Черновики",
                        DiaryPage.STATISTICS to "Статистика",
                        DiaryPage.TASTE to "Мой вкус",
                        DiaryPage.DISCOVERY to "Открытия по вкусу",
                        DiaryPage.YEAR to "Мой год",
                        DiaryPage.NOTIFICATIONS to "Уведомления",
                    )) {
                        DiarySectionAction(title) { model.open(page) }
                    }
                    DiarySectionAction("Друзья и лента", ClubIcon.PEOPLE) { onSocial(null) }
                }
            }
        }
    }
}

@Composable
private fun DiarySection(title: String, content: @Composable ColumnScope.() -> Unit) {
    ClubCard(Modifier.fillMaxWidth()) {
        Text(title, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleLarge)
        Column(content = content)
    }
}

@Composable
private fun DiarySectionAction(title: String, icon: ClubIcon? = null, onClick: () -> Unit) {
    ListItem(
        headlineContent = { Text(title) },
        leadingContent = icon?.let { marker -> { ClubGlyph(marker) } },
        trailingContent = { ClubGlyph(ClubIcon.CHEVRON) },
        modifier = Modifier.clickable(role = Role.Button, onClick = onClick),
        colors = ListItemDefaults.colors(containerColor = KraPivaColors.Surface),
    )
}
@Composable internal fun CheckinCard(data: JSONObject,enabled: Boolean,action: () -> Unit) {
    Card(Modifier.fillMaxWidth().clickable(enabled = enabled,onClick = action),colors = CardDefaults.cardColors(containerColor = KraPivaColors.Surface)) {
        Column(Modifier.padding(16.dp),verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(data.getString("positionName"),style = MaterialTheme.typography.titleLarge);Text(data.getString("breweryName"),color = KraPivaColors.Muted)
            Text(DiaryDates.display(data.getString("occurredAt")));Text(if(data.isNull("ratingQuarters")) "Без оценки" else "Оценка: ${DiaryNumbers.rating(data.getInt("ratingQuarters"))}",color = KraPivaColors.Amber)
            if(data.optString("body").isNotBlank()) Text(data.getString("body"))
            val tags = data.optJSONArray("tagLabels")?.strings().orEmpty();if(tags.isNotEmpty()) Text(tags.joinToString(" · "),color = KraPivaColors.Muted)
            data.text("servingFormat")?.let { Text("Подача: $it") };(data.text("venueName") ?: data.text("venueText"))?.let { Text("Место: $it"+if(data.text("venueId")==null)" · не подтверждено" else "") }
            Text("Фото: ${data.optJSONArray("mediaIds")?.length() ?: 0}",color = KraPivaColors.Muted)
        }
    }
}
@Composable private fun DiaryFilterPanel(state: DiaryState,model: DiaryViewModel) {
    var expanded by remember(state.page) { mutableStateOf(false) }
    OutlinedTextField(state.filters.q,{ model.filters(state.filters.copy(q = it.take(120))) },label = { Text("Название или пивоварня") },modifier = Modifier.fillMaxWidth())
    TextButton({ expanded = !expanded }) { Text(if(expanded)"Скрыть фильтры" else "Фильтры") }
    if(expanded) {
        if(state.page == DiaryPage.DIARY || state.page == DiaryPage.UNIQUE) {
            for((value,label,change) in listOf(Triple(state.filters.from,"От (ГГГГ-ММ-ДД)",{v: String -> model.filters(state.filters.copy(from = v))}),Triple(state.filters.to,"До (ГГГГ-ММ-ДД)",{v: String -> model.filters(state.filters.copy(to = v))}),Triple(state.filters.ratingMin,"Оценка от",{v: String -> model.filters(state.filters.copy(ratingMin = v))}),Triple(state.filters.ratingMax,"Оценка до",{v: String -> model.filters(state.filters.copy(ratingMax = v))}),Triple(state.filters.venue,"Название места",{v: String -> model.filters(state.filters.copy(venue = v))}))) if (label != "Название места" || state.page == DiaryPage.DIARY) OutlinedTextField(value,change,label = { Text(label) },modifier = Modifier.fillMaxWidth())
            Row(verticalAlignment = Alignment.CenterVertically) { Checkbox(state.filters.unrated,{ model.filters(state.filters.copy(unrated = it)) });Text("Без оценки") }
            if (state.page == DiaryPage.DIARY) Row { TextButton({ model.filters(state.filters.copy(photo = "true")) }) { Text("С фото") };TextButton({ model.filters(state.filters.copy(photo = "false")) }) { Text("Без фото") };TextButton({ model.filters(state.filters.copy(photo = "")) }) { Text("Любые фото") } }
        }
        val sorts = if(state.page == DiaryPage.DIARY) listOf("date_desc" to "Новые","date_asc" to "Старые","rating_desc" to "Оценка ↓","rating_asc" to "Оценка ↑") else listOf("name" to "Название","latest" to "Последние","rating" to "Оценка")
        for((sort,label) in sorts) Row(verticalAlignment = Alignment.CenterVertically) { RadioButton((state.filters.sort == sort || (sort == "latest" && state.filters.sort.startsWith("date")) || (sort == "rating" && state.filters.sort.startsWith("rating"))),{ model.filters(state.filters.copy(sort = sort)) });Text(label) }
        if(state.filters.styleId.isNotBlank())Text("Выбран стиль · фильтр активен",color = KraPivaColors.Amber)
        StyleFilterSelector(model.api,state.busy) { model.filters(state.filters.copy(styleId = it)) }
        TextButton({ model.open(DiaryPage.STATISTICS) },enabled = !state.busy) { Text("Пивоварни и диаграммы") }
        TextButton({ model.filters(DiaryFilters());model.refresh() },enabled = !state.busy) { Text("Сбросить фильтры") }
    }
    DiaryButton("Применить поиск",!state.busy) { model.refresh() }
}
@Composable private fun CheckinDetail(state: DiaryState,model: DiaryViewModel,onPosition: (String) -> Unit,onSocial: (String?) -> Unit,onVenue: (String)->Unit,onSocialProfile: (String) -> Unit) {
    val data = state.data ?: return
    var confirm by remember(data.getString("id")) { mutableStateOf(false) }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement = Arrangement.spacedBy(12.dp)) {
        DiaryTitle("Мой чекин");CheckinCard(data,false) { }
        if (!state.offline) CheckinCompanions(model.api, data, !state.busy, onSocialProfile)
        ru.krapiva.app.offline.ShareCheckin(model.api,data)
        data.getJSONArray("mediaIds").strings().forEach { DiaryPhoto(it,model.api,state.offline) }
        TextButton({ onPosition(data.getString("positionId")) },enabled = !state.busy) { Text("Открыть позицию") }
        if(data.text("venueId") != null) TextButton({onVenue(data.getString("venueId"))}) { Text("Открыть место на карте") }
        Text("Видимость: ${when(data.getString("visibility")) { "public" -> "Все";"friends" -> "Друзья";else -> "Только я" }}",color = KraPivaColors.Muted)
        DiaryButton("Лайки и комментарии",!state.busy && !state.offline) { onSocial(data.getString("id")) }
        DiaryButton("Редактировать чекин",!state.busy) { model.edit(data) }
        TextButton({ confirm = true },enabled = !state.busy && !state.offline) { Text("Удалить чекин") }
        TextButton({ model.refresh() },enabled = !state.busy) { Text("Обновить запись") }
    }
    if(confirm) AlertDialog(containerColor = KraPivaColors.Surface,onDismissRequest = { confirm = false },title = { Text("Удалить чекин?") },text = { Text("Коллекция и статистика будут пересчитаны. Повторы этой позиции сохранятся.") },confirmButton = { TextButton({ confirm = false;model.delete() }) { Text("Удалить") } },dismissButton = { TextButton({ confirm = false }) { Text("Отмена") } })
}
@Composable internal fun DiaryPhoto(id: String,api: AccountApi,offline: Boolean) {
    var bitmap by remember(api,id,offline) { mutableStateOf<android.graphics.Bitmap?>(null) };var error by remember(id) { mutableStateOf(false) };var retry by remember(id) { mutableIntStateOf(0) }
    var full by remember { mutableStateOf(false) }
    LaunchedEffect(api, id, offline, retry) {
        try {
            val bytes = api.photo(id, offline)
            bitmap = withContext(Dispatchers.Default) { bytes?.let { BitmapFactory.decodeByteArray(it, 0, it.size) } }
            error = bitmap == null
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            error = true
        }
    }
    // Reserve the same viewport while loading, offline or failed: later images must not move actions.
    Box(Modifier.fillMaxWidth().height(160.dp),contentAlignment = Alignment.Center) {
        bitmap?.let { Image(it.asImageBitmap(),"Фото чекина",Modifier.fillMaxSize().clickable { full = true }) }
            ?: if(error)TextButton({ retry++ }) { Text("Фото недоступно · повторить") }
            else Text("Загружаем фото…",color = KraPivaColors.Muted)
    }
    if(full)AlertDialog(containerColor = KraPivaColors.Surface,onDismissRequest = { full = false },title = { Text("Фото чекина") },text = { bitmap?.let { Image(it.asImageBitmap(),"Просмотр фото",Modifier.fillMaxWidth().height(240.dp)) } },confirmButton = { TextButton({ full = false }) { Text("Закрыть") } })
}
@Composable
private fun StatisticsScreen(state: DiaryState, model: DiaryViewModel) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        DiaryTitle("Подробная статистика")
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            StatisticsPeriod.entries.forEach { period ->
                FilterChip(state.period == period, { model.changeStatisticsPeriod(period) },
                    label = { Text(period.label) }, enabled = !state.busy)
            }
        }
        val stats = state.statistics
        if (stats == null) {
            if (!state.busy) TextButton({ model.refresh() }) { Text("Повторить загрузку") }
            return@Column
        }
        val bounds = DiaryFilters(fromInstant = stats.text("periodStart").orEmpty(), toInstant = stats.text("periodEnd").orEmpty())
        Text(stats.ratingSummary(), style = MaterialTheme.typography.titleLarge)
        Text("Чекины · ${stats.getInt("totalCheckins")}   Уникальные · ${stats.getInt("uniquePositions")}")
        RatingHistogram(stats) { rating ->
            val value = rating?.let(DiaryNumbers::rating).orEmpty()
            model.open(DiaryPage.DIARY, bounds.copy(ratingMin = value, ratingMax = value, unrated = rating == null))
        }
        val styles = remember(stats) { stats.styleShares() }
        StyleDonut(styles, stats.getInt("uniquePositions")) { model.open(DiaryPage.UNIQUE, bounds.copy(styleId = it, sort = "name")) }
        Text("Чекины по месяцам", style = MaterialTheme.typography.titleLarge)
        MonthlyChart(stats, state.period)
        val breweries = stats.getJSONArray("breweries").objects()
        if (breweries.isNotEmpty()) {
            Text("Пивоварни · уникальные позиции", style = MaterialTheme.typography.titleLarge)
            breweries.forEach { brewery ->
                ListItem(
                    headlineContent = { Text(brewery.getString("name")) },
                    trailingContent = { Text(brewery.getInt("count").toString()) },
                    modifier = Modifier.clickable(role = Role.Button) {
                        model.open(DiaryPage.UNIQUE, bounds.copy(breweryId = brewery.getString("id"), sort = "name"))
                    },
                )
            }
        }
    }
}

@Composable
private fun MonthlyChart(stats: JSONObject, period: StatisticsPeriod) {
    val months = remember(stats, period) {
        val actual = stats.optJSONArray("months")?.objects().orEmpty()
            .associate { YearMonth.parse(it.getString("month")) to it.getInt("count") }
        val current = YearMonth.now(ZoneId.systemDefault())
        val first = when (period) {
            StatisticsPeriod.MONTH -> current
            StatisticsPeriod.YEAR -> current.withMonth(1)
            StatisticsPeriod.ALL -> actual.keys.minOrNull() ?: current
        }
        val last = if (period == StatisticsPeriod.ALL) maxOf(current, actual.keys.maxOrNull() ?: current) else current
        generateSequence(first) { month -> month.plusMonths(1).takeIf { it <= last } }.map { it to (actual[it] ?: 0) }.toList()
    }
    val max = months.maxOf { it.second }
    if (max == 0) {
        Text("За этот период записей нет", color = KraPivaColors.Muted)
        return
    }
    val labels = remember { DateTimeFormatter.ofPattern("LLL yy", Locale.forLanguageTag("ru")) }
    val scroll = rememberScrollState()
    LaunchedEffect(stats, scroll.maxValue) {
        if (scroll.maxValue != Int.MAX_VALUE) scroll.scrollTo(scroll.maxValue)
    }
    Row(Modifier.fillMaxWidth().horizontalScroll(scroll), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        months.forEach { (month, count) ->
            Column(Modifier.width(58.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(count.toString(), style = MaterialTheme.typography.labelMedium)
                Box(Modifier.height(64.dp), contentAlignment = Alignment.BottomCenter) {
                    Box(Modifier.width(20.dp).height((64f * count / max).dp).background(MaterialTheme.colorScheme.primary))
                }
                Text(labels.format(month), style = MaterialTheme.typography.labelSmall)
            }
        }
    }
}

@Composable fun ProfileDiarySummary(api: AccountApi,open: (String) -> Unit) {
    var data by remember { mutableStateOf<JSONObject?>(null) };var error by remember { mutableStateOf(false) };var offline by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { try { val result = api.catalogGet("v1/me/statistics");data = result.first;offline = result.second }catch(e: Exception) { if(e is kotlinx.coroutines.CancellationException)throw e;error = true } }
    data?.let { Summary(it) };if(offline)Text("Статистика · сохранённая копия",color = KraPivaColors.Muted)
    if(error)Text("Статистика недоступна. Откройте раздел и повторите запрос.",color = KraPivaColors.Muted)
    Row { TextButton({ open("DIARY") }) { Text("Коллекция") };TextButton({ open("STATISTICS") }) { Text("Статистика") } }
    Row { TextButton({ open("UNIQUE") }) { Text("Уникальные") };TextButton({ open("WISHLIST") }) { Text("Список желаний") } }
}
@Composable fun PositionDiaryActions(api: AccountApi, id: String) {
    var stats by remember(api, id) { mutableStateOf<JSONObject?>(null) }
    var wished by remember(api, id) { mutableStateOf<Boolean?>(null) }
    var busy by remember(api, id) { mutableStateOf(true) }
    var error by remember(api, id) { mutableStateOf<String?>(null) }
    var offline by remember(api, id) { mutableStateOf(false) }
    var wishlistOffline by remember(api, id) { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(api, id) {
        try {
            val statistics = api.catalogGet("v1/positions/$id/statistics")
            stats = statistics.first
            offline = statistics.second
            val wishlist = api.catalogGet("v1/me/wishlist/$id")
            wished = wishlist.first.getBoolean("wished")
            wishlistOffline = wishlist.second
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            error = "Не удалось загрузить статистику или список желаний. Обновите карточку."
        } finally { busy = false }
    }
    stats?.let { s -> DiaryCard { Text("Доступные вам чекины: ${s.getInt("totalCheckins")} · пользователей: ${s.getInt("users")}");Text("Оценок: ${s.getInt("ratedCheckins")} · средняя: ${DiaryNumbers.average(s.text("averageRating"))}");Text("Лично: ${s.getInt("personalCheckins")} чекинов · средняя ${DiaryNumbers.average(s.text("personalAverageRating"))}",color = KraPivaColors.Muted);if(offline)Text("Сохранённые агрегаты",color = KraPivaColors.Muted) } }
    error?.let { Text(it,color = KraPivaColors.Error) }
    TextButton(
        enabled = wished != null && !busy && !wishlistOffline && !offline,
        onClick = {
            val remove = wished ?: return@TextButton
            busy = true
            scope.launch {
                try {
                    val result = api.json("v1/me/wishlist/$id", if (remove) "DELETE" else "PUT")
                    wished = result.getBoolean("wished")
                    api.invalidateDiary()
                    error = null
                } catch (e: Exception) {
                    if (e is kotlinx.coroutines.CancellationException) throw e
                    error = if (e is ru.krapiva.app.account.ApiFailure) e.message
                        else "Не удалось изменить список желаний. Проверьте связь и повторите."
                } finally { busy = false }
            }
        },
    ) { Text(if (wished == true) "Убрать из списка желаний" else "Хочу попробовать") }
}


@Composable private fun StyleFilterSelector(api: AccountApi,disabled: Boolean,select: (String) -> Unit) {
    var dialog by remember { mutableStateOf(false) };var query by remember { mutableStateOf("") };var rows by remember { mutableStateOf<List<JSONObject>>(emptyList()) };var next by remember { mutableStateOf<String?>(null) };var busy by remember { mutableStateOf(false) };var message by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    fun load(more: Boolean = false) {
        if(busy)return
        busy = true;scope.launch { try {
            val result = api.catalogGet("v1/styles?q=${Uri.encode(query)}&limit=20" + if(more)next?.let { "&cursor=${Uri.encode(it)}" }.orEmpty() else "")
            rows = ((if(more) rows else emptyList()) + result.first.getJSONArray("items").objects()).distinctBy { it.getString("id") };next = result.first.text("nextCursor");message = if(result.second)"Сохранённый справочник" else null
        }catch(e: Exception) { if(e is kotlinx.coroutines.CancellationException)throw e;message = "Стили недоступны. Повторите запрос." }finally { busy = false } }
    }
    TextButton({ dialog = true;load() },enabled = !disabled) { Text("Выбрать стиль") }
    if(dialog)AlertDialog(containerColor = KraPivaColors.Surface,onDismissRequest = { dialog = false },title = { Text("Стиль пива") },text = {
        Column {
            OutlinedTextField(query,{ query = it.take(120) },label = { Text("Найти стиль") },modifier = Modifier.fillMaxWidth());TextButton({ load() },enabled = !busy) { Text("Найти") }
            if(busy)LinearProgressIndicator(Modifier.fillMaxWidth());message?.let { Text(it,color = KraPivaColors.Muted) }
            LazyColumn(Modifier.heightIn(max = 300.dp)) { items(rows,key = { it.getString("id") }) { row -> TextButton({ select(row.getString("id"));dialog = false },enabled = !busy) { Text(row.getString("name")) } };if(next != null)item { TextButton({ load(true) },enabled = !busy) { Text("Ещё стили") } } }
        }
    },confirmButton = { TextButton({ dialog = false }) { Text("Закрыть") } })
}
