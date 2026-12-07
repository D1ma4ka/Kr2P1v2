package ru.krapiva.app.badges

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.account.ApiFailure
import ru.krapiva.app.catalog.text
import ru.krapiva.app.diary.objects
import ru.krapiva.app.designsystem.*
import ru.krapiva.app.diary.DiaryDates
import ru.krapiva.app.offline.*

@Composable fun BadgesApp(api: AccountApi,onBack: ()->Unit,expired: ()->Unit,handle: String? = null,bottomBar: @Composable ()->Unit) {
    var items by remember {mutableStateOf<List<JSONObject>>(emptyList())}
    var busy by remember {mutableStateOf(false)};var error by remember {mutableStateOf<String?>(null)}
    var offline by remember {mutableStateOf(false)}
    var category by rememberSaveable {mutableStateOf("Все категории")}
    var tab by rememberSaveable {mutableStateOf("all")};val scope=rememberCoroutineScope()
    val owner=LocalLifecycleOwner.current
    suspend fun load(ids: List<String>?=null) {
        busy=true;error=null
        val requestOwner=api.ownerId()
        try {
            val response=if(ids==null) {
                val cached=api.catalogGet("v1/me/badges");offline=cached.second;cached.first
            } else {
                val confirmed=api.json("v1/me/badge-pins","PUT",JSONObject().put("ids",JSONArray(ids)))
                api.rememberBadges(requestOwner,confirmed);offline=false;confirmed
            }
            val received=response.getJSONArray("items").objects()
            if(api.ownerId()==requestOwner && owner.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED))items=received
        }
        catch(e: Exception) {if(e is CancellationException)throw e;if(e is ApiFailure&&e.status==401)expired();error=if(e is ApiFailure)e.message else "Достижения недоступны. Повторите запрос."}
        finally {busy=false}
    }
    LaunchedEffect(owner) {owner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {try {load();awaitCancellation()}finally {items=emptyList()}}}
    BackHandler(onBack=onBack)
    val pinned = items.filter {it.text("pinSlot")!=null}.sortedBy {it.getInt("pinSlot")}
    val pins = pinned.map { it.getString("id") }
    var sharedBadge by remember(api.ownerId()) { mutableStateOf<JSONObject?>(null) }
    var replacement by rememberSaveable { mutableStateOf<String?>(null) }
    replacement?.let { id ->
        AlertDialog(
            onDismissRequest = { replacement = null },
            title = { Text("Какой значок заменить?") },
            text = {
                Column {
                    pinned.forEachIndexed { slot, badge ->
                        TextButton(
                            {
                                replacement = null
                                scope.launch { load(pins.toMutableList().apply { set(slot, id) }) }
                            },
                            Modifier.fillMaxWidth().heightIn(min = 48.dp),
                            enabled = !busy && !offline,
                        ) { Text("${slot + 1}. ${badge.getString("title")}") }
                    }
                }
            },
            confirmButton = { TextButton({ replacement = null }) { Text("Отмена") } },
        )
    }
    val shareOwner = api.ownerId()
    val badgeForExport = sharedBadge
    if (shareOwner != null && badgeForExport != null) {
        val card = ShareCard(
            ShareCardKind.ACHIEVEMENT, badgeForExport.getString("title"),
            lines = listOfNotNull(
                CardLine(badgeForExport.getString("description")),
                badgeForExport.text("earnedAt")?.let { CardLine(DiaryDates.display(it), CardDetail.DATE) },
                handle?.let { CardLine("@$it", CardDetail.IDENTITY) },
            ),
        )
        SharePreview(api, shareOwner, card) { sharedBadge = null }
    }
    KraPivaBackdrop {Column(Modifier.safeDrawingPadding()) {
        Row {TextButton(onBack){Text("Назад")};Text("Достижения",style=MaterialTheme.typography.titleLarge,modifier=Modifier.padding(12.dp))}
        if(busy)LinearProgressIndicator(Modifier.fillMaxWidth())
        LazyColumn(Modifier.weight(1f).testTag("badges-list"),contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
            item {Text("Закреплено ${pins.size} из 3. Порядок виден в профиле.")
                Text("Если скрыть или удалить чекин, связанный с ним значок может исчезнуть.",style=MaterialTheme.typography.bodySmall,color=KraPivaColors.Muted)
                Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)) {for((value,label) in listOf("all" to "Все","earned" to "Получены","locked" to "Впереди"))FilterChip(tab==value,{tab=value},label={Text(label)})}
                Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                    (listOf("Все категории")+items.map(::shownCategory).distinct()).forEach{label->FilterChip(category==label,{category=label},label={Text(label)})}
                }
                if (offline) Text("Без связи. Показаны последние сохранённые достижения.",color=KraPivaColors.Muted)
                error?.let {Text(it,color=KraPivaColors.Error)}
                TextButton({scope.launch {load()}},enabled=!busy){Text("Обновить")}
            }
            items(items.filter {(tab=="all"||(it.text("earnedAt")!=null)==(tab=="earned"))&&(category=="Все категории"||shownCategory(it)==category)},key={it.getString("id")}) {badge->
                val id=badge.getString("id");val slot=pins.indexOf(id);val earned=badge.text("earnedAt")!=null
                ClubCard(Modifier.testTag("badge-$id")) {
                    Row(horizontalArrangement=Arrangement.spacedBy(10.dp)) {
                        BadgePicture(api,badge,earned,offline=offline)
                        Column {
                            Text(listOfNotNull(shownCategory(badge),shownRarity(badge)).joinToString(" · "),color=KraPivaColors.Muted)
                            Text(badge.getString("title"),style=MaterialTheme.typography.titleLarge)
                        }
                    }
                    val progress = badge.getInt("progress")
                    val target = badge.getInt("target")
                    val status = when {
                        earned -> "Получен"
                        progress > 0 -> "В процессе"
                        else -> "Не начат"
                    }
                    Text(badge.getString("description"))
                    Text("$progress / $target · $status")
                    LinearProgressIndicator(progress = { badgeFraction(progress, target) }, modifier = Modifier.fillMaxWidth())
                    if (ru.krapiva.app.BuildConfig.DEBUG) Text("Правило v${badge.getInt("version")}",style=MaterialTheme.typography.labelSmall,color=KraPivaColors.Muted)
                    if(earned) {
                        TextButton({ sharedBadge = badge }) { Text("Поделиться достижением") }
                        TextButton(
                            {
                                when {
                                    slot >= 0 -> scope.launch { load(pins.filter { it != id }) }
                                    pins.size < 3 -> scope.launch { load(pins + id) }
                                    else -> replacement = id
                                }
                            },
                            modifier = Modifier.heightIn(min = 48.dp).testTag("badge-pin-$id"),
                            enabled = !busy && !offline,
                        ) {
                            Text(when {
                                slot >= 0 -> "Открепить · место ${slot + 1}"
                                pins.size == 3 -> "Заменить закреплённый"
                                else -> "Закрепить"
                            })
                        }
                        if(slot>=0)Row {
                            fun move(to: Int) {val ordered=pins.toMutableList();ordered.removeAt(slot);ordered.add(to,id);scope.launch {load(ordered)}}
                            TextButton({move(slot-1)},enabled=!busy&&!offline&&slot>0){Text("Выше")};TextButton({move(slot+1)},enabled=!busy&&!offline&&slot<pins.lastIndex){Text("Ниже")}
                        }
                    }
                }
            }
            if(items.isNotEmpty()&&!busy&&items.none{(tab=="all"||(it.text("earnedAt")!=null)==(tab=="earned"))&&(category=="Все категории"||badgeCategory(it.optString("metric"))==category)})item{Text("В этой категории пока нет достижений")}
            if(items.isEmpty()&&!busy&&error==null)item {Text("Правила достижений ещё не опубликованы")}
        }
        bottomBar()
    }}
}

/** No progress of another user is requested: only intentionally pinned, earned badges. */
@Composable fun PinnedBadges(api: AccountApi,userId: String,onManage: (() -> Unit)? = null) {
    var rows by remember(userId) {mutableStateOf<List<JSONObject>>(emptyList())}
    var unavailable by remember(userId) {mutableStateOf(false)}
    val owner=LocalLifecycleOwner.current
    LaunchedEffect(userId,owner) {owner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {try {unavailable=false;rows=api.json("v1/users/$userId/badges").getJSONArray("items").objects().filter {it.text("pinSlot")!=null}.sortedBy {it.getInt("pinSlot")}}
        catch(e: Exception){if(e is CancellationException)throw e;unavailable=true}
        try {awaitCancellation()}finally {rows=emptyList()}
    }}
    if(unavailable)Text("Закреплённые достижения недоступны",style=MaterialTheme.typography.bodySmall,color=KraPivaColors.Muted)
    if (onManage != null) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text("Закреплённые значки", style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
            TextButton(onManage) { Text("Изменить") }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            for (slot in 1..3) {
                val badge = rows.find { it.optInt("pinSlot") == slot }
                Column(
                    Modifier.weight(1f).heightIn(min = 72.dp).clickable(role = Role.Button, onClick = onManage),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    if (badge == null) {
                        ClubGlyph(ClubIcon.PLUS, Modifier.size(36.dp), description = "Выбрать значок $slot")
                        Text("Свободно", style = MaterialTheme.typography.labelSmall, color = KraPivaColors.Muted)
                    } else {
                        BadgePicture(api, badge, earned = true, pinned = true)
                        Text(badge.getString("title"), maxLines = 2, overflow = TextOverflow.Ellipsis,
                            textAlign = TextAlign.Center, style = MaterialTheme.typography.labelSmall)
                    }
                }
            }
        }
        return
    }
    for(row in rows)Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
        BadgePicture(api,row,earned=true,pinned=true)
        Column {Text(row.getString("title"));Text(shownCategory(row),style=MaterialTheme.typography.bodySmall,color=KraPivaColors.Muted)}
    }
}

private fun shownCategory(badge: JSONObject) = when (badge.text("category")) {
    "social" -> "Социальные"
    "exploration" -> "Исследовательские"
    "collection" -> "Коллекционные"
    "memorial" -> "Памятные"
    "event" -> "Событийные"
    "partner" -> "Партнёрские"
    "catalog" -> "За вклад в каталог"
    else -> badgeCategory(badge.optString("metric"))
}

private fun shownRarity(badge: JSONObject): String? = when (badge.text("rarity")) {
    "uncommon" -> "Необычная"
    "rare" -> "Редкая"
    "epic" -> "Эпическая"
    "legendary" -> "Легендарная"
    "exclusive" -> "Эксклюзивная"
    else -> null
}

@Composable
private fun BadgePicture(api: AccountApi,badge: JSONObject,earned: Boolean,pinned: Boolean=false,offline: Boolean=false) {
    val assetId=badge.text("imageAssetId")
    if(assetId==null) BadgeMedallion(earned,pinned=pinned)
    else ClubPhoto(api,assetId,"Изображение медали",Modifier.size(if(pinned) 40.dp else 60.dp),offline=offline)
}
