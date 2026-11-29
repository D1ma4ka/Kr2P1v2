package ru.krapiva.app.pets

import android.animation.ValueAnimator
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.SystemClock
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.account.ApiFailure
import java.io.File
import java.security.MessageDigest
import java.util.UUID

private const val Api = "v1/pets/"
private val Slots = mapOf(
    "head" to "Головной убор", "face" to "Очки", "torso_base" to "Базовая одежда", "torso_outer" to "Верхняя одежда",
    "neck" to "Шея", "wrist" to "Запястье", "accessory" to "Аксессуар", "effect" to "Эффект",
    "shelf_slot_01" to "Полка 1", "shelf_slot_02" to "Полка 2", "shelf_slot_03" to "Полка 3", "shelf_slot_04" to "Полка 4",
    "wall_left" to "Стена слева", "wall_center" to "Стена в центре", "wall_right" to "Стена справа",
    "table_top" to "Столешница", "floor_left" to "Пол слева", "floor_right" to "Пол справа",
    "lighting" to "Свет", "wallpaper" to "Обои", "flooring" to "Покрытие пола"
)
private enum class PetPage(val title: String) {
    ROOM("KraRoom"), WARDROBE("Гардероб"), SHOP("KraShop"), FOOD("Лакомства"),
    DECOR("Интерьер"), COLLECTION("Коллекция"), EVENTS("События"), WALLET("KrapiCoin")
}

@Composable
internal fun PetScreen(
    api: AccountApi,
    owner: String,
    expired: () -> Unit,
    reviewGuide: Boolean = false,
    onGuideFinished: () -> Unit = {},
    rewardCamera: PetRewardCamera = { result, failure, accept -> DevicePetRewardCamera(result, failure, accept) },
    bottomBar: @Composable () -> Unit,
) {
    val scope=rememberCoroutineScope()
    val context=LocalContext.current
    var snapshot by remember(owner) { mutableStateOf<JSONObject?>(null) }
    var definitions by remember(owner) { mutableStateOf<List<JSONObject>>(emptyList()) }
    var items by remember(owner) { mutableStateOf<List<JSONObject>>(emptyList()) }
    var history by remember(owner) { mutableStateOf<List<JSONObject>>(emptyList()) }
    var historyCursor by remember(owner) { mutableStateOf<String?>(null) }
    var offline by remember(owner) { mutableStateOf(false) }
    var busy by remember(owner) { mutableStateOf(false) }
    var error by remember(owner) { mutableStateOf<String?>(null) }
    var page by rememberSaveable(owner) { mutableStateOf(PetPage.ROOM) }
    var code by rememberSaveable(owner) { mutableStateOf("") }
    var storeFilter by rememberSaveable(owner) { mutableStateOf("food") }
    var pageLimit by rememberSaveable(owner) { mutableIntStateOf(12) }
    var serving by remember(owner) { mutableStateOf<JSONObject?>(null) }
    var fitting by remember(owner) { mutableStateOf<JSONObject?>(null) }
    var fittingSlot by remember(owner) { mutableStateOf<String?>(null) }
    var gesture by remember(owner) { mutableStateOf(PetGesture("greet")) }
    var lastGesture by remember(owner) { mutableLongStateOf(0) }
    var tapped by remember(owner) { mutableStateOf(false) }
    val pet=snapshot?.optJSONObject("pet")
    val inventory=snapshot?.optJSONArray("inventory")?.objects().orEmpty()
    val byDefinition=items.associateBy { it.getString("id") }
    val byInstance=inventory.associateBy { it.getString("id") }
    val petId=pet?.getString("definitionId")

    val rig by produceState<PetRig?>(null,petId) {
        value=null
        if(petId==null || reviewGuide) return@produceState
        try { value=PetRig.load(context.assets,petId,true) }
        catch (cancel: CancellationException) { throw cancel }
        catch (_: Exception) { value=null }
    }
    fun act(clip: String, priority: Int=1, followUp: String?=null) {
        val now=SystemClock.elapsedRealtime()
        val gestureCanEnd=rig?.holds(gesture.clip)!=true
        val duration=rig?.duration(gesture.clip) ?: 1200f
        if(priority>=gesture.priority || (gestureCanEnd && now-lastGesture>duration)) {
            lastGesture=now
            gesture=PetGesture(clip,priority,gesture.sequence+1,followUp)
        }
    }
    LaunchedEffect(gesture, page, rig) {
        val next=gesture.followUp ?: return@LaunchedEffect
        if(page!=PetPage.ROOM) return@LaunchedEffect
        if(ValueAnimator.areAnimatorsEnabled()) {
            delay(rig?.duration(gesture.clip)?.toLong() ?: 600L)
        }
        act(next,gesture.priority)
    }
    fun drill(next: PetPage) {
        fitting=null
        fittingSlot=null
        error=null
        page=next
        if(next==PetPage.FOOD) act("sit",3)
        else if(gesture.clip=="sit") gesture=PetGesture("idle",sequence=gesture.sequence+1)
    }
    fun show(confirmed: JSONObject, starterList: JSONObject, shopList: JSONObject, cached: Boolean) {
        snapshot=confirmed
        definitions=starterList.getJSONArray("items").objects()
        items=shopList.getJSONArray("items").objects()
        offline=cached
    }
    suspend fun load()=coroutineScope {
        val state=async { api.catalogGet(Api+"state") }
        val starter=async { api.catalogGet(Api+"definitions") }
        val catalog=async { api.catalogGet(Api+"catalog") }
        val (confirmed,cachedState)=state.await()
        val (starters,cachedDefinitions)=starter.await()
        val (shop,cachedShop)=catalog.await()
        show(confirmed,starters,shop,cachedState || cachedDefinitions || cachedShop)
    }
    fun run(action: suspend () -> Unit) {
        if(busy) return
        busy=true
        error=null
        scope.launch {
            try { action() }
            catch (cancel: CancellationException) { throw cancel }
            catch (failure: ApiFailure) { if(failure.status==401) expired() else error=failure.message }
            catch (_: Exception) { error="Не удалось связаться с KraPet. Повторите попытку." }
            finally { busy=false }
        }
    }
    fun mutate(path: String, body: JSONObject, method: String="POST", clip: String?=null, onDone: ()->Unit={}) {
        run {
            val action=when(path) {
                "purchase" -> "purchase:"+body.getString("definitionId")
                "consume" -> "consume:"+body.getString("itemId")
                else -> null
            }
            if(action!=null) {
                val requests=api.editLocalDocument("krapet_requests",owner) {
                    if(!it.has(action)) it.put(action,UUID.randomUUID().toString())
                }
                body.put("requestId",requests.getString(action))
            }
            val result=try { api.json(Api+path,method,body) } catch(failure: ApiFailure) {
                // An adoption confirmed on another device wins over an unfinished local guide.
                if(path=="adopt" && failure.status==409) load()
                throw failure
            }
            load()
            // Keep the request ID until the confirmed state can replace the checkout UI.
            if(offline) return@run
            if(action!=null) api.editLocalDocument("krapet_requests",owner) { it.remove(action) }
            if(path=="redeem" && result.optBoolean("replayed")) {
                error="Эта награда уже в коллекции"
            } else if(clip!=null) {
                if(clip=="eat" && gesture.clip=="sit" && ValueAnimator.areAnimatorsEnabled()) {
                    val remaining=(rig?.transitionDuration("sit")?.toLong() ?: 0L) -
                        (SystemClock.elapsedRealtime()-lastGesture)
                    delay(remaining.coerceAtLeast(0L))
                }
                if(clip=="celebrate" && ValueAnimator.areAnimatorsEnabled()) {
                    act("gift",3,followUp=clip)
                } else act(clip,3)
            }
            onDone()
        }
    }
    LaunchedEffect(owner) {
        run {
            val state=api.cachedCatalog(Api+"state",owner)
            val starters=api.cachedCatalog(Api+"definitions",owner)
            val shop=api.cachedCatalog(Api+"catalog",owner)
            if(state!=null && starters!=null && shop!=null) show(state,starters,shop,true)
            load()
            act(if(state?.optJSONObject("pet")!=null) "return" else "greet",2)
        }
    }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        if(snapshot!=null && !busy) run { load() }
    }
    LaunchedEffect(pet?.optString("id"),page,offline) {
        if(pet!=null && !reviewGuide && !offline && page in setOf(PetPage.ROOM,PetPage.WARDROBE)) {
            val view=if(page==PetPage.ROOM) "room" else "wardrobe"
            try { api.json(Api+"visit","POST",JSONObject().put("view",view)) }
            catch(cancel:CancellationException) { throw cancel }
            catch(_:Exception) { /* Analytics does not interrupt the room. */ }
        }
    }
    LaunchedEffect(serving) {
        if(serving!=null) {
            delay(2400)
            serving=null
        }
    }
    BackHandler(page!=PetPage.ROOM) { drill(PetPage.ROOM) }

    val adornments=mutableMapOf<String,JSONObject>()
    snapshot?.optJSONObject("equipped")?.let { equipped ->
        equipped.keys().forEach { slot -> byInstance[equipped.optString(slot)]?.let { instance ->
            byDefinition[instance.optString("definitionId")]?.let { adornments[slot]=it }
        } }
    }
    if(fitting?.optString("kind")=="wear") fittingSlot?.let { adornments[it]=fitting!! }
    val decorations=mutableMapOf<String,JSONObject>()
    snapshot?.optJSONObject("decor")?.let { decor ->
        decor.keys().forEach { slot -> byInstance[decor.optString(slot)]?.let { instance ->
            byDefinition[instance.optString("definitionId")]?.let { decorations[slot]=it }
        } }
    }
    if(fitting?.optString("kind")=="decor") fittingSlot?.let { decorations[it]=fitting!! }

    val scroll=rememberScrollState()
    LaunchedEffect(page) { scroll.scrollTo(0) }
    Scaffold(bottomBar={ Box(Modifier.navigationBarsPadding()) { bottomBar() } }) { padding ->
        BoxWithConstraints(
            Modifier.padding(padding).consumeWindowInsets(padding).safeDrawingPadding().fillMaxSize(),
        ) {
            val landscape = LocalConfiguration.current.orientation == Configuration.ORIENTATION_LANDSCAPE
            val useSideLayout = landscape && maxWidth >= 500.dp
            val maxSceneWidth = if (landscape) {
                ((maxHeight - 24.dp) * RoomAspect).coerceIn(160.dp, 440.dp)
            } else {
                440.dp
            }
            Column(Modifier.fillMaxSize().verticalScroll(scroll)
                .padding(horizontal=14.dp,vertical=10.dp),verticalArrangement=Arrangement.spacedBy(8.dp)) {
                if(busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                error?.let { Text(it,color=MaterialTheme.colorScheme.error,modifier=Modifier.testTag("pet-error")) }
                if(offline) Row(verticalAlignment=Alignment.CenterVertically) {
                    Text("Сохранённые данные · офлайн",Modifier.weight(1f))
                    TextButton({run {load()}},enabled=!busy){Text("Обновить")}
                }
                if(snapshot==null) {
                    Text("Питомец",style=MaterialTheme.typography.headlineSmall)
                    if(!busy) Button({run {load()}}){Text("Загрузить")}
                } else if(pet==null || reviewGuide) {
                    key(owner, pet?.optString("id")) {
                        PetOnboarding(definitions, pet, !offline, busy, onStep = { scope.launch { scroll.scrollTo(0) } }) { definition, petName ->
                            if(pet!=null) onGuideFinished()
                            else mutate("adopt", JSONObject().put("definitionId",definition).put("name",petName),clip="appear") {
                                if(reviewGuide) onGuideFinished()
                            }
                        }
                    }
                } else {
                    val header: @Composable (Modifier) -> Unit = { modifier ->
                        Row(modifier, verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(pet.getString("name"), style = MaterialTheme.typography.headlineSmall,
                                    maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(page.title, style = MaterialTheme.typography.labelLarge)
                            }
                            TextButton(
                                onClick = {
                                    drill(PetPage.WALLET)
                                    if (!offline) run {
                                        load()
                                        val entries = api.json(Api + "wallet")
                                        history = entries.getJSONArray("items").objects()
                                        historyCursor = entries.optString("next").takeUnless { it.isBlank() || it == "null" }
                                    }
                                },
                                modifier = Modifier.testTag("pet-page-WALLET")
                                    .semantics { contentDescription = "Открыть информацию о KrapiCoin" },
                                enabled = !busy,
                            ) {
                                KrapiCoinMark()
                                Text(" ${snapshot?.optInt("balance")} KC", modifier = Modifier.testTag("pet-balance"))
                            }
                            if (page != PetPage.SHOP) TextButton({ drill(PetPage.SHOP) }) { Text("Магазин") }
                        }
                    }
                    val room: @Composable () -> Unit = {
                        KraRoom(
                            api, rig, gesture, adornments, decorations, offline, page == PetPage.WARDROBE, serving,
                            maxSceneWidth = maxSceneWidth,
                            onPet = { tapped = !tapped; act(if (tapped) "react" else "alternate", 2) },
                            onWardrobe = { drill(PetPage.WARDROBE) },
                            onShelf = { drill(PetPage.COLLECTION) },
                            onFood = { drill(PetPage.FOOD) },
                            onInterior = { drill(PetPage.DECOR) },
                        )
                    }
                    val roomActions: @Composable () -> Unit = {
                        TextButton({ drill(PetPage.EVENTS) }, Modifier.testTag("pet-page-EVENTS")) {
                            Text("Партнёрские награды")
                        }
                        snapshot?.optJSONArray("pets")?.objects()?.takeIf { it.size > 1 }?.forEach { own ->
                            TextButton(
                                { mutate("active", JSONObject().put("petId", own.getString("id")), "PUT", "appear") },
                                enabled = !busy && !offline && own.optString("id") != pet.optString("id"),
                            ) { Text(own.optString("name")) }
                        }
                    }
                    if (page == PetPage.ROOM && useSideLayout) {
                        Row(
                            Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(Modifier.weight(1f)) {
                                header(Modifier.fillMaxWidth())
                                roomActions()
                            }
                            Box(Modifier.weight(1f)) { room() }
                        }
                    } else {
                        val headerModifier = if (page == PetPage.ROOM) {
                            Modifier.align(Alignment.CenterHorizontally).widthIn(max = 440.dp).fillMaxWidth()
                        } else Modifier.fillMaxWidth()
                        header(headerModifier)
                        if (page != PetPage.ROOM) TextButton({ drill(PetPage.ROOM) }) { Text("В комнату") }
                        if (page in setOf(PetPage.ROOM, PetPage.WARDROBE, PetPage.FOOD) || fitting != null) room()
                        if (page == PetPage.ROOM) {
                            Column(Modifier.align(Alignment.CenterHorizontally), horizontalAlignment = Alignment.CenterHorizontally) {
                                roomActions()
                            }
                        }
                    }
                    val preview:(JSONObject)->Unit={ item ->
                        fitting=item
                        fittingSlot=item.getJSONArray("slots").optString(0).takeIf { it.isNotBlank() }
                    }
                    when(page) {
                        PetPage.ROOM -> Unit
                        PetPage.SHOP -> {
                            Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)) {
                                listOf("food" to "Лакомства","wear" to "Одежда","decor" to "Интерьер").forEach { (key,label) ->
                                    FilterChip(storeFilter==key,{storeFilter=key;pageLimit=12;fitting=null;fittingSlot=null},{Text(label)})
                                }
                            }
                            val listed=items.filter { it.optBoolean("forSale") && it.optString("kind")==storeFilter }.filter { item ->
                                val compatible=item.getJSONArray("compatiblePets")
                                (compatible.length()==0 || (0 until compatible.length()).any { compatible.getString(it)==petId }) &&
                                    (item.optString("kind")=="food" || inventory.none { it.optString("definitionId")==item.optString("id") })
                            }
                            fitting?.let { item ->
                                val price=item.optInt("price")
                                fittingSlot?.let { Text(Slots[it] ?: it) }
                                Button({mutate("purchase",JSONObject().put("definitionId",item.getString("id")),clip="purchase"){
                                    fitting=null;fittingSlot=null;page=PetPage.ROOM
                                }},enabled=!busy && !offline && item.optBoolean("forSale") && (snapshot?.optInt("balance") ?: 0)>=price) {
                                    Text("Купить «${item.getString("name")}» за $price KC")
                                }
                                TextButton({fitting=null;fittingSlot=null}){Text("Закрыть примерку")}
                            }
                            if(listed.isEmpty()) Text("Сейчас нет предложений.")
                            listed.take(pageLimit).forEach { item ->
                                PetItemRow(api,item,offline,if(storeFilter=="food")"Выбрать" else "Примерить") {preview(item)}
                            }
                            if(listed.size>pageLimit) TextButton({pageLimit+=12}) {Text("Ещё предметы")}
                        }
                        PetPage.WARDROBE,PetPage.DECOR,PetPage.COLLECTION,PetPage.FOOD -> {
                            val kind=when(page){PetPage.WARDROBE->"wear";PetPage.DECOR->"decor";PetPage.FOOD->"food";else->null}
                            val relevant=inventory.mapNotNull { instance -> byDefinition[instance.optString("definitionId")]?.let { instance to it } }
                                .filter { kind==null || it.second.optString("kind")==kind }
                            val collection = page == PetPage.COLLECTION
                            val rewards = if (collection) relevant.filter { it.first.optString("source") == "partner" } else emptyList()
                            if (collection) {
                                Text("Памятные награды", style = MaterialTheme.typography.titleMedium)
                                if (rewards.isEmpty()) Text("Здесь появятся награды партнёрских событий.")
                                TextButton({ drill(PetPage.EVENTS) }) { Text("Получить награду") }
                            } else if (relevant.isEmpty()) {
                                Text("Здесь появятся ваши предметы.")
                                TextButton({ drill(PetPage.SHOP) }) { Text("Открыть магазин") }
                            }
                            val otherItems = if (collection) relevant - rewards.toSet() else relevant
                            (rewards + otherItems).forEachIndexed { index, (instance, item) ->
                                if (collection && index == rewards.size) {
                                    Text("Другие предметы", style = MaterialTheme.typography.titleMedium)
                                }
                                val target=instance.getString("id")
                                val slotMap=snapshot?.optJSONObject(if(kind=="decor")"decor" else "equipped")
                                val current=slotMap?.keys()?.asSequence()?.firstOrNull { slotMap.optString(it)==target }
                                val action=when {
                                    kind=="food" -> "Угостить"
                                    current!=null -> "Снять"
                                    kind!=null -> "Примерить"
                                    else -> null
                                }
                                PetItemRow(api,item,offline,action) {
                                    when {
                                        kind=="food" -> mutate("consume",JSONObject().put("itemId",target),clip="eat"){
                                            serving=item
                                            page=PetPage.ROOM
                                        }
                                        current!=null -> mutate("${if(kind=="decor")"decor" else "wear"}/$current",JSONObject().put("itemId",JSONObject.NULL),"PUT")
                                        else -> preview(item)
                                    }
                                }
                            }
                            fitting?.takeIf { kind in setOf("wear","decor") }?.let { item ->
                                val own=relevant.firstOrNull { it.second.optString("id")==item.optString("id") }?.first
                                fittingSlot?.let { slot ->
                                    val slots=item.getJSONArray("slots")
                                    if(slots.length()>1) Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)) {
                                        (0 until slots.length()).map { slots.getString(it) }.forEach { newSlot ->
                                            FilterChip(newSlot==slot,{fittingSlot=newSlot},{Text(Slots[newSlot] ?: newSlot)})
                                        }
                                    }
                                    Button({
                                        val reaction=when { kind=="decor"->"inspect";slot=="head"->"adjust_hat";slot=="face"->"adjust_glasses";else->"adjust_clothes" }
                                        mutate("$kind/$slot",JSONObject().put("itemId",own?.getString("id")),"PUT",reaction) {
                                            page=PetPage.ROOM;fitting=null;fittingSlot=null
                                        }
                                    },enabled=own!=null && !busy && !offline) { Text("Применить · ${Slots[slot] ?: slot}") }
                                }
                                TextButton({fitting=null;fittingSlot=null}){Text("Закрыть примерку")}
                            }
                        }
                        PetPage.EVENTS -> {
                            Text("Партнёрская награда",style=MaterialTheme.typography.titleMedium)
                            Text("Введите код события или отсканируйте QR.")
                            PetRewardScanner(!busy && !offline,rewardCamera) { code=it }
                            OutlinedTextField(code,{code=it.take(195)},Modifier.fillMaxWidth(),label={Text("Код события")},singleLine=true)
                            Button({mutate("redeem",JSONObject().put("code",code.trim()),clip="celebrate"){code="";page=PetPage.ROOM}},
                                enabled=!offline && !busy && isPetRewardCode(code.trim())) {Text("Получить награду")}
                        }
                        PetPage.WALLET -> {
                            Text("KrapiCoin — внутренняя валюта KraPiva. На неё можно купить одежду, декор и виртуальные лакомства.")
                            KrapiCoinActivityRule()
                            Text("У монет нет денежной стоимости. Баланс сохраняется во время перерыва.")
                            Text("История KrapiCoin", style = MaterialTheme.typography.titleMedium)
                            if (offline && history.isEmpty()) Text("История доступна при подключении к интернету.")
                            if (!offline && !busy && history.isEmpty() && error == null) Text("Операций пока нет.")
                            history.forEach { item ->
                                val note=when(item.optString("reason")) {
                                    "checkin"->"Публикация чекина";"starter"->"Открытие кошелька";"purchase"->"Покупка"
                                    "save_venue"->"Сохранение заведения";"wishlist"->"Добавление в список желаний"
                                    "checkin_removal"->"Корректировка чекина";else->"Корректировка"
                                }
                                Text("$note · ${item.optInt("amount")} KC")
                            }
                            historyCursor?.let { cursor -> TextButton({run {
                                val entries=api.json(Api+"wallet?before=$cursor")
                                history=history+entries.getJSONArray("items").objects()
                                historyCursor=entries.optString("next").takeUnless { it.isBlank() || it=="null" }
                            }}, enabled = !busy && !offline) { Text("Ещё операции") } }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PetItemRow(api:AccountApi,item:JSONObject,offline:Boolean,action:String?,select:()->Unit) {
    val image=rememberItemArt(api,item,offline)
    Row(Modifier.fillMaxWidth().padding(vertical=5.dp),verticalAlignment=Alignment.CenterVertically,
        horizontalArrangement=Arrangement.spacedBy(8.dp)) {
        image?.let { Image(it.asImageBitmap(),null,Modifier.size(44.dp)) }
        Column(Modifier.weight(1f)) {
            Text(item.getString("name"),style=MaterialTheme.typography.titleSmall)
            if(item.optBoolean("forSale")) Text("${item.optInt("price")} KC",style=MaterialTheme.typography.labelSmall)
        }
        if(action!=null) TextButton(select,Modifier.testTag("pet-item-${item.optString("id")}"),enabled=!offline || action=="Примерить") {Text(action)}
    }
}

private suspend fun loadArt(api:AccountApi,file:File,hash:String,offline:Boolean):Bitmap? = withContext(Dispatchers.IO) {
    if(!hash.matches(Regex("[0-9a-f]{64}"))) return@withContext null
    if(file.isFile) return@withContext BitmapFactory.decodeFile(file.path)
    if(offline) return@withContext null
    try {
        val bytes=api.bytes(Api+"art/$hash")
        val actual=MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
        if(actual!=hash) return@withContext null
        val bitmap=BitmapFactory.decodeByteArray(bytes,0,bytes.size) ?: return@withContext null
        val temp=File.createTempFile("kra-", ".webp",file.parentFile)
        try { temp.writeBytes(bytes);temp.renameTo(file) } finally { temp.delete() }
        bitmap
    } catch(cancel:CancellationException) { throw cancel }
      catch(_:Exception) { null }
}
@Composable
internal fun rememberItemArt(api:AccountApi,item:JSONObject,offline:Boolean):Bitmap? {
    val context=LocalContext.current
    val hash=item.optString("assetHash")
    val art by produceState<Bitmap?>(null,hash,offline) {
        value=null
        val directory=File(context.cacheDir,"krapet-assets").apply { mkdirs() }
        if(hash.matches(Regex("[0-9a-f]{64}"))) value=loadArt(api,File(directory,hash+".webp"),hash,offline)
    }
    return art
}
