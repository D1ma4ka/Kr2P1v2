package ru.krapiva.app.home

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.catalog.text
import ru.krapiva.app.designsystem.*
import ru.krapiva.app.diary.DiaryDates
import ru.krapiva.app.diary.DiaryNumbers
import ru.krapiva.app.places.DiscoveryCity
import ru.krapiva.app.places.NearbyPreference

@Composable
fun HomeApp(api: AccountApi, profile: JSONObject, avatar: Bitmap?, onCheckin: () -> Unit,
    onCollection: () -> Unit, onOwnCheckin: (String) -> Unit, onSocial: (String?) -> Unit,
    onFriends: () -> Unit, onProfile: () -> Unit, onSettings: () -> Unit, expired: () -> Unit,
    onScanner: () -> Unit,
    bottomBar: @Composable () -> Unit, providedModel: HomeViewModel? = null,onPlaces: (ru.krapiva.app.places.DiscoveryArea?)->Unit={},onCity: (DiscoveryCity?)->Unit={},
    discoveryCity: DiscoveryCity? = null, onVenue: (String) -> Unit = {}, onSubscriptions: () -> Unit = {}) {
    val model = providedModel ?: viewModel<HomeViewModel>(key = "home-${profile.getString("userId")}",factory = object: ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST") override fun <T: ViewModel> create(modelClass: Class<T>): T = HomeViewModel(api,expired) as T
    })
    val state by model.state.collectAsStateWithLifecycle()
    val owner = LocalLifecycleOwner.current
    DisposableEffect(owner,model) {
        val observer = LifecycleEventObserver { _,event ->
            if (event == Lifecycle.Event.ON_START) model.refresh(forceLatest = false)
            if(event == Lifecycle.Event.ON_STOP) model.hide()
        }
        owner.lifecycle.addObserver(observer)
        onDispose { owner.lifecycle.removeObserver(observer);model.hide() }
    }
    val context = LocalContext.current
    val preference = remember(context) { NearbyPreference(context) }
    val radius = preference.radius
    var discoveryRefresh by remember { mutableIntStateOf(0) }
    val update = LocalUpdateNotice.current
    val refreshUpdate = LocalUpdateRefresh.current
    var denied by remember { mutableStateOf(false) }
    val permission = androidx.activity.compose.rememberLauncherForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.RequestMultiplePermissions()
    ) {
        denied = !ru.krapiva.app.places.hasLocationPermission(context)
        if (!denied) onCity(null)
        discoveryRefresh++
    }
    val locate = {
        if (ru.krapiva.app.places.hasLocationPermission(context)) {
            denied = false
            onCity(null)
            discoveryRefresh++
        } else {
            context.getSharedPreferences("places_intro", android.content.Context.MODE_PRIVATE)
                .edit().putBoolean("asked", true).putBoolean("seen", true).apply()
            permission.launch(arrayOf(android.Manifest.permission.ACCESS_COARSE_LOCATION, android.Manifest.permission.ACCESS_FINE_LOCATION))
        }
        Unit
    }
    val discovery by rememberHomeDiscovery(api, discoveryCity, radius, discoveryRefresh, expired)
    val refresh: () -> Unit = {
        model.refresh()
        discoveryRefresh++
        refreshUpdate()
    }
    KraPivaBackdrop {
        Column(Modifier.safeDrawingPadding()) {
            HomeContent(state,profile,avatar,api,onCheckin,onScanner,onCollection,onOwnCheckin,onSocial,onFriends,onProfile,onSettings,refresh,model::like,
                Modifier.weight(1f), update, onSubscriptions, model::retryLatest, model::retryFeed) {
                DiscoveryContent(discovery, discoveryCity, radius, onPlaces, onVenue, api, expired,
                    { denied = false; onCity(it) }, preference::select, locate, denied, { discoveryRefresh++ })
            }
            bottomBar()
        }
    }
}

@Composable
private fun HomeContent(state: HomeState, profile: JSONObject, avatar: Bitmap?, api: AccountApi,
    onCheckin: () -> Unit,onScanner: () -> Unit,
    onCollection: () -> Unit,onOwnCheckin: (String) -> Unit,onSocial: (String?) -> Unit,
    onFriends: () -> Unit,onProfile: () -> Unit,onSettings: () -> Unit,onRefresh: () -> Unit,onLike: () -> Unit,modifier: Modifier,
    update: UpdateNotice?, onSubscriptions: () -> Unit,
    retryLatest: () -> Unit, retryFeed: () -> Unit, nearby: @Composable () -> Unit) {
    val scroll = rememberLazyListState()
    LazyColumn(modifier.fillMaxWidth().testTag("club-home"),state = scroll,contentPadding = PaddingValues(horizontal = KraPivaSpacing.Medium,vertical = 8.dp),verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item(key = "header") {
            Row(Modifier.fillMaxWidth(),verticalAlignment = Alignment.CenterVertically,horizontalArrangement = Arrangement.SpaceBetween) {
                ClubBrand()
                Row {
                    IconButton(onSettings, Modifier.testTag("home-settings")) {
                        ClubGlyph(ClubIcon.SETTINGS, description = "Настройки")
                    }
                    var menu by remember { mutableStateOf(false) }
                    Box {
                        IconButton({ menu = true }) { ClubGlyph(ClubIcon.MORE, description = "Главное меню") }
                        DropdownMenu(menu, { menu = false }) {
                            DropdownMenuItem(text = { Text("Мои подписки") }, onClick = { menu = false; onSubscriptions() })
                            DropdownMenuItem(text = { Text("Обновить") }, enabled = !state.loading,
                                onClick = { menu = false; onRefresh() })
                        }
                    }
                }
            }
        }
        if (update != null) item { RecommendedUpdateNotice(update) }
        item(key = "welcome") {
            Row(
                Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Avatar(profile.getString("displayName"), avatar, Modifier.size(48.dp).clickable(
                    onClickLabel = "Открыть профиль", onClick = onProfile,
                ))
                val name = profile.text("firstName") ?: profile.getString("displayName")
                Text(
                    "Привет, $name!", Modifier.weight(1f),
                    style = MaterialTheme.typography.titleLarge,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        item(key = "quick-actions") {
            BoxWithConstraints(Modifier.fillMaxWidth()) {
                val sideBySide = maxWidth >= 280.dp && LocalDensity.current.fontScale <= 1.25f
                val scanner: @Composable (Modifier) -> Unit = { modifier ->
                    OutlinedButton(
                        onScanner, modifier.heightIn(min = 48.dp).testTag("home-scanner"),
                        shape = ClubTokens.ControlShape,
                    ) {
                        ClubGlyph(ClubIcon.SCAN, Modifier.size(18.dp), KraPivaColors.Amber)
                        Spacer(Modifier.width(6.dp))
                        Text("Сканер")
                    }
                }
                if (sideBySide) {
                    Row(horizontalArrangement = Arrangement.spacedBy(KraPivaSpacing.Small)) {
                        AmberAction("Чекин", onCheckin, Modifier.weight(1f).testTag("home-new-checkin"))
                        scanner(Modifier.weight(1f))
                    }
                } else {
                    Column(verticalArrangement = Arrangement.spacedBy(KraPivaSpacing.Small)) {
                        AmberAction("Чекин", onCheckin, Modifier.fillMaxWidth().testTag("home-new-checkin"))
                        scanner(Modifier.fillMaxWidth())
                    }
                }
            }
        }
        item(key = "nearby") { nearby() }
        if(state.offline) item { Text("Нет связи · сохранённая копия ваших записей",color = KraPivaColors.Muted,style = MaterialTheme.typography.bodyMedium) }
        state.error?.let { message -> item { StatusCard("Записи недоступны",message,"Повторить",retryLatest) } }
        item(key = "latest") {
            val latest = state.latest
            when {
                state.latestLoading && latest == null -> LoadingCard()
                latest != null -> Column(verticalArrangement = Arrangement.spacedBy(KraPivaSpacing.Small)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        SectionHeading("Последняя запись", Modifier.weight(1f))
                        OutlinedButton(onCollection) { Text("Дневник") }
                    }
                    LatestCard(latest, api, state.offline) { onOwnCheckin(latest.getString("id")) }
                }
                state.error == null -> Text(
                    "Здесь появится твоя последняя запись.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = KraPivaColors.Muted,
                )
            }
        }
        item(key = "friends-title") {
            Row(Modifier.fillMaxWidth(),verticalAlignment = Alignment.CenterVertically,horizontalArrangement = Arrangement.SpaceBetween) {
                SectionHeading("Друзья в ленте",Modifier.weight(1f))
                FilledTonalButton({ onSocial(null) }) { Text("Открыть ленту") }
            }
        }
        item(key = "friends") {
            when {
                state.feedLoading && state.feed == null -> LoadingCard()
                state.socialError != null -> StatusCard("Лента недоступна",state.socialError,"Повторить",retryFeed)
                state.feed != null -> key(state.revision) { FriendCard(state,api,onLike) { onSocial(state.feed.getString("id")) } }
                else -> OutlinedButton(onFriends) { Text("Найти друзей") }
            }
        }

    }
}
@Composable private fun SectionHeading(text: String,modifier: Modifier = Modifier) {
    Text(text,modifier.semantics { heading() },style = MaterialTheme.typography.headlineSmall)
}
@Composable private fun LatestCard(row: JSONObject,api: AccountApi,offline: Boolean,onClick: () -> Unit) {
    ClubCard(Modifier.fillMaxWidth().clickable(onClick = onClick).testTag("home-latest")) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            ClubPhoto(api,row.optJSONArray("mediaIds")?.optString(0)?.takeIf { it.isNotBlank() },row.getString("positionName"),Modifier.width(112.dp).height(150.dp),cacheOwn = true,offline = offline)
            Column(Modifier.weight(1f),verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Text(row.getString("positionName"),style = MaterialTheme.typography.titleMedium,maxLines = 2,overflow = TextOverflow.Ellipsis)
                Text(row.getString("breweryName"),style = MaterialTheme.typography.bodyMedium,color = KraPivaColors.Muted,maxLines = 1,overflow = TextOverflow.Ellipsis)
                row.text("styleName")?.let { Text(it,color = KraPivaColors.Muted,style = MaterialTheme.typography.bodySmall) }
                Rating(row)
                row.text("body")?.takeIf { it.isNotBlank() }?.let { Text(it,style = MaterialTheme.typography.bodyMedium,fontStyle = FontStyle.Italic,maxLines = 2,overflow = TextOverflow.Ellipsis) }
                Text(DiaryDates.display(row.getString("occurredAt")),style = MaterialTheme.typography.bodySmall,color = KraPivaColors.Muted)
            }
        }
    }
}
@Composable private fun FriendCard(state: HomeState,api: AccountApi,onLike: () -> Unit,onDetail: () -> Unit) {
    val row = state.feed ?: return
    ClubCard(Modifier.fillMaxWidth().testTag("home-friend-post")) {
        Row(verticalAlignment = Alignment.CenterVertically,horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            val avatarId = row.text("avatarAssetId")
            if(avatarId != null) ClubPhoto(api,avatarId,"Фото автора",Modifier.size(36.dp).clip(CircleShape))
            else Avatar(row.getString("displayName"),null,Modifier.size(36.dp))
            Column(Modifier.weight(1f)) {
                Text(row.getString("displayName"),style = MaterialTheme.typography.titleMedium)
                Text(DiaryDates.display(row.getString("createdAt")),style = MaterialTheme.typography.bodySmall,color = KraPivaColors.Muted)
            }
            IconButton(onDetail) { ClubGlyph(ClubIcon.CHEVRON,description = "Открыть запись друга") }
        }
        val photo = row.optJSONArray("mediaIds")?.optString(0)?.takeIf { it.isNotBlank() }
        Box(Modifier.fillMaxWidth().height(156.dp).clip(ClubTokens.ControlShape).clickable(onClick = onDetail)) {
            ClubPhoto(api,photo,"Фото в ленте",Modifier.fillMaxSize())
            // Uniform scrim keeps real photo content readable in BOTH themes.
            if(photo != null) Box(Modifier.fillMaxSize().background(androidx.compose.ui.graphics.Brush.horizontalGradient(listOf(androidx.compose.ui.graphics.Color.Black.copy(alpha = .76f),androidx.compose.ui.graphics.Color.Transparent))))
            Column(Modifier.align(Alignment.BottomStart).padding(14.dp),verticalArrangement = Arrangement.spacedBy(4.dp)) {
                val textColor = if(photo != null) androidx.compose.ui.graphics.Color.White else KraPivaColors.Cream
                Text(row.getString("positionName"),color = textColor,style = MaterialTheme.typography.titleMedium,maxLines = 2)
                Text(row.getString("breweryName"),color = textColor,style = MaterialTheme.typography.bodyMedium,maxLines = 1)
                row.text("styleName")?.let { Text(it,color = textColor,style = MaterialTheme.typography.bodySmall) }
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically,horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            TextButton(onLike,enabled = !state.likeBusy,modifier = Modifier.testTag("home-like"),contentPadding = PaddingValues(4.dp)) {
                ClubGlyph(ClubIcon.HEART,color = if(row.optBoolean("liked"))KraPivaColors.Amber else KraPivaColors.Cream,description = if(row.optBoolean("liked"))"Убрать лайк" else "Нравится")
                Spacer(Modifier.width(6.dp));Text(row.optInt("likeCount").toString(),color = KraPivaColors.Cream)
            }
            TextButton(onDetail,contentPadding = PaddingValues(4.dp)) {
                ClubGlyph(ClubIcon.COMMENT,description = "Комментарии");Spacer(Modifier.width(6.dp));Text(row.optInt("commentCount").toString(),color = KraPivaColors.Cream)
            }
            Spacer(Modifier.weight(1f));Rating(row)
        }
    }
}
@Composable private fun Rating(row: JSONObject) {
    if(row.isNull("ratingQuarters")) Text("Без оценки",style = MaterialTheme.typography.bodySmall,color = KraPivaColors.Muted)
    else Row(verticalAlignment = Alignment.CenterVertically,horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        Text("★",color = KraPivaColors.Amber,fontSize = 20.sp)
        Text(DiaryNumbers.rating(row.getInt("ratingQuarters")),style = MaterialTheme.typography.titleMedium)
    }
}
@Composable private fun Avatar(name: String,bitmap: Bitmap?,modifier: Modifier) {
    Box(modifier.clip(CircleShape).background(MaterialTheme.colorScheme.primaryContainer),contentAlignment = Alignment.Center) {
        if(bitmap != null) Image(bitmap.asImageBitmap(),"Фото профиля",Modifier.fillMaxSize(),contentScale = ContentScale.Crop)
        else Text(name.trim().take(1).uppercase(),fontWeight = FontWeight.Bold,color = MaterialTheme.colorScheme.onPrimaryContainer,fontSize = 22.sp)
    }
}
@Composable private fun LoadingCard() {
    ClubCard(Modifier.fillMaxWidth().height(140.dp).semantics { contentDescription = "Загрузка записей" }) {
        Box(Modifier.fillMaxWidth(.65f).height(18.dp).clip(ClubTokens.ControlShape).background(MaterialTheme.colorScheme.surfaceVariant))
        Box(Modifier.fillMaxWidth().height(64.dp).clip(ClubTokens.ControlShape).background(MaterialTheme.colorScheme.surfaceVariant))
        LinearProgressIndicator(Modifier.fillMaxWidth())
    }
}
@Composable private fun StatusCard(title: String,body: String,action: String,onClick: () -> Unit) {
    ClubCard(Modifier.fillMaxWidth()) {
        Text(title,style = MaterialTheme.typography.titleMedium)
        Text(body,style = MaterialTheme.typography.bodyMedium,color = KraPivaColors.Muted)
        TextButton(onClick) { Text(action) }
    }
}
