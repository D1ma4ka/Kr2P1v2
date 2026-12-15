package ru.krapiva.app.social

import android.graphics.BitmapFactory
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.ui.platform.testTag
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.dp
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
import ru.krapiva.app.account.ProfileLinks
import ru.krapiva.app.catalog.text
import ru.krapiva.app.designsystem.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.text.font.FontStyle
import ru.krapiva.app.diary.*

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SocialApp(api: AccountApi,userId: String,onHome: () -> Unit,onProfile: () -> Unit,onPosition: (String) -> Unit,expired: () -> Unit,initialTarget: String? = null,request: Int = 0,providedModel: SocialViewModel? = null, initialPage: SocialPage = SocialPage.FEED, bottomBar: @Composable () -> Unit = {},onSettings: () -> Unit = onProfile,onVenue: (String)->Unit={}, onInviteFriends: (() -> Unit)? = null, onBrewery: ((String) -> Unit)? = null, feedTab: Boolean = false, onExitEntry: (() -> Unit)? = null) {
    val model = providedModel ?: viewModel<SocialViewModel>(key = if (feedTab) "feed-$userId" else "social-$userId",factory = object: ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST") override fun <T: ViewModel> create(modelClass: Class<T>): T = SocialViewModel(api,expired) as T
    })
    val state by model.state.collectAsStateWithLifecycle()
    val owner = LocalLifecycleOwner.current
    val savedLists = rememberSaveableStateHolder()
    val allFeedScroll = rememberLazyListState()
    val friendsFeedScroll = rememberLazyListState()
    val subscriptionsFeedScroll = rememberLazyListState()
    val breweriesFeedScroll = rememberLazyListState()
    val feedScroll = when (state.feedScope) {
        FeedScope.ALL -> allFeedScroll
        FeedScope.FRIENDS -> friendsFeedScroll
        FeedScope.SUBSCRIPTIONS -> subscriptionsFeedScroll
        FeedScope.BREWERIES -> breweriesFeedScroll
    }
    var returnIndex by rememberSaveable { mutableIntStateOf(-1) }
    var returnOffset by rememberSaveable { mutableIntStateOf(0) }
    var returningToFeed by rememberSaveable { mutableStateOf(false) }
    fun openSocialDetail(page: SocialPage, target: String) {
        if (state.page == SocialPage.FEED) {
            returnIndex = feedScroll.firstVisibleItemIndex
            returnOffset = feedScroll.firstVisibleItemScrollOffset
        }
        model.open(page, target)
    }
    LaunchedEffect(state.page, state.busy, returningToFeed) {
        if (returningToFeed && state.page == SocialPage.FEED && !state.busy) {
            if (state.items.isNotEmpty()) feedScroll.scrollToItem(returnIndex, returnOffset)
            returnIndex = -1
            returningToFeed = false
        }
    }
    LaunchedEffect(model, request) { model.entry(request, initialTarget, initialPage) }
    DisposableEffect(owner,model) {
        var catchUp = owner.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_STOP) model.hide()
            if (event == Lifecycle.Event.ON_START) {
                if (!catchUp) model.restore()
                catchUp = false
            }
        }
        owner.lifecycle.addObserver(observer)
        onDispose { owner.lifecycle.removeObserver(observer);model.hide() }
    }
    val back = {
        if (model.back()) {
            returningToFeed = returnIndex >= 0 && model.state.value.page == SocialPage.FEED
        } else when {
            state.page in setOf(SocialPage.SEARCH, SocialPage.REQUESTS) && initialPage == SocialPage.FRIENDS -> model.open(SocialPage.FRIENDS)
            onExitEntry != null -> onExitEntry()
            state.page == SocialPage.FEED -> onHome()
            state.page == SocialPage.TASTE -> model.leaveTaste()
            else -> model.open(SocialPage.FEED)
        }
    }
    BackHandler(onBack = back)
    var remove by remember { mutableStateOf<Pair<String,Boolean>?>(null) }
    var blockTarget by remember(userId) { mutableStateOf<String?>(null) }
    KraPivaBackdrop {
        Column(Modifier.safeDrawingPadding().imePadding()) {
            val friendsPages = listOf(SocialPage.FRIENDS to "Друзья", SocialPage.REQUESTS to "Заявки", SocialPage.SEARCH to "Поиск")
            Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                if (state.page != SocialPage.FEED) TextButton(back) { Text("Назад") }
                val title = when (state.page) {
                    SocialPage.FEED -> "Лента KraPiva"
                    SocialPage.FRIENDS -> "Мои друзья"
                    SocialPage.REQUESTS -> "Заявки в друзья"
                    SocialPage.SEARCH -> "Найти друзей"
                    SocialPage.BLOCKS -> "Заблокированные пользователи"
                    SocialPage.PROFILE -> "Профиль пользователя"
                    SocialPage.DETAIL -> "Обсуждение чекина"
                    SocialPage.TASTE -> "Наши вкусы"
                }
                Text(title, Modifier.weight(1f).semantics { heading() }, style = MaterialTheme.typography.titleLarge)
                if (state.page == SocialPage.FEED) IconButton(onSettings) {
                    ClubGlyph(ClubIcon.SETTINGS, description = "Настройки")
                }
                if (state.page != SocialPage.TASTE) IconButton({ model.refresh() }, enabled = !state.busy) {
                    ClubGlyph(ClubIcon.REFRESH, description = "Обновить")
                }
            }
            if (friendsPages.any { it.first == state.page }) {
                Row(Modifier.fillMaxWidth().testTag("social-filters").horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for ((page, label) in friendsPages) FilterChip(state.page == page, { model.open(page) },
                        label = { Text(label) }, enabled = !state.busy || state.page == SocialPage.SEARCH)
                }
            }
            if (state.page == SocialPage.SEARCH) {
                OutlinedTextField(state.query, model::query, label = { Text("Имя пользователя") },
                    placeholder = { Text("Имя или @ник") }, singleLine = true,
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp).testTag("friend-query"))
            }
            if (state.busy && state.page != SocialPage.FEED) LinearProgressIndicator(Modifier.fillMaxWidth())
            val list: @Composable () -> Unit = {
                if (state.page == SocialPage.SEARCH || !state.busy || state.data != null || state.items.isNotEmpty()) {
                    savedLists.SaveableStateProvider("${state.page.name}:${state.target.orEmpty()}:${state.feedScope.name}") {
            val scroll = if (state.page == SocialPage.FEED) feedScroll else rememberLazyListState()
            LazyColumn(Modifier.fillMaxSize().testTag("social-content"), state = scroll,
                contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                if (state.page == SocialPage.BLOCKS) item {
                    Text("Вы не видите профили, записи и комментарии друг друга. Разблокировка не восстановит дружбу.")
                }
                state.error?.let { error -> item {
                    Text(error,color = MaterialTheme.colorScheme.error,modifier = Modifier.semantics { liveRegion = LiveRegionMode.Assertive })
                    ru.krapiva.app.support.FeedbackEntry(api)
                } }
                if (state.page == SocialPage.TASTE) item {
                    TextButton(model::leaveTaste) { Text("К профилю друга") }
                    if (!state.busy && state.error == null) TasteDetails(state.taste, state.tasteError)
                }
                if (state.page == SocialPage.FEED) item {
                    ru.krapiva.app.experience.TrainingHint("feed", "Фильтры над лентой показывают записи друзей, публикации подписок или оба вида.")
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        for (scope in FeedScope.entries) FilterChip(state.feedScope == scope,
                            { model.selectFeed(scope) }, enabled = !state.busy, label = { Text(scope.label) })
                    }
                }
                if (state.page == SocialPage.FRIENDS && onInviteFriends != null) item {
                    FilledTonalButton(onInviteFriends, Modifier.heightIn(min = 48.dp), enabled = !state.busy) { Text("Пригласить друзей") }
                }
                if (state.page == SocialPage.SEARCH && state.query.trim().removePrefix("@").isBlank()) item {
                    Text("Возможно, вы знакомы", style = MaterialTheme.typography.titleMedium)
                    TextButton(onProfile) { Text("Как меня найти? Видимость в профиле") }
                }
                if(state.page == SocialPage.PROFILE) state.data?.let { p -> item {
                    key(state.revision) {
                        p.text("coverAssetId")?.let { SocialPhoto(api,it,"Обложка пользователя",true) }
                        p.text("avatarAssetId")?.let { SocialPhoto(api,it,"Аватар пользователя") }
                    }
                    key(state.revision) {ru.krapiva.app.badges.PinnedBadges(api,p.getString("userId"))}
                    if(p.text("profileVisibility")=="public")ru.krapiva.app.moderation.ReportAction(api,"user",p.getString("userId"),expired)
                    Text(p.getString("displayName") + (p.text("handle")?.let {" · @$it"} ?: ""),style = MaterialTheme.typography.headlineSmall)
                    Text(listOfNotNull(p.text("firstName"),p.text("lastName"),p.text("city"),p.text("country")).joinToString(" · "))
                    p.text("bio")?.let { Text(it) };p.text("gender")?.let { Text(it) }
                    ProfileLinks(p)
                    if (p.getString("userId") != userId) TextButton(
                        { blockTarget = p.getString("userId") }, enabled = !state.busy
                    ) { Text("Заблокировать пользователя") }
                    state.statistics?.let { stats -> DiaryCard {
                        Text("Доступные чекины: ${stats.getInt("totalCheckins")}")
                        Text("Уникальных позиций: ${stats.getInt("uniquePositions")}")
                        Text("Средняя оценка: ${DiaryNumbers.average(stats.text("averageRating"))}")
                        Text("Только записи, доступные вам",color = KraPivaColors.Muted)
                    } }
                    if(p.getString("userId") != userId) state.relationship?.let { rel -> when {
                        rel.getBoolean("friends") -> TextButton({ remove = p.getString("userId") to true },enabled = !state.busy) { Text("Удалить из друзей") }
                        rel.text("incomingId") != null -> { DiaryButton("Принять заявку",!state.busy) { model.decide(rel.getString("incomingId"),"accepted") };TextButton({ model.decide(rel.getString("incomingId"),"rejected") },enabled = !state.busy) { Text("Отклонить заявку") } }
                        rel.text("outgoingId") != null -> TextButton({ model.decide(rel.getString("outgoingId"),"cancelled") },enabled = !state.busy) { Text("Отменить заявку") }
                        else -> DiaryButton("Добавить в друзья",!state.busy,model::invite)
                    } }
                } }
                if (state.page == SocialPage.PROFILE && (state.taste != null || state.tasteError)) item {
                    TasteSummary(state.taste, state.tasteError, enabled = !state.busy) {
                        model.open(SocialPage.TASTE, state.target)
                    }
                }
                if(state.page == SocialPage.DETAIL) state.data?.let { row -> item {
                    val reportPhotos = row.text("visibility") == "public" && row.getString("userId") != userId
                    SocialCheckin(row,api,state.revision,!state.busy,{ model.open(SocialPage.PROFILE,row.getString("userId")) },null,
                        { model.react(row.getString("id"), it) }, openCompanion = { model.open(SocialPage.PROFILE, it) },
                        reportPhoto = { photoId ->
                            if(reportPhotos) ru.krapiva.app.moderation.ReportAction(api,"photo",photoId,expired,"Пожаловаться на фото")
                        })
                    if(row.text("venueId")!=null)TextButton({onVenue(row.getString("venueId"))}){Text("Открыть место")}
                    if(row.text("visibility")=="public")ru.krapiva.app.moderation.ReportAction(api,"checkin",row.getString("id"),expired)
                    TextButton({ onPosition(row.getString("positionId")) },enabled = !state.busy) { Text("Открыть позицию") }
                    Text("Комментарии: ${row.getInt("commentCount")}",style = MaterialTheme.typography.titleLarge)
                } }
                // Keep an uncertain comment's UUID and exact text for a safe retry.
                if(state.page == SocialPage.DETAIL) item {
                    OutlinedTextField(state.comment,model::comment,label = { Text("Ваш комментарий") },enabled = !state.busy && !state.pendingComment,modifier = Modifier.fillMaxWidth(),maxLines = 6)
                    DiaryButton(if(state.pendingComment)"Повторить отправку" else "Отправить комментарий",!state.busy && state.comment.isNotBlank(),model::sendComment)
                }
                if(state.page != SocialPage.TASTE && state.items.isEmpty() && !state.busy && state.error == null) item { Text(when(state.page) { SocialPage.FEED -> if (state.feedScope == FeedScope.SUBSCRIPTIONS) "Здесь появятся публикации организаций, на которые вы подписаны." else "В ленте пока пусто.";SocialPage.BLOCKS -> "Вы никого не заблокировали";SocialPage.REQUESTS -> "Нет ожидающих заявок";SocialPage.FRIENDS -> "Друзей пока нет";SocialPage.DETAIL -> "Комментариев пока нет";SocialPage.SEARCH -> when (state.query.trim().removePrefix("@").trim().length) {
                    0 -> "Пока нет рекомендаций. Попробуйте найти друга по нику."
                    1 -> "Введите хотя бы два символа."
                    else -> "Никого не нашли. Проверьте имя или попросите друга открыть профиль для поиска."
                };else -> "Нет доступных записей" },color = KraPivaColors.Muted) }
                items(state.items,key = { it.optString("type") + ":" + it.optString("id",it.optString("userId")) }) { item ->
                    when(state.page) {
                        SocialPage.FEED,SocialPage.PROFILE -> if (item.has("organizationId")) {
                            ru.krapiva.app.organizations.OrganizationPublication(api, item, onVenue, onPosition, expired, onBrewery)
                        } else SocialCheckin(item,api,state.revision,!state.busy,{ openSocialDetail(SocialPage.PROFILE,item.getString("userId")) },{ openSocialDetail(SocialPage.DETAIL,item.getString("id")) },{ model.react(item.getString("id"), it) }, { openSocialDetail(SocialPage.PROFILE, it) })
                        SocialPage.DETAIL -> DiaryCard {
                            Text(item.getString("displayName") + (item.text("handle")?.let {" · @$it"} ?: ""),style = MaterialTheme.typography.titleMedium)
                            if(state.data?.text("visibility")=="public")ru.krapiva.app.moderation.ReportAction(api,"comment",item.getString("id"),expired)
                            Text(item.getString("body"));Text(DiaryDates.display(item.getString("createdAt")),color = KraPivaColors.Muted)
                            if (item.getString("userId") != userId) TextButton(
                                { blockTarget = item.getString("userId") }, enabled = !state.busy
                            ) { Text("Заблокировать автора") }
                            if(item.getString("userId") == userId) TextButton({ remove = item.getString("id") to false },enabled = !state.busy) { Text("Удалить комментарий") }
                        }
                        SocialPage.SEARCH -> PersonCard(item, model, !state.busy)
                        SocialPage.BLOCKS -> DiaryCard {
                            Text(item.getString("displayName") + (item.text("handle")?.let { " · @$it" } ?: ""))
                            TextButton({ model.setBlock(item.getString("userId"), false) }, enabled = !state.busy) {
                                Text("Разблокировать")
                            }
                        }
                        else -> DiaryCard {
                            Text(item.getString("displayName") + (item.text("handle")?.let {" · @$it"} ?: ""),style = MaterialTheme.typography.titleLarge)
                            TextButton({ model.open(SocialPage.PROFILE,item.getString("userId")) },enabled = !state.busy) { Text("Открыть профиль") }
                            if(state.page == SocialPage.FRIENDS) TextButton({ remove = item.getString("userId") to true },enabled = !state.busy) { Text("Удалить из друзей") }
                            if(state.page == SocialPage.REQUESTS) {
                                TextButton({ blockTarget = item.getString("userId") }, enabled = !state.busy) { Text("Заблокировать пользователя") }
                                if(item.getString("toUserId") == userId) { DiaryButton("Принять",!state.busy) { model.decide(item.getString("id"),"accepted") };TextButton({ model.decide(item.getString("id"),"rejected") },enabled = !state.busy) { Text("Отклонить") } }
                                else { Text("Ожидает ответа",color = KraPivaColors.Muted);TextButton({ model.decide(item.getString("id"),"cancelled") },enabled = !state.busy) { Text("Отменить заявку") } }
                            }
                        }
                    }
                }
                if(state.next != null) item { DiaryButton("Следующая страница",!state.busy) { model.refresh(true) } }
            }
                    }
                }
            }
            if (state.page == SocialPage.FEED) {
                PullToRefreshBox(state.busy, { model.refresh() }, Modifier.weight(1f).fillMaxWidth()) { list() }
            } else {
                Box(Modifier.weight(1f).fillMaxWidth()) { list() }
            }
            bottomBar()
        }
    }
    blockTarget?.let { target ->
        AlertDialog(
            onDismissRequest = { blockTarget = null },
            title = { Text("Заблокировать пользователя?") },
            text = { Text("Вы перестанете видеть профили, записи и комментарии друг друга. Дружба и ожидающие заявки будут отменены.") },
            confirmButton = { TextButton({ blockTarget = null; model.setBlock(target, true) }) { Text("Заблокировать") } },
            dismissButton = { TextButton({ blockTarget = null }) { Text("Отмена") } }
        )
    }
    remove?.let { (id,friend) -> AlertDialog(containerColor = KraPivaColors.Surface,onDismissRequest = { remove = null },title = { Text(if(friend)"Удалить из друзей?" else "Удалить комментарий?") },text = { Text(if(friend)"Доступ к записям для друзей прекратится. Для новой дружбы потребуется заявка." else "Комментарий исчезнет из обсуждения.") },confirmButton = { TextButton({ remove = null;if(friend)model.removeFriend(id)else model.removeComment(id) }) { Text("Удалить") } },dismissButton = { TextButton({ remove = null }) { Text("Отмена") } }) }
}
@Composable private fun SocialCheckin(row: JSONObject,api: AccountApi,revision: Int,enabled: Boolean,onUser: () -> Unit,onDetail: (() -> Unit)?,onReact: (String?) -> Unit, openCompanion: (String) -> Unit,
    reportPhoto: @Composable (String) -> Unit = {},
) {
    val preview = row.optJSONObject("commentPreview")
    ClubCard(Modifier.fillMaxWidth()) {
        Row(verticalAlignment = Alignment.CenterVertically,horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            val avatar = row.text("avatarAssetId")
            if(avatar != null) ClubPhoto(api,avatar,"Аватар автора",Modifier.size(40.dp).clip(CircleShape).clickable(enabled = enabled,onClick = onUser))
            else IconButton(onUser,enabled = enabled) {ClubGlyph(ClubIcon.PERSON)}
            Column(Modifier.weight(1f)) {
                TextButton(onUser,enabled = enabled,contentPadding = PaddingValues(0.dp)) { Text(row.getString("displayName") + (row.text("handle")?.let {" · @$it"} ?: ""),style = MaterialTheme.typography.titleMedium,color = KraPivaColors.Cream) }
                Text(DiaryDates.display(row.getString("createdAt")),color = KraPivaColors.Muted,style = MaterialTheme.typography.bodySmall)
            }
            if(onDetail != null) IconButton(onDetail,enabled = enabled) {ClubGlyph(ClubIcon.MORE,description = "Открыть обсуждение")}
        }
        Row(Modifier.fillMaxWidth(),verticalAlignment = Alignment.CenterVertically,horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Column(Modifier.weight(1f)) {
                Text(row.getString("positionName"),style = MaterialTheme.typography.titleLarge)
                Text(listOfNotNull(row.text("breweryName"),row.text("styleName")).joinToString(" · "),color = KraPivaColors.Muted)
            }
            Text(if(row.isNull("ratingQuarters")) "Без оценки" else "★ ${DiaryNumbers.rating(row.getInt("ratingQuarters"))}",color = KraPivaColors.Amber)
        }
        key(row.getString("id"),revision) {
            val photos=row.getJSONArray("mediaIds").strings()
            if(photos.isEmpty()) ClubPhoto(api,null,"Без фотографии",Modifier.fillMaxWidth().height(140.dp))
            else for(id in if(onDetail == null) photos else photos.take(1)) key(id) {
                SocialPhoto(api,id,"Фото в ленте")
                reportPhoto(id)
            }
            if(onDetail != null && photos.size>1) TextButton(onDetail,enabled = enabled) {Text("Все фото (${photos.size})")}
        }
        row.text("body")?.let {Text(it,fontStyle = FontStyle.Italic)}
        CheckinCompanions(api, row, enabled, openCompanion)
        CheckinReactions(row, api, enabled, onReact, openCompanion)
        if(onDetail != null) {
            Row(Modifier.fillMaxWidth(),verticalAlignment = Alignment.CenterVertically) {
                TextButton(onDetail,enabled = enabled) {ClubGlyph(ClubIcon.COMMENT,description = "Комментарии");Spacer(Modifier.width(6.dp));Text(row.getInt("commentCount").toString())}
                Spacer(Modifier.weight(1f))
                ru.krapiva.app.catalog.WishlistMark(api,row.getString("positionId"),false)
            }
            preview?.let {comment -> HorizontalDivider(color = KraPivaColors.Border);Text(comment.getString("displayName") + (comment.text("handle")?.let {" · @$it"} ?: ""),style = MaterialTheme.typography.titleMedium);Text(comment.getString("body"),maxLines = 2)}
            TextButton(onDetail,enabled = enabled) {Text("Обсуждение · ${row.getInt("commentCount")}")}
        }
    }
}
@Composable private fun SocialPhoto(api: AccountApi,id: String,label: String,cover: Boolean = false) {
    var full by remember(id) { mutableStateOf(false) }
    ClubPhoto(api, id, label, Modifier.fillMaxWidth().height(if (cover) 160.dp else 220.dp)
        .clickable(onClickLabel = "Открыть фото") { full = true })
    if (!full) return

    var failed by remember(id) { mutableStateOf(false) }
    val bitmap by produceState<android.graphics.Bitmap?>(null, api, id) {
        try {
            val bytes = api.bytes("v1/media/$id")
            value = withContext(Dispatchers.IO) { BitmapFactory.decodeByteArray(bytes, 0, bytes.size) }
            failed = value == null
        } catch (error: Exception) {
            if (error is CancellationException) throw error
            failed = true
        }
    }
    AlertDialog(
        containerColor = KraPivaColors.Surface,
        onDismissRequest = { full = false },
        text = {
            val photo = bitmap
            if (photo != null) {
                Image(photo.asImageBitmap(), "Просмотр фото", Modifier.fillMaxWidth().heightIn(max = 420.dp), contentScale = ContentScale.Fit)
            } else {
                Text(if (failed) "Фото недоступно. Обновите страницу." else "Загрузка фото…")
            }
        },
        confirmButton = { TextButton({ full = false }) { Text("Закрыть") } },
    )
}

@Composable
private fun PersonCard(person: JSONObject, model: SocialViewModel, enabled: Boolean) {
    val id = person.getString("userId")
    val incoming = person.text("incomingId")
    val outgoing = person.text("outgoingId")
    ClubCard(Modifier.fillMaxWidth().clickable(enabled = enabled, onClickLabel = "Открыть профиль") {
        model.open(SocialPage.PROFILE, id)
    }) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            CompanionAvatar(model.api, person, Modifier.size(48.dp))
            Column(Modifier.weight(1f)) {
                Text(person.getString("displayName"), style = MaterialTheme.typography.titleMedium)
                person.text("handle")?.let { Text("@$it", color = KraPivaColors.Muted) }
                val mutual = person.optInt("mutualFriends")
                if (mutual > 0) Text("Общих друзей · $mutual", style = MaterialTheme.typography.bodySmall)
            }
        }
        when {
            person.optBoolean("friends") -> Text("В друзьях", color = KraPivaColors.Muted)
            incoming != null -> DiaryButton("Принять заявку", enabled) { model.decide(incoming, "accepted") }
            outgoing != null -> {
                Text("Заявка отправлена", color = KraPivaColors.Muted)
                TextButton({ model.decide(outgoing, "cancelled") }, enabled = enabled) { Text("Отменить заявку") }
            }
            else -> DiaryButton("Добавить в друзья", enabled) { model.invite(id) }
        }
    }
}
