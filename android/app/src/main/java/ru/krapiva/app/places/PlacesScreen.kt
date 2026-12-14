package ru.krapiva.app.places

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.core.app.ActivityCompat
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.*
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.catalog.text
import ru.krapiva.app.designsystem.*
import ru.krapiva.app.diary.DiaryNumbers
import ru.krapiva.app.moderation.ReportAction
import ru.krapiva.app.menu.checkinSeed

@OptIn(ExperimentalLayoutApi::class)
@Composable fun PlacesApp(api: AccountApi,userId: String,request: Int,requestedId: String?,onBack: ()->Unit,onCheckin: (JSONObject)->Unit,expired: ()->Unit,chooseCityOnEntry: Boolean = false, onDiscoveryCity: (DiscoveryCity?) -> Unit = {},openMenuPosition: ((String, JSONObject) -> Unit)? = null, onMenuCheckin: (JSONObject, JSONObject) -> Unit = { _, _ -> }, uploadCorrection: (suspend (android.net.Uri) -> String)? = null, initialCity: JSONObject? = null, initialArea: DiscoveryArea? = null, bottomBar: @Composable ()->Unit) {
    val model=viewModel<PlacesViewModel>(key="places-$userId",factory=object: ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST") override fun <T: ViewModel> create(modelClass: Class<T>): T=PlacesViewModel(api,expired) as T
    })
    val state by model.state.collectAsStateWithLifecycle()
    var findsRequest by rememberSaveable { mutableIntStateOf(-1) }
    if (findsRequest == request && openMenuPosition != null) {
        NearbyFindsScreen(api, userId, state, { findsRequest = -1 }, expired,
            openMenuPosition, onMenuCheckin, bottomBar)
        return
    }
    val owner=LocalLifecycleOwner.current
    var menuVenue by rememberSaveable { mutableStateOf<String?>(null) }
    var menuName by rememberSaveable { mutableStateOf("") }
    var menuRequest by rememberSaveable { mutableIntStateOf(-1) }
    val activeMenuId = menuVenue?.takeIf { menuRequest == request }
    val showingMenu = activeMenuId != null
    // Keep this outside the detail content while its menu is open or the venue is reloading.
    val detailScroll = if (state.detail) key(request) { rememberScrollState() } else null
    val locationContext = LocalContext.current
    if (!showingMenu) DisposableEffect(owner, model, request) {
        val observer=LifecycleEventObserver {_,event->if(event==Lifecycle.Event.ON_START) {
            if (!hasLocationPermission(locationContext) || !locationEnabled(locationContext)) model.clearDeviceLocation()
            model.enter(request, requestedId, initialCity.takeUnless { chooseCityOnEntry }, initialArea)
        }else if(event==Lifecycle.Event.ON_STOP)model.stop()}
        owner.lifecycle.addObserver(observer)
        onDispose {owner.lifecycle.removeObserver(observer);model.stop()}
    }
    var filters by rememberSaveable {mutableStateOf(false)}
    var sheetExpanded by rememberSaveable { mutableStateOf(false) }
    var scopeMenu by remember { mutableStateOf(false) }
    var cities by rememberSaveable(request) {mutableStateOf(chooseCityOnEntry)}
    var radiusPicker by rememberSaveable { mutableStateOf(false) }
    var explainLocation by rememberSaveable { mutableStateOf(false) }
    var locationError by remember {mutableStateOf<String?>(null)}
    var locating by remember {mutableStateOf(false)}
    val context = locationContext
    val mapPreferences = remember(context) { context.getSharedPreferences("places_intro", Context.MODE_PRIVATE) }
    var welcome by rememberSaveable {
        mutableStateOf(!chooseCityOnEntry && requestedId == null && initialArea == null && initialCity == null &&
            !hasLocationPermission(context) && !mapPreferences.getBoolean("seen", false) && !mapPreferences.getBoolean("asked", false))
    }
    fun dismissWelcome() {
        mapPreferences.edit().putBoolean("seen", true).apply()
        welcome = false
    }
    val scope = rememberCoroutineScope()
    val nearby = remember(context) { NearbyPreference(context) }
    var locationJob by remember { mutableStateOf<Job?>(null) }

    fun locate() {
        if (locating) return
        locating = true
        locationError = null
        locationJob = scope.launch {
            try {
                val point = withTimeoutOrNull(15_000) { currentLocation(context) }
                if (point == null) {
                    model.clearDeviceLocation()
                    locationError = "Геопозиция недоступна. Проверь настройки Android или выбери город."
                } else {
                    model.locate(Coordinates(point.latitude, point.longitude))
                    onDiscoveryCity(null)
                }
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                model.clearDeviceLocation()
                locationError = "Геопозиция недоступна. Попробуй снова или выбери город."
            } finally {
                locating = false
            }
        }
    }

    LaunchedEffect(request) {
        if (!chooseCityOnEntry && requestedId == null && initialCity == null && initialArea == null &&
            state.camera == null && hasLocationPermission(context)) {
            dismissWelcome()
            locate()
        }
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        if (hasLocationPermission(context)) locate()
        else {
            model.clearDeviceLocation()
            locationError = "Доступ к геопозиции отключён. Можно выбрать город вручную."
            cities = true
        }
    }
    fun requestLocation() {
        val activity = context as? Activity
        if (hasLocationPermission(context)) locate()
        else if (activity != null && mapPreferences.getBoolean("asked", false) &&
            !ActivityCompat.shouldShowRequestPermissionRationale(activity, Manifest.permission.ACCESS_COARSE_LOCATION)) {
            context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)))
        } else {
            mapPreferences.edit().putBoolean("asked", true).apply()
            permission.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
        }
    }
    fun useCurrentLocation() {
        if (hasLocationPermission(context)) locate()
        else explainLocation = true
    }
    val listState = androidx.compose.foundation.lazy.rememberLazyListState()
    LaunchedEffect(nearby.radius) { model.radius(nearby.radius) }
    DisposableEffect(owner, locationJob) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_START -> if (!hasLocationPermission(context)) model.clearDeviceLocation()
                Lifecycle.Event.ON_STOP -> locationJob?.cancel()
                else -> Unit
            }
        }
        owner.lifecycle.addObserver(observer)
        onDispose { owner.lifecycle.removeObserver(observer) }
    }
    fun chooseCity(city: JSONObject) {
        val name = city.getString("city")
        val center = if (!city.isNull("latitude") && !city.isNull("longitude")) {
            Coordinates(city.getDouble("latitude"), city.getDouble("longitude"))
        } else null
        locationError = null
        model.chooseCity(city)
        onDiscoveryCity(name.takeIf { it.isNotBlank() }?.let { DiscoveryCity(it, center) })
        cities = false
    }
    val selected = state.selected
    val back = {
        if (showingMenu) menuVenue = null
        else if (state.selected != null) model.back()
        else onBack()
    }
    BackHandler(onBack = back)
    KraPivaBackdrop {Column(Modifier.safeDrawingPadding()) {
        if (!showingMenu) {
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween) {TextButton(back) {Text("Назад")};Text("Места и карта",style=MaterialTheme.typography.titleLarge,modifier=Modifier.padding(top=12.dp))}
            if (selected == null) ru.krapiva.app.experience.TrainingHint("places",
                "Выбери город или нажми «Моя геопозиция», чтобы посмотреть ближайшие заведения.",
                Modifier.padding(horizontal = 12.dp))
            if (openMenuPosition != null && selected == null) {
                TextButton({ findsRequest = request }, Modifier.padding(horizontal = 8.dp).testTag("nearby-finds")) {
                    Text("Находки рядом")
                }
            }
            Box(Modifier.fillMaxWidth().height(4.dp)) {if(state.busy||state.selectionBusy)LinearProgressIndicator(Modifier.fillMaxWidth())}
            Row(Modifier.fillMaxWidth().padding(horizontal=12.dp)) {
                state.error?.let { Text(it,color=KraPivaColors.Error,modifier=Modifier.weight(1f)) }
                if (state.error != null) TextButton(model::retry,enabled=!state.busy&&!state.selectionBusy){Text("Повторить")}
            }
        }
        if (activeMenuId != null) {
            key(userId, request, activeMenuId) {
                val venue = remember(activeMenuId, menuName) {
                    JSONObject().put("id", activeMenuId).put("name", menuName)
                }
                Box(Modifier.weight(1f)) {
                    ru.krapiva.app.menu.BarMenuScreen(api, activeMenuId, menuName, expired,
                        closeMenu = back, openPosition = { openMenuPosition?.invoke(it, venue) },
                        checkin = { onMenuCheckin(it.checkinSeed(), venue) }, uploadCorrection = uploadCorrection,
                        correctionNotice = selected?.takeIf { it.text("id") == activeMenuId }?.text("menuNotice"))
                }
            }
        } else if (detailScroll != null && selected != null) {
            Column(Modifier.weight(1f).verticalScroll(detailScroll).padding(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
                Box(Modifier.fillMaxWidth()) {
                    Column(Modifier.fillMaxWidth().padding(end = if (uploadCorrection == null) 0.dp else 48.dp)) {
                        VenueSummary(selected,api,true)
                    }
                    if (uploadCorrection != null) Box(Modifier.align(Alignment.TopEnd)) {
                        ru.krapiva.app.moderation.CorrectionMenu(api, ru.krapiva.app.moderation.CorrectionTarget.VENUE, selected.getString("id"), uploadCorrection)
                    }
                }
                if (selected.text("duplicateOf") == null) ru.krapiva.app.organizations.FollowOrganization(
                    api, ru.krapiva.app.organizations.OrganizationKind.VENUE, selected.getString("id"))
                if (selected.isNull("latitude")) Text("Координаты не подтверждены. На карту место не наносится.", color = KraPivaColors.Muted)
                else if (mapConfigured) AmberAction("На карте", { model.showOnMap(selected) })
                if (openMenuPosition != null) AmberAction("Меню", {
                    menuName = selected.getString("name")
                    menuVenue = selected.getString("id")
                    menuRequest = request
                })
                VenueEvents(api, selected.getString("id"), expired)
                AmberAction("Чекин в этом месте",{onCheckin(selected)})
                OutlinedButton(model::toggleSaved, Modifier.fillMaxWidth().heightIn(min = 48.dp),
                    enabled = !state.selectionBusy) {
                    Text(if (selected.optBoolean("saved")) "Убрать из «Хочу сходить»" else "Хочу сходить")
                }
                ReportAction(api,"venue",selected.getString("id"),expired)
            }
        } else {
            Column(Modifier.padding(horizontal=16.dp)) {
                if(filters) {
                OutlinedTextField(state.q,{model.filter(q=it)},label={Text("Название или адрес")},singleLine=true,modifier=Modifier.fillMaxWidth())
                FlowRow(horizontalArrangement=Arrangement.spacedBy(6.dp)) {
                    for ((value, label) in listOf("" to "Все", "bar" to "Бары", "beer_shop" to "Магазины", "brewery" to "Пивоварни")) {
                        FilterChip(state.type == value, { model.filter(type = value) }, label = { Text(label) })
                    }
                }
                }
                locationError?.let { Text(it, color = KraPivaColors.Muted) }
                Column {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        TextButton({ locationJob?.cancel(); cities = true }, Modifier.weight(1f)) {
                            Text(state.city.ifBlank { "Выбрать город" })
                        }
                        TextButton(::useCurrentLocation, Modifier.weight(1f), enabled = !locating) {
                            Text(if (locating) "Определяем…" else "Моя геопозиция")
                        }
                    }
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(state.map && state.camera != null, { model.mode(true) }, label = { Text("Карта") }, enabled = state.camera != null)
                        FilterChip(!state.map || state.camera == null, { model.mode(false) }, label = { Text("Список") })
                        TextButton({ filters = !filters }) { Text("Фильтры") }
                        Box {
                            TextButton({ scopeMenu = true }, Modifier.heightIn(min = 48.dp)) {
                                Text(if (state.scope == VenueScope.ALL) "Мои места" else state.scope.label)
                            }
                            DropdownMenu(expanded = scopeMenu, onDismissRequest = { scopeMenu = false }) {
                                for (scope in VenueScope.entries) {
                                    DropdownMenuItem(
                                        text = { Text(scope.label) },
                                        onClick = { scopeMenu = false; model.filter(scope = scope) },
                                        trailingIcon = if (scope == state.scope) {
                                            { ClubGlyph(ClubIcon.CHECK, description = "Выбрано") }
                                        } else null,
                                    )
                                }
                            }
                        }
                    }
                    if (filters && state.origin != null) {
                        TextButton({ radiusPicker = true }, Modifier.heightIn(min = 48.dp)) { Text("Радиус · ${nearby.radius} км") }
                    } else if (filters) {
                        Row {
                            Checkbox(state.inArea, { model.filter(inArea = it) }, enabled = state.camera != null)
                            Text("Список в области карты", modifier = Modifier.padding(top = 12.dp))
                        }
                    }
                }
            }
            val configured = mapConfigured
            val fallback=state.providerError!=null||!configured
            val showMap = state.map && state.camera != null
            if (state.map && !configured && state.camera == null) Text(missingMapKey, Modifier.padding(horizontal = 16.dp))
            if(showMap&&configured) {
                NativeVenueMap(state,model,(if(fallback)Modifier.height(120.dp) else Modifier.weight(1f)).fillMaxWidth().testTag("venue-map"))
                if (selected == null) FlowRow {
                    TextButton({ model.zoom(1.0) }) { Text("Приблизить") }
                    TextButton({ model.zoom(-1.0) }) { Text("Отдалить") }
                    state.camera?.let { OpenInMaps(it) }
                }
            }
            if(showMap) {
                if(fallback)Text(if (!configured) missingMapKey else state.providerError.orEmpty(),color=KraPivaColors.Error,modifier=Modifier.padding(12.dp))
                if (selected == null && !fallback && !state.busy && state.error == null) {
                    val available = state.points.isNotEmpty()
                    TextButton({ sheetExpanded = !sheetExpanded }, Modifier.fillMaxWidth().padding(horizontal = 8.dp), enabled = available) {
                        Text(when {
                            !available -> "В этой области нет заведений"
                            state.truncated -> "Заведения · первые 500"
                            else -> "Заведения · ${state.points.size}${if (sheetExpanded) " ▾" else " ▴"}"
                        })
                    }
                    if (sheetExpanded && available) LazyColumn(Modifier.fillMaxWidth().heightIn(max = 164.dp).padding(horizontal = 12.dp)) {
                        items(state.points, key = { it.getString("id") }) { place ->
                            ListItem(
                                headlineContent = { Text(place.getString("name")) },
                                supportingContent = { place.text("address")?.let { Text(it) } },
                                trailingContent = { TextButton({ sheetExpanded = false; model.select(place.getString("id"), true) }) { Text("Открыть") } },
                            )
                        }
                    }
                }
            }
            if(!showMap||fallback)LazyColumn(Modifier.weight(1f),state = listState,contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
                if(state.items.isEmpty()&&!state.busy&&state.error==null)item {
                    Text(when (state.scope) {
                        VenueScope.VISITED -> "Здесь нет мест из твоих чекинов."
                        VenueScope.SAVED -> "Здесь нет сохранённых мест. Добавь место в «Хочу сходить» из его карточки."
                        VenueScope.ALL -> "Места не найдены. Попробуй другой город, фильтр или радиус."
                    })
                }
                if (state.truncated && state.origin != null) item { Text("Показаны первые 500 мест. Уточни фильтр.") }
                items(state.items,key={it.getString("id")}) {row->ClubCard {VenueSummary(row,api,false);TextButton({model.select(row.getString("id"),true)}){Text("Открыть место")};if(configured && !row.isNull("latitude"))TextButton({model.showOnMap(row)}){Text("Показать на карте")}}}
                if(state.next!=null)item {TextButton({model.refresh(true)},enabled=!state.busy){Text("Загрузить ещё")}}
            }
            if (!state.detail && selected != null) key(selected.getString("id")) {
                ClubCard(Modifier.padding(8.dp).heightIn(max = 200.dp).verticalScroll(rememberScrollState())) {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        val photo = selected.text("imageAssetId") ?: selected.optJSONArray("photoIds")?.optString(0)
                        if (!photo.isNullOrBlank()) ClubPhoto(api, photo, "Фото заведения", Modifier.size(64.dp))
                        Column(Modifier.weight(1f)) {
                            Text(selected.getString("name"), style = MaterialTheme.typography.titleMedium)
                            if (selected.optBoolean("testOnly")) Text("Только тестовая запись", color = KraPivaColors.Error)
                            Text(listOfNotNull(venueTypeLabel(selected.getString("type")), selected.text("address")).joinToString(" · "))
                        }
                    }
                    FlowRow {
                        TextButton(model::details, Modifier.testTag("venue-marker-open")) { Text("Открыть") }
                        if (openMenuPosition != null && selected.optBoolean("hasMenu")) TextButton({
                            menuName = selected.getString("name")
                            menuVenue = selected.getString("id")
                            menuRequest = request
                        }) { Text("Меню") }
                        TextButton({ onCheckin(selected) }) { Text("Чекин здесь") }
                        TextButton(model::back) { Text("Закрыть") }
                    }
                }
            }
        }
        bottomBar()
    }}
    if (welcome && !showingMenu && requestedId == null) {
        AlertDialog(
            onDismissRequest = ::dismissWelcome,
            title = { Text("Места рядом") },
            text = { Text("Найдите бары, магазины и пивоварни рядом или выберите город вручную.") },
            confirmButton = { TextButton({ dismissWelcome(); requestLocation() }) { Text("Показать места рядом") } },
            dismissButton = { TextButton({ dismissWelcome(); cities = true }) { Text("Выбрать город вручную") } },
        )
    }
    if(cities) {
        var manual by rememberSaveable {mutableStateOf(state.city)}
        LaunchedEffect(manual) {
            delay(250)
            model.cities(manual.trim())
        }
        AlertDialog(onDismissRequest={cities=false;model.refresh()},title={Text("Город")},text={Column {
            OutlinedTextField(manual,{manual=it.take(120)},label={Text("Введите город вручную")})
            TextButton({ cities = false; useCurrentLocation() }) { Text("Моя геопозиция") }
            LazyColumn(Modifier.heightIn(max=260.dp)) {items(state.cities,key={it.optString("id",it.getString("city"))}) {city->TextButton({ chooseCity(city) }){Text(cityChoiceLabel(city))}}}
            Text("Города каталога KraPiva и справочника GeoNames")
        }},confirmButton={TextButton({
            val city = state.cities.singleOrNull { it.getString("city").equals(manual.trim(), ignoreCase = true) }
            chooseCity(city ?: JSONObject().put("city", manual.trim()))
        }){Text("Выбрать")}},dismissButton={TextButton({chooseCity(JSONObject().put("city",""))}){Text("Все города")}})
    }
    if (explainLocation) {
        AlertDialog(
            onDismissRequest = { explainLocation = false },
            title = { Text("Найти места рядом?") },
            text = { Text("Геопозиция помогает открыть карту в нужном месте и посчитать расстояния. Можно выбрать город вручную.") },
            confirmButton = {
                TextButton({
                    explainLocation = false
                    requestLocation()
                }) { Text("Продолжить") }
            },
            dismissButton = { TextButton({ explainLocation = false }) { Text("Отмена") } },
        )
    }
    if (radiusPicker) {
        NearbyRadiusDialog(nearby.radius, { radiusPicker = false }) { radius ->
            nearby.select(radius)
            radiusPicker = false
        }
    }
}

@Composable
internal fun NearbyRadiusDialog(current: Int, onClose: () -> Unit, onSelect: (Int) -> Unit) {
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("Радиус поиска") },
        text = {
            Column {
                for (radius in nearbyRadii) {
                    TextButton({ onSelect(radius) }, Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
                        Text(if (radius == current) "$radius км · выбран" else "$radius км")
                    }
                }
            }
        },
        confirmButton = { TextButton(onClose) { Text("Закрыть") } },
    )
}

@Composable private fun VenueSummary(row: JSONObject,api: AccountApi,full: Boolean) {
    Text(row.getString("name"),style=MaterialTheme.typography.titleLarge)
    Text(venueTypeLabel(row.getString("type")),color=KraPivaColors.Amber)
    if(row.optBoolean("testOnly"))Text("Тестовая запись · не подтверждает существование реального заведения",color=KraPivaColors.Error)
    Text(listOfNotNull(row.text("city"),row.text("address")).joinToString(" · "))
    if (row.has("distanceKm")) Text("${DiaryNumbers.average(row.text("distanceKm"))} км", color = KraPivaColors.Muted)
    if(full) {
        when (row.text("operatingState")) {
            "temporary_closed" -> Text("Временно закрыто", color = KraPivaColors.Amber)
            "closed" -> Text("Заведение закрыто", color = KraPivaColors.Muted)
        }
        row.text("openingHours")?.let { Text("Время работы · $it") }
        row.text("contacts")?.let { Text("Контакты · $it") }
        row.text("description")?.let { Text(it) }
        ru.krapiva.app.account.ProfileLinks(row, organization = true)
        row.text("menuNotice")?.let { Text(it, color = KraPivaColors.Muted) }
        if (row.text("duplicateOf") != null) Text("Возможный дубликат отмечен модератором")
        VenuePhotos(row, api)
        Text("Источник: ${row.getString("source")}",style=MaterialTheme.typography.bodySmall)
        row.text("coordinatesSource")?.let {Text("Координаты: $it",style=MaterialTheme.typography.bodySmall)}
        row.text("imageSource")?.let {Text("Фото: $it",style=MaterialTheme.typography.bodySmall)}
        row.optJSONObject("statistics")?.let {s->Text("По доступным вам записям: ${s.getInt("totalCheckins")} чекинов · ${s.getInt("ratedCheckins")} оценок")
            Text(if(s.isNull("averageRating"))"Нет оценок" else "Средняя оценка: ${DiaryNumbers.average(s.text("averageRating"))}")}
    }
}

@Composable
private fun VenuePhotos(row: JSONObject, api: AccountApi) {
    val photos = buildList {
        row.text("imageAssetId")?.let { add(it) }
        row.optJSONArray("photoIds")?.let { gallery ->
            for (index in 0 until gallery.length()) add(gallery.getString(index))
        }
    }.distinct()
    if (photos.isEmpty()) {
        Text("Фото не предоставлено", color = KraPivaColors.Muted)
        return
    }
    if (photos.size == 1) {
        ClubPhoto(api, photos.first(), "Фото заведения", Modifier.fillMaxWidth().height(180.dp))
        return
    }
    Text("Фотографии заведения", style = MaterialTheme.typography.titleMedium)
    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        items(photos, key = { it }) { id ->
            ClubPhoto(api, id, "Фото заведения ${photos.indexOf(id) + 1} из ${photos.size}", Modifier.width(240.dp).height(160.dp))
        }
    }
}
