package ru.krapiva.app.home

import android.content.ActivityNotFoundException
import android.content.Intent
import android.provider.CalendarContract
import java.time.Instant

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.catalog.text
import ru.krapiva.app.designsystem.*
import ru.krapiva.app.diary.DiaryDates
import ru.krapiva.app.diary.DiaryNumbers
import ru.krapiva.app.diary.objects
import ru.krapiva.app.diary.strings
import ru.krapiva.app.places.*

internal data class HomeDiscovery(
    val data: JSONObject? = null,
    val center: Coordinates? = null,
    val loading: Boolean = false,
    val error: String? = null,
)

@Composable
internal fun rememberHomeDiscovery(api: AccountApi, city: DiscoveryCity?, radius: Int, refresh: Int, expired: () -> Unit): State<HomeDiscovery> {
    val context = LocalContext.current
    val owner = LocalLifecycleOwner.current
    return produceState(HomeDiscovery(), api, city, radius, refresh, owner) {
        owner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            value = HomeDiscovery()
            try {
                val center = when {
                    city != null -> city.center
                    hasLocationPermission(context) -> {
                        value = HomeDiscovery(loading = true)
                        withTimeoutOrNull(8_000) { currentLocation(context) }?.let { Coordinates(it.latitude, it.longitude) }
                    }
                    else -> null
                }
                if (center != null || city != null) {
                    value = HomeDiscovery(loading = true, center = center)
                    val data = withTimeoutOrNull(18_000) {
                        if (center != null) api.json("v1/discover/nearby", "POST", center.request(radius))
                        else {
                            val page = api.json("v1/venues?city=${android.net.Uri.encode(city!!.name)}&limit=20")
                            JSONObject().put("places", page.getJSONArray("items")).put("events", org.json.JSONArray())
                        }
                    } ?: throw java.io.IOException()
                    value = HomeDiscovery(data = data, center = center)
                } else if (hasLocationPermission(context)) {
                    value = HomeDiscovery(error = "Не удалось определить геопозицию. Выберите город или повторите попытку.")
                }
                awaitCancellation()
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                if (error is ru.krapiva.app.account.ApiFailure && error.status == 401) expired()
                value = HomeDiscovery(center = value.center, error = "Не удалось загрузить места и события. Проверьте соединение.")
                awaitCancellation()
            } finally {
                value = HomeDiscovery()
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun DiscoveryContent(
    state: HomeDiscovery,
    city: DiscoveryCity?,
    radius: Int,
    onMap: (DiscoveryArea?) -> Unit,
    onVenue: (String) -> Unit,
    api: AccountApi, expired: () -> Unit, onCity: (DiscoveryCity) -> Unit,
    onRadius: (Int) -> Unit, locate: () -> Unit, denied: Boolean, retry: () -> Unit,
) {
    // Only the user-selected viewport survives leaving this card, never the device location.
    var viewport by rememberSaveable(city, radius) { mutableStateOf<DoubleArray?>(null) }
    val area = viewport?.let { DiscoveryArea(MapBounds(it[0], it[1], it[2], it[3]), MapCamera(it[4], it[5], it[6])) }
    var attempt by remember { mutableIntStateOf(0) }
    var page by remember(area, attempt) { mutableStateOf<JSONObject?>(null) }
    var pinsPage by remember(area, attempt) { mutableStateOf<JSONObject?>(null) }
    var failed by remember(area, attempt) { mutableStateOf(false) }
    LaunchedEffect(area, attempt) {
        if (area == null) return@LaunchedEffect
        kotlinx.coroutines.delay(400)
        val query = "bbox=${android.net.Uri.encode(area.bounds.query())}"
        try {
            page = api.json("v1/venues?$query&limit=20", cancellableRead = true)
            pinsPage = api.json("v1/venues/map?$query", cancellableRead = true)
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            if (e is ru.krapiva.app.account.ApiFailure && e.status == 401) expired()
            failed = true
        }
    }
    var details by remember { mutableStateOf<JSONObject?>(null) }
    var showList by remember { mutableStateOf<String?>(null) }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Места рядом", style = MaterialTheme.typography.headlineSmall)
        var cities by rememberSaveable { mutableStateOf(false) }
        var radii by rememberSaveable { mutableStateOf(false) }
        var expanded by rememberSaveable { mutableStateOf(true) }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton({ cities = true }) { Text(if (area != null) "Выбрать город" else city?.name ?: "Выбрать город") }
            OutlinedButton({ radii = true }, enabled = city == null || city.center != null) { Text(if (area != null) "Радиус" else "$radius км") }
            FilledTonalButton({ viewport = null; locate() }) { Text("Моя геопозиция") }
        }
        if (cities) FindCityDialog(api, expired, { cities = false }) { name, point ->
            cities = false
            viewport = null
            onCity(DiscoveryCity(name, point))
        }
        if (radii) NearbyRadiusDialog(radius, { radii = false }) { radii = false; viewport = null; onRadius(it) }
        if (denied) Text("Нет разрешения на геопозицию. Можно выбрать город.", color = KraPivaColors.Muted)
        val data = state.data.takeIf { area == null }
        val places = remember(data, page) { (page?.optJSONArray("items") ?: data?.optJSONArray("places"))?.objects().orEmpty() }
        val point = area?.camera?.let { Coordinates(it.latitude, it.longitude) } ?: state.center
        if (!mapConfigured) Text(missingMapKey, color = KraPivaColors.Muted)
        else if (point != null) {
            var mapError by remember(point, expanded) { mutableStateOf<String?>(null) }
            val camera = area?.camera ?: MapCamera(point.latitude, point.longitude, (14 - nearbyRadii.indexOf(radius)).toDouble())
            if (expanded) {
                val pins = remember(places, pinsPage) { pinsPage?.getJSONArray("items")?.objects()
                    ?: places.filter { !it.isNull("latitude") && !it.isNull("longitude") } }
                NativeVenueMap(PlacesState(camera = camera, points = pins),
                    Modifier.fillMaxWidth().height(192.dp), { bounds, position ->
                        if (camera.movedTo(position)) viewport = doubleArrayOf(bounds.west, bounds.south, bounds.east, bounds.north,
                            position.latitude, position.longitude, position.zoom)
                    }, onVenue, { mapError = it }, followTarget = area == null)
                mapError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
            OutlinedButton({ expanded = !expanded }) { Text(if (expanded) "Свернуть карту" else "Показать карту") }
        }
        when {
            area != null && failed && page == null -> TextButton({ attempt++ }) { Text("Не удалось загрузить места · Повторить") }
            area != null && page == null -> LinearProgressIndicator(Modifier.fillMaxWidth())
            area == null && state.loading -> LinearProgressIndicator(Modifier.fillMaxWidth())
            area == null && state.error != null -> {
                Text(state.error, color = MaterialTheme.colorScheme.error)
                OutlinedButton(retry) { Text("Повторить") }
            }
            area == null && data == null -> Text("Выберите город или используйте геопозицию.", color = KraPivaColors.Muted)
            else -> {
                if (failed) TextButton({ attempt++ }) { Text("Не все метки загружены · Повторить") }
                if (pinsPage?.optBoolean("truncated") == true) Text("Показана часть мест. Приблизьте карту.")
                if (places.isEmpty()) Text("В этой области пока нет подтверждённых мест.", color = KraPivaColors.Muted)
                for (place in places.take(2)) {
                    ClubCard(Modifier.fillMaxWidth().clickable(role = Role.Button) { onVenue(place.getString("id")) }) {
                        Text(place.getString("name"), style = MaterialTheme.typography.titleMedium)
                        Text(venueTypeLabel(place.getString("type")) + (place.text("distanceKm")?.let { " · ${DiaryNumbers.average(it)} км" } ?: ""))
                        place.text("address")?.let { Text(it, color = KraPivaColors.Muted) }
                        if (place.optBoolean("testOnly")) Text("Тестовая запись", color = MaterialTheme.colorScheme.error)
                    }
                }
            }
        }
        Button({ onMap(area) }, Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text("Открыть карту") }
        if (data != null) {
            val events = data.getJSONArray("events").objects()
            if (events.isNotEmpty()) Text("События рядом", style = MaterialTheme.typography.titleLarge)
            for (event in events.take(1)) {
                ClubCard(Modifier.fillMaxWidth().clickable(role = Role.Button) { details = event }) {
                    Text(event.getString("title"), style = MaterialTheme.typography.titleMedium)
                    Text(event.getString("venueName"), color = KraPivaColors.Muted)
                    Text(DiaryDates.display(event.getString("startsAt")))
                }
            }
            if (events.size > 1) {
                OutlinedButton({ showList = "events" }, Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
                    Text("Все события рядом")
                }
            }
        }
    }
    showList?.let { key ->
        AlertDialog(
            onDismissRequest = { showList = null },
            title = { Text(if (key == "events") "События рядом" else "Локальные значки") },
            text = {
                LazyColumn(Modifier.heightIn(max = 360.dp)) {
                    items(items = state.data?.optJSONArray(key)?.objects().orEmpty(), key = { it.getString("id") }) { entry ->
                        ListItem(
                            headlineContent = { Text(entry.getString("title")) },
                            supportingContent = { Text(entry.getString("venueName")) },
                            modifier = Modifier.clickable(role = Role.Button) { showList = null; details = entry },
                        )
                    }
                }
            },
            confirmButton = { TextButton({ showList = null }) { Text("Закрыть") } },
        )
    }
    details?.let { entry ->
        DiscoveryDetails(entry, { details = null }, { details = null; onVenue(it) })
    }
}

@Composable
internal fun DiscoveryDetails(entry: JSONObject, onClose: () -> Unit, onVenue: ((String) -> Unit)? = null, api: AccountApi? = null) {
    val context = LocalContext.current
    var calendarError by remember(entry) { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(entry.getString("title")) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                listOfNotNull(entry.text("venueName"), entry.text("address")).takeIf { it.isNotEmpty() }?.let {
                    Text(it.joinToString(" · "))
                }
                entry.text("organizer")?.let { Text("Организатор · $it") }
                entry.text("minimumAge")?.let { Text("Возраст · от $it лет") }
                entry.text("collectionItemName")?.let { Text("Коллекционный предмет · $it") }
                if (api != null) entry.text("imageAssetId")?.let {
                    ClubPhoto(api,it,"Изображение мероприятия",Modifier.fillMaxWidth().heightIn(min = 140.dp))
                }
                Text("Начало · ${DiaryDates.display(entry.getString("startsAt"))}")
                Text("Окончание · ${DiaryDates.display(entry.getString("endsAt"))}")
                Text(entry.getString("description"))
                entry.optJSONArray("badgeTitles")?.strings()?.takeIf { it.isNotEmpty() }?.let {
                    Text("Доступные значки · ${it.joinToString(", ")}")
                }
                if (entry.has("eventId")) {
                    Text("Для получения значка модератор подтверждает посещение.")
                } else {
                    OutlinedButton({
                        val calendar = Intent(Intent.ACTION_INSERT, CalendarContract.Events.CONTENT_URI)
                            .putExtra(CalendarContract.Events.TITLE, entry.getString("title"))
                            .putExtra(CalendarContract.Events.DESCRIPTION, entry.getString("description"))
                            .putExtra(CalendarContract.Events.EVENT_LOCATION,
                                listOfNotNull(entry.text("venueName"), entry.text("city"), entry.text("address"))
                                    .joinToString(", "))
                            .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, Instant.parse(entry.getString("startsAt")).toEpochMilli())
                            .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, Instant.parse(entry.getString("endsAt")).toEpochMilli())
                        try {
                            context.startActivity(calendar)
                            calendarError = false
                        } catch (_: ActivityNotFoundException) {
                            calendarError = true
                        }
                    }, Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text("В календарь") }
                    if (calendarError) Text("Приложение календаря недоступно.", color = MaterialTheme.colorScheme.error)
                }
            }
        },
        confirmButton = {
            if (onVenue != null) TextButton({ onVenue(entry.getString("venueId")) }) { Text("Открыть место") }
            else TextButton(onClose) { Text("Закрыть") }
        },
        dismissButton = { if (onVenue != null) TextButton(onClose) { Text("Закрыть") } },
    )
}
