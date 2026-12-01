package ru.krapiva.app.organizations

import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.account.ApiFailure
import ru.krapiva.app.catalog.text
import ru.krapiva.app.designsystem.*
import ru.krapiva.app.diary.DiaryDates
import ru.krapiva.app.diary.objects

internal enum class OrganizationKind(val wire: String, val title: String) {
    VENUE("venue", "Заведения"), BREWERY("brewery", "Пивоварни")
}

@Composable
internal fun FollowOrganization(api: AccountApi, kind: OrganizationKind, id: String, onUnfollow: () -> Unit = {}) {
    val scope = rememberCoroutineScope()
    val path = "v1/organizations/${kind.wire}/$id/subscription"
    var status by remember(path) { mutableStateOf<JSONObject?>(null) }
    var busy by remember(path) { mutableStateOf(true) }
    var error by remember(path) { mutableStateOf(false) }
    var editing by remember(path) { mutableStateOf(false) }
    var confirmUnfollow by remember(path) { mutableStateOf(false) }
    suspend fun read(method: String = "GET", preferences: JSONObject? = null) {
        busy = true
        error = false
        try {
            status = if (preferences == null) api.json(path, method)
                else api.json("$path/preferences", "PUT", preferences)
            if (method == "DELETE") onUnfollow()
            editing = false
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            error = true
        } finally {
            busy = false
        }
    }
    LaunchedEffect(api, path) { read() }
    if (error) {
        Text(if (status == null) "Подписка недоступна" else "Не удалось изменить подписку",
            color = MaterialTheme.colorScheme.error)
        TextButton({ scope.launch { read() } }, enabled = !busy) { Text("Обновить подписку") }
    }
    val current = status
    if (current == null) {
        if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
        return
    }
    if (current.optBoolean("verifiedOrganization")) Text(
        "✓ Подтверждённая организация",
        color = MaterialTheme.colorScheme.primary,
        style = MaterialTheme.typography.labelLarge,
    )
    val following = current.getBoolean("following")
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        FilledTonalButton({
            if (following) confirmUnfollow = true else scope.launch { read("PUT") }
        }, enabled = !busy) { Text(if (following) "Вы подписаны" else "Подписаться") }
        Text("Подписчики · ${current.getInt("followerCount")}", style = MaterialTheme.typography.bodySmall)
    }
    if (following) TextButton({ editing = true }, enabled = !busy) { Text("Настройки уведомлений") }
    if (confirmUnfollow) AlertDialog(
        onDismissRequest = { confirmUnfollow = false },
        title = { Text("Отписаться?") },
        confirmButton = {
            TextButton({ confirmUnfollow = false; scope.launch { read("DELETE") } }) { Text("Отписаться") }
        },
        dismissButton = { TextButton({ confirmUnfollow = false }) { Text("Отмена") } },
    )
    if (editing) current.optJSONObject("preferences")?.let {
        PreferencesDialog(kind, it, busy, error, { editing = false }) { next ->
            scope.launch { read(preferences = next) }
        }
    }
}

@Composable
private fun PreferencesDialog(
    kind: OrganizationKind, current: JSONObject, busy: Boolean, error: Boolean,
    close: () -> Unit, save: (JSONObject) -> Unit,
) {
    var news by remember { mutableStateOf(current.getBoolean("news")) }
    var events by remember { mutableStateOf(current.getBoolean("events")) }
    var updates by remember { mutableStateOf(current.getBoolean("updates")) }
    AlertDialog(
        onDismissRequest = { if (!busy) close() },
        title = { Text("Уведомления") },
        text = {
            Column {
                NotificationOption(if (kind == OrganizationKind.VENUE) "Новости заведения" else "Новости пивоварни",
                    news, !busy) { news = it }
                NotificationOption("Новые мероприятия", events, !busy) { events = it }
                NotificationOption(if (kind == OrganizationKind.VENUE) "Обновления меню" else "Новые позиции",
                    updates, !busy) { updates = it }
                if (error) Text("Изменения не сохранены. Повторите попытку.", color = MaterialTheme.colorScheme.error)
            }
        },
        confirmButton = {
            TextButton({
                save(JSONObject().put("news", news).put("events", events).put("updates", updates))
            }, enabled = !busy) { Text("Сохранить") }
        },
        dismissButton = { TextButton(close, enabled = !busy) { Text("Отмена") } },
    )
}

@Composable
internal fun NotificationOption(label: String, checked: Boolean, enabled: Boolean, set: (Boolean) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
        Text(label, Modifier.weight(1f))
        Switch(checked, set, enabled = enabled, modifier = Modifier.padding(start = 8.dp)
            .then(Modifier.notificationLabel(label)))
    }
}

private fun Modifier.notificationLabel(label: String): Modifier = this.semantics { contentDescription = label }

@Composable
internal fun SubscriptionsScreen(
    api: AccountApi, back: () -> Unit, openVenue: (String) -> Unit, openBrewery: (String) -> Unit,
    expired: () -> Unit,
) {
    var kind by rememberSaveable { mutableStateOf(OrganizationKind.VENUE) }
    var query by rememberSaveable { mutableStateOf("") }
    var requestedQuery by rememberSaveable { mutableStateOf("") }
    var cursor by rememberSaveable { mutableStateOf<String?>(null) }
    var revision by remember { mutableIntStateOf(0) }
    var next by remember { mutableStateOf<String?>(null) }
    var rows by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var error by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(true) }
    var managing by rememberSaveable { mutableStateOf<String?>(null) }
    LaunchedEffect(api, kind, cursor, requestedQuery, revision) {
        busy = true
        error = false
        rows = emptyList()
        next = null
        try {
            val page = api.json("v1/me/subscriptions?kind=${kind.wire}&q=${Uri.encode(requestedQuery)}" +
                (cursor?.let { "&cursor=${Uri.encode(it)}" } ?: ""))
            rows = page.getJSONArray("items").objects()
            next = page.text("nextCursor")
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            error = true
            if (e is ApiFailure && e.status == 401) expired()
        } finally {
            busy = false
        }
    }
    BackHandler(onBack = back)
    KraPivaBackdrop {
        LazyColumn(Modifier.fillMaxSize().safeDrawingPadding().imePadding(),
            contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item {
                TextButton(back) { Text("Назад") }
                Text("Мои подписки", style = MaterialTheme.typography.headlineMedium)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (category in OrganizationKind.entries) FilterChip(kind == category, {
                        kind = category
                        managing = null
                        cursor = null
                    }, label = { Text(category.title) })
                }
                OutlinedTextField(query, { query = it.take(120) }, singleLine = true,
                    label = { Text("Поиск по подпискам") }, modifier = Modifier.fillMaxWidth())
                TextButton({ cursor = null; requestedQuery = query.trim(); revision++ }) { Text("Найти") }
                if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                if (error) {
                    Text("Подписки не загрузились", color = MaterialTheme.colorScheme.error)
                    TextButton({ revision++ }) { Text("Повторить") }
                }
                if (!busy && !error && rows.isEmpty()) Text(if (requestedQuery.isEmpty())
                    "В этой категории пока нет подписок." else "Ничего не найдено.")
            }
            items(rows, key = { it.getString("id") }) { row ->
                val id = row.getString("id")
                ClubCard(Modifier.fillMaxWidth()) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        val asset = row.text("imageAssetId")
                        if (asset == null) ClubGlyph(ClubIcon.BOTTLE, Modifier.size(44.dp))
                        else ClubPhoto(api, asset, "Фото организации", Modifier.size(52.dp))
                        Column {
                            Text(row.getString("name"), style = MaterialTheme.typography.titleMedium)
                            val type = when (row.getString("type")) {
                                "bar" -> "Бар"
                                "beer_shop" -> "Пивной магазин"
                                else -> "Пивоварня"
                            }
                            Text(listOfNotNull(row.text("city"), type).joinToString(" · "))
                        }
                    }
                    row.text("description")?.let { Text(it, maxLines = 3) }
                    TextButton({ if (kind == OrganizationKind.VENUE) openVenue(id) else openBrewery(id) }) {
                        Text("Открыть карточку")
                    }
                    if (managing == id) FollowOrganization(api, kind, id) {
                        managing = null
                        cursor = null
                        revision++
                    } else TextButton({ managing = id }) { Text("Управлять подпиской") }
                }
            }
            next?.let { page -> item { TextButton({ managing = null; cursor = page }) { Text("Следующая страница") } } }
        }
    }
}

@Composable
internal fun OrganizationPublication(
    api: AccountApi,
    row: JSONObject,
    openVenue: (String) -> Unit,
    openPosition: (String) -> Unit,
    expired: () -> Unit = {},
    openBrewery: ((String) -> Unit)? = null,
) {
    val type = row.getString("type")
    val label = when (type) {
        "event" -> "Мероприятие"
        "menu", "menu_update" -> "Обновление меню"
        "news" -> "Новость"
        "position_update" -> "Обновление ассортимента"
        else -> "Новая позиция"
    }
    val businessPost = type in setOf("news", "position_update", "menu_update")
    ClubCard(Modifier.fillMaxWidth()) {
        val organization = row.getString("organizationName")
        if (row.optBoolean("verifiedOrganization")) {
            Surface(color = MaterialTheme.colorScheme.primaryContainer, shape = ClubTokens.ControlShape) {
                Text("✓ $organization", modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                    color = MaterialTheme.colorScheme.onPrimaryContainer, style = MaterialTheme.typography.labelLarge)
            }
            Text(label, color = KraPivaColors.Muted)
        } else {
            Text("$organization · $label", color = KraPivaColors.Muted)
        }
        Text(row.getString("title"), style = MaterialTheme.typography.titleMedium)
        row.text("imageAssetId")?.let { id ->
            ClubPhoto(api, id, "Фотография публикации", Modifier.fillMaxWidth().height(180.dp))
        }
        row.text("startsAt")?.let { Text(DiaryDates.display(it)) }
        row.text("description")?.let { Text(it, maxLines = if (businessPost) 18 else 4) }
        when {
            type == "position" -> TextButton({ openPosition(row.getString("id")) }) { Text("Открыть позицию") }
            row.getString("kind") == "venue" ->
                TextButton({ openVenue(row.getString("organizationId")) }) { Text("Открыть заведение") }
            openBrewery != null ->
                TextButton({ openBrewery(row.getString("organizationId")) }) { Text("Открыть пивоварню") }
        }
        if (businessPost) BusinessDiscussion(api, row.getString("id"), expired)
    }
}

@Composable
internal fun OrganizationNotifications(api: AccountApi, openVenue: (String) -> Unit, openPosition: (String) -> Unit) {
    val scope = rememberCoroutineScope()
    val settings = "v1/me/organization-notification-settings"
    var enabled by remember(api) { mutableStateOf<Boolean?>(null) }
    var busy by remember(api) { mutableStateOf(true) }
    var error by remember(api) { mutableStateOf(false) }
    var rows by remember(api) { mutableStateOf<List<JSONObject>>(emptyList()) }
    suspend fun refresh(value: Boolean? = null) {
        busy = true
        error = false
        try {
            enabled = if (value == null) api.json(settings).getBoolean("enabled")
                else api.json(settings, "PUT", JSONObject().put("enabled", value)).getBoolean("enabled")
            rows = if (enabled == true) api.json("v1/me/organization-notifications")
                .getJSONArray("items").objects() else emptyList()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            rows = emptyList()
            error = true
        } finally {
            busy = false
        }
    }
    LaunchedEffect(api) { refresh() }
    Text("Подписки", style = MaterialTheme.typography.titleLarge)
    enabled?.let { current ->
        NotificationOption("Уведомления от организаций", current, !busy) { scope.launch { refresh(it) } }
    }
    if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
    if (error) Text("Уведомления о подписках не загрузились", color = MaterialTheme.colorScheme.error)
    if (enabled == true || error) TextButton({ scope.launch { refresh() } }, enabled = !busy) {
        Text(if (error) "Повторить" else "Обновить подписки")
    }
    if (enabled == true && !busy && !error && rows.isEmpty()) Text("Пока нет новых публикаций.")
    rows.forEach { OrganizationPublication(api, it, openVenue, openPosition) }
}
