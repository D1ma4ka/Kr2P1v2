package ru.krapiva.app.pets

import android.animation.ValueAnimator
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.SystemClock
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import org.json.JSONArray
import ru.krapiva.app.diary.strings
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
    "legs" to "Нижняя одежда", "footwear" to "Обувь", "neck" to "Шея", "wrist" to "Запястье", "accessory" to "Аксессуар", "effect" to "Эффект",
    "shelf_slot_01" to "Полка 1", "shelf_slot_02" to "Полка 2", "shelf_slot_03" to "Полка 3", "shelf_slot_04" to "Полка 4",
    "wall_left" to "Стена слева", "wall_center" to "Стена в центре", "wall_right" to "Стена справа",
    "table_top" to "Столешница", "floor_left" to "Пол слева", "floor_right" to "Пол справа",
    "lighting" to "Свет", "wallpaper" to "Обои", "flooring" to "Покрытие пола"
)
private enum class PetPage(val title: String) {
    ROOM("Комната"), WARDROBE("Гардероб"), SHOP("Магазин"), FOOD("Лакомства"),
    DECOR("Декор"), INVENTORY("Инвентарь"), COLLECTION("Коллекция"), EVENTS("Партнёрские награды"), WALLET("KrapiCoin")
}

@Composable
internal fun PetScreen(
    api: AccountApi,
    owner: String,
    expired: () -> Unit,
    reviewGuide: Boolean = false,
    onGuideFinished: () -> Unit = {},
    rewardCamera: PetRewardCamera = { result, failure, accept -> DevicePetRewardCamera(result, failure, accept) },
    handle: String? = null,
    bottomBar: @Composable () -> Unit,
) {
    val scope=rememberCoroutineScope()
    val context=LocalContext.current
    val haptics = LocalHapticFeedback.current
    var snapshot by remember(owner) { mutableStateOf<JSONObject?>(null) }
    var definitions by remember(owner) { mutableStateOf<List<JSONObject>>(emptyList()) }
    var items by remember(owner) { mutableStateOf<List<JSONObject>>(emptyList()) }
    var campaigns by remember(owner) { mutableStateOf<List<JSONObject>>(emptyList()) }
    var history by remember(owner) { mutableStateOf<List<JSONObject>>(emptyList()) }
    var historyCursor by remember(owner) { mutableStateOf<String?>(null) }
    var offline by remember(owner) { mutableStateOf(false) }
    var busy by remember(owner) { mutableStateOf(false) }
    var error by remember(owner) { mutableStateOf<String?>(null) }
    var page by rememberSaveable(owner) { mutableStateOf(PetPage.ROOM) }
    var code by rememberSaveable(owner) { mutableStateOf("") }
    var storeFilter by rememberSaveable(owner) { mutableStateOf(PetCategory.FOOD) }
    var wardrobeGroup by rememberSaveable(owner) { mutableStateOf(WardrobeGroup.ALL) }
    var sectionShop by rememberSaveable(owner) { mutableStateOf(false) }
    var pageLimit by rememberSaveable(owner) { mutableIntStateOf(12) }
    var serving by remember(owner) { mutableStateOf<JSONObject?>(null) }
    val roomSettings = remember(owner) { context.getSharedPreferences("bar-style", android.content.Context.MODE_PRIVATE) }
    var style by remember(owner) { mutableStateOf(BarStyle.entries.firstOrNull {
        it.name == roomSettings.getString(owner, null)
    } ?: BarStyle.LOFT) }
    var zoomed by rememberSaveable(owner) { mutableStateOf(false) }
    var shareRoom by remember(owner) { mutableStateOf(false) }
    var selection by rememberSaveable(owner) { mutableStateOf<String?>(null) }
    var selectedSlot by rememberSaveable(owner) { mutableStateOf<String?>(null) }
    var gesture by remember(owner) { mutableStateOf(PetGesture("greet")) }
    var lastGesture by remember(owner) { mutableLongStateOf(0) }
    var tapped by remember(owner) { mutableStateOf(false) }
    val pet=snapshot?.optJSONObject("pet")
    val inventory=snapshot?.optJSONArray("inventory")?.objects().orEmpty()
    val byDefinition=items.associateBy { it.getString("id") }
    val byInstance=inventory.associateBy { it.getString("id") }
    val petId=pet?.getString("definitionId")
    val activePetId = pet?.optString("id")
    var currentMood by remember(activePetId) { mutableStateOf<PetEmotion?>(null) }
    var petPhrase by remember(activePetId) { mutableStateOf<PetPhrase?>(null) }
    var recentPhrases by remember(owner) { mutableStateOf(emptyList<String>()) }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val personality by produceState<JSONObject?>(null, petId, owner, reviewGuide) {
        value = null
        if (petId != null && !reviewGuide) lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            value = try { api.catalogGet(Api + "personality/$petId").first }
            catch (error: Exception) {
                if (error is CancellationException) throw error
                null
            }
        }
    }
    LaunchedEffect(owner) {
        try {
            recentPhrases = api.localDocument("pet-phrases-v1", owner).optJSONArray("recent")?.strings().orEmpty()
        } catch (error: Exception) {
            if (error is CancellationException) throw error
        }
    }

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
    fun express(action: PetAction, animate: Boolean = true) {
        val definition = petId ?: return
        val config = personality ?: return
        if (!config.enables(action)) return
        val reaction = petExpression(definition, action)
        currentMood = reaction.mood
        if (animate) act(reaction.clip, if (action == PetAction.IDLE) 1 else 2)
        val options = config.optJSONArray("phrases")?.objects().orEmpty()
            .filter { it.optString("context") == action.context }
            .map { PetPhrase(it.getString("id"), it.getString("phrase")) }
        petPhrase = choosePetPhrase(options, recentPhrases)
        val chosen = petPhrase ?: return
        recentPhrases = (listOf(chosen.id) + recentPhrases.filterNot { it == chosen.id }).take(12)
        val seen = recentPhrases
        scope.launch {
            try { api.editLocalDocument("pet-phrases-v1", owner) { it.put("recent", JSONArray(seen)) } }
            catch (error: Exception) { if (error is CancellationException) throw error }
        }
    }
    fun touchPet() {
        val config = personality
        if (config != null && !config.enables(PetAction.TOUCH)) return
        haptics.performHapticFeedback(HapticFeedbackType.ContextClick)
        if (config == null) {
            tapped = !tapped
            act(if (tapped) "react" else "alternate", 2)
        } else express(PetAction.TOUCH)
    }
    LaunchedEffect(personality, activePetId) {
        if (personality != null && activePetId != null) express(PetAction.GREET)
    }
    LaunchedEffect(personality, page, gesture.sequence) {
        val config = personality ?: return@LaunchedEffect
        if (page == PetPage.ROOM && config.enables(PetAction.IDLE) && ValueAnimator.areAnimatorsEnabled()) {
            lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
                delay(config.getInt("idleSeconds") * 1000L)
                if (ValueAnimator.areAnimatorsEnabled()) express(PetAction.IDLE)
            }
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
    fun resetSelection() {
        selection=null
        selectedSlot=null
        pageLimit=12
    }
    fun drill(next: PetPage) {
        resetSelection()
        sectionShop=false
        wardrobeGroup=WardrobeGroup.ALL
        if(next==PetPage.SHOP) storeFilter=PetCategory.FOOD
        error=null
        page=next
        if(next==PetPage.FOOD) act("sit",3)
        else if(gesture.clip=="sit") gesture=PetGesture("idle",sequence=gesture.sequence+1)
    }
    fun showCatalog(shopList: JSONObject) {
        items=shopList.getJSONArray("items").objects()
        campaigns=shopList.optJSONArray("campaigns")?.objects().orEmpty()
    }
    fun show(confirmed: JSONObject, starterList: JSONObject, shopList: JSONObject, cached: Boolean) {
        snapshot=confirmed
        definitions=starterList.getJSONArray("items").objects()
        showCatalog(shopList)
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
            if (result.optJSONArray("inventory") != null) {
                // Adoption, pet switches and placement return the committed state.
                api.rememberPetState(owner, result)
                snapshot=result
            } else {
                val (confirmed, cached)=api.catalogGet(Api+"state")
                snapshot=confirmed
                offline=cached
                if (path=="redeem" && !cached && confirmed.getJSONArray("inventory").objects().any {
                        it.getString("definitionId") !in byDefinition
                    }) {
                    val (shop, cachedShop)=api.catalogGet(Api+"catalog")
                    showCatalog(shop)
                    offline=cachedShop
                }
            }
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
            when {
                path == "consume" -> express(PetAction.TREAT, animate = false)
                path == "purchase" && byDefinition[body.optString("definitionId")]?.optString("kind") == "wear" ->
                    express(PetAction.WARDROBE, animate = false)
                path.startsWith("wear/") -> express(PetAction.WARDROBE, animate = false)
                path.startsWith("decor/") -> express(PetAction.ROOM, animate = false)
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
    LaunchedEffect(pet?.optString("id"), gesture.clip, currentMood, personality) {
        val activePet = pet ?: return@LaunchedEffect
        if (!ru.krapiva.app.widgets.WidgetViews.hasPersonalWidgets(context)) return@LaunchedEffect
        try {
            if (api.localDocument(ru.krapiva.app.widgets.WIDGET_PREFS, owner).optBoolean("pet")) {
                val mood = currentMood?.takeIf { personality != null }?.caption ?: when (gesture.clip) {
                    "greet", "return", "celebrate", "gift" -> "Радость"
                    "sit", "eat" -> "Спокойствие"
                    else -> "Игривость"
                }
                api.editLocalDocument(ru.krapiva.app.widgets.WIDGET_MOOD, owner) {
                    it.put("petId", activePet.getString("id")).put("mood", mood)
                }
            }
        } catch (error: Exception) {
            if (error is CancellationException) throw error
        }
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
    BackHandler(page!=PetPage.ROOM) {
        if(sectionShop) {
            sectionShop=false
            resetSelection()
        } else drill(PetPage.ROOM)
    }

    val adornments=mutableMapOf<String,JSONObject>()
    snapshot?.optJSONObject("equipped")?.let { equipped ->
        equipped.keys().forEach { slot -> byInstance[equipped.optString(slot)]?.let { instance ->
            byDefinition[instance.optString("definitionId")]?.let { adornments[slot]=it }
        } }
    }
    val decorations=mutableMapOf<String,JSONObject>()
    snapshot?.optJSONObject("decor")?.let { decor ->
        decor.keys().forEach { slot -> byInstance[decor.optString(slot)]?.let { instance ->
            byDefinition[instance.optString("definitionId")]?.let { decorations[slot]=it }
        } }
    }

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
                    if (page == PetPage.ROOM) ru.krapiva.app.experience.TrainingHint("pet-room",
                        "Нажми на питомца в комнате. Одежду можно поменять через гардероб.")
                    if (page == PetPage.SHOP) ru.krapiva.app.experience.TrainingHint("pet-shop",
                        "Выбери категорию магазина. Стоимость и доступность показаны в карточке предмета.")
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
                        }
                    }
                    val room: @Composable (Map<String, JSONObject>, Map<String, JSONObject>, Boolean) -> Unit = {
                            displayedDecor, displayedWear, interactive ->
                        KraRoom(
                            api, rig, gesture, displayedWear, displayedDecor, offline, serving,
                            maxSceneWidth = if (interactive) maxSceneWidth else 188.dp,
                            interactive = interactive, style = style,
                            automaticIdle = personality == null,
                            onPet = ::touchPet,
                            onWardrobe = { drill(PetPage.WARDROBE) },
                            onShelf = { drill(PetPage.COLLECTION) },
                            onFood = { drill(PetPage.FOOD) },
                            onInterior = {
                                express(PetAction.ROOM)
                                drill(PetPage.DECOR)
                            },
                        )
                    }
                    if (page == PetPage.ROOM && shareRoom && petId != null) {
                        PetSharePreview(api, owner, petId, pet.getString("name"), handle, adornments, decorations, offline, style) {
                            shareRoom = false
                        }
                    }
                    if (zoomed && page == PetPage.ROOM) {
                        androidx.compose.ui.window.Dialog({ zoomed = false },
                            properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false)) {
                            Surface(Modifier.fillMaxSize()) {
                                Column(Modifier.safeDrawingPadding().verticalScroll(rememberScrollState())) {
                                    OutlinedButton({ zoomed = false }, Modifier.padding(8.dp)) { Text("Закрыть") }
                                    Box(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).width(620.dp)) {
                                        KraRoom(api, rig, gesture, adornments, decorations, offline, serving,
                                            620.dp, {}, {}, {}, {}, {}, interactive = false, style = style)
                                    }
                                }
                            }
                        }
                    }
                    val roomActions: @Composable () -> Unit = {
                        var styles by remember { mutableStateOf(false) }
                        Box {
                            OutlinedButton({ styles = true }, Modifier.fillMaxWidth()) { Text("Оформление · ${style.title}") }
                            DropdownMenu(styles, { styles = false }) {
                                for (choice in BarStyle.entries) DropdownMenuItem({ Text(choice.title) }, {
                                    style = choice
                                    roomSettings.edit().putString(owner, choice.name).apply()
                                    styles = false
                                })
                            }
                        }
                        if (personality?.enables(PetAction.TOUCH) == true) {
                            FilledTonalButton(::touchPet, enabled = rig != null && !busy) {
                                Text("Погладить питомца")
                            }
                        }
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            OutlinedButton({ drill(PetPage.FOOD) }, Modifier.weight(1f).heightIn(min = 48.dp),
                                contentPadding = PaddingValues(horizontal = 6.dp)) { Text("Лакомства") }
                            OutlinedButton({ drill(PetPage.WARDROBE) }, Modifier.weight(1f).heightIn(min = 48.dp),
                                contentPadding = PaddingValues(horizontal = 6.dp)) { Text("Гардероб") }
                        }
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            OutlinedButton({ drill(PetPage.DECOR) }, Modifier.weight(1f).heightIn(min = 48.dp),
                                contentPadding = PaddingValues(horizontal = 6.dp)) { Text("Декор") }
                            OutlinedButton({ drill(PetPage.INVENTORY) }, Modifier.weight(1f).heightIn(min = 48.dp),
                                contentPadding = PaddingValues(horizontal = 6.dp)) { Text("Инвентарь") }
                        }
                        Button({ drill(PetPage.SHOP) }, Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("pet-page-SHOP")) { Text("Магазин") }
                        OutlinedButton({ zoomed = true }, Modifier.fillMaxWidth()) { Text("Увеличить бар") }
                        OutlinedButton({ shareRoom = true }, Modifier.fillMaxWidth().heightIn(min = 48.dp), enabled = rig != null && !busy) {
                            Text("Фото бара · поделиться")
                        }
                        OutlinedButton({ drill(PetPage.EVENTS) }, Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("pet-page-EVENTS")) {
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
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                header(Modifier.fillMaxWidth())
                                roomActions()
                            }
                            Box(Modifier.weight(1f)) { room(decorations, adornments, true) }
                        }
                    } else {
                        val headerModifier = if (page == PetPage.ROOM) {
                            Modifier.align(Alignment.CenterHorizontally).widthIn(max = 440.dp).fillMaxWidth()
                        } else Modifier.fillMaxWidth()
                        header(headerModifier)
                        if (page != PetPage.ROOM) TextButton({ drill(PetPage.ROOM) }) { Text("В комнату") }
                        if (page == PetPage.ROOM) {
                            room(decorations, adornments, true)
                            Column(Modifier.align(Alignment.CenterHorizontally), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                roomActions()
                            }
                        }
                    }
                    if (personality != null && currentMood != null) {
                        Text(currentMood!!.caption, style = MaterialTheme.typography.labelLarge)
                        petPhrase?.let { Text(it.text, Modifier.testTag("pet-phrase"), style = MaterialTheme.typography.bodyMedium) }
                    }
                    when(page) {
                        PetPage.ROOM -> Unit
                        PetPage.SHOP, PetPage.WARDROBE, PetPage.DECOR, PetPage.INVENTORY, PetPage.COLLECTION, PetPage.FOOD -> {
                            val category = when (page) {
                                PetPage.WARDROBE -> PetCategory.WEAR
                                PetPage.DECOR -> PetCategory.DECOR
                                PetPage.FOOD -> PetCategory.FOOD
                                else -> storeFilter
                            }
                            val collection = page == PetPage.COLLECTION
                            val fullInventory = page == PetPage.INVENTORY
                            val shopping = page == PetPage.SHOP || sectionShop
                            if (page == PetPage.SHOP) {
                                PetShopCategories(category) {
                                    storeFilter=it
                                    resetSelection()
                                }
                            } else if (!collection && !fullInventory) {
                                PetCatalogTabs(category, shopping) {
                                    sectionShop=it
                                    resetSelection()
                                    if (page==PetPage.FOOD && it) gesture=PetGesture("idle",sequence=gesture.sequence+1)
                                    if (page==PetPage.FOOD && !it) act("sit",3)
                                }
                            }
                            if (page == PetPage.WARDROBE) {
                                WardrobeGroups(wardrobeGroup) { wardrobeGroup = it; resetSelection() }
                            }
                            if (page == PetPage.SHOP && category == PetCategory.PARTNER) {
                                OutlinedButton({ drill(PetPage.EVENTS) }, Modifier.fillMaxWidth()) { Text("Партнёрские награды") }
                            }
                            val owned = inventory.groupBy { it.getString("definitionId") }
                            val equipped = snapshot?.optJSONObject("equipped") ?: JSONObject()
                            val placed = snapshot?.optJSONObject("decor") ?: JSONObject()
                            val balance = snapshot?.optInt("balance") ?: 0
                            fun currentSlot(map: JSONObject, id: String?) =
                                map.keys().asSequence().firstOrNull { id != null && map.optString(it) == id }
                            val cards = if (shopping) items.filter { item ->
                                val kind = item.optString("kind")
                                val matches = if (page == PetPage.SHOP) category.includes(item) else kind == category.kind
                                matches && item.optBoolean("enabled", true) && (!item.isNull("price") || category == PetCategory.PARTNER) &&
                                    (kind != "wear" || item.canWear(rig)) && (page != PetPage.WARDROBE || wardrobeGroup.includes(item))
                            }.map { item ->
                                val instances = owned[item.getString("id")].orEmpty()
                                val status = when {
                                    item.optString("kind")=="wear" && instances.any { currentSlot(equipped,it.getString("id"))!=null } -> "Надето"
                                    item.optString("kind")=="decor" && instances.any { currentSlot(placed,it.getString("id"))!=null } -> "Размещено"
                                    item.optString("kind")!="food" && instances.isNotEmpty() -> "Куплено"
                                    item.isNull("price") -> "Партнёрская награда"
                                    !item.optBoolean("forSale") -> "Недоступно"
                                    balance<item.getInt("price") -> "Недостаточно монет"
                                    instances.isNotEmpty() -> "Куплено · ${instances.size}"
                                    else -> "В продаже"
                                }
                                PetCatalogCard(item,status=status,count=instances.size)
                            } else inventory.mapNotNull { instance ->
                                val item = byDefinition[instance.getString("definitionId")] ?: return@mapNotNull null
                                val kind = item.getString("kind")
                                val id = instance.getString("id")
                                val relevant = when {
                                    fullInventory -> true
                                    collection -> instance.optString("source") == "partner" || item.optBoolean("collectible")
                                    else -> kind == category.kind && (kind != "wear" || (item.canWear(rig) && wardrobeGroup.includes(item)))
                                }
                                if (!relevant) return@mapNotNull null
                                val status = when {
                                    !item.optBoolean("enabled",true) -> "Недоступно"
                                    currentSlot(equipped,id)!=null -> "Надето"
                                    currentSlot(placed,id)!=null -> "На полке".takeIf { collection } ?: "Размещено"
                                    else -> null
                                }
                                PetCatalogCard(item,instance,status)
                            }
                            val selected = cards.firstOrNull { it.id == selection }
                            val item = selected?.item
                            val kind = item?.optString("kind")
                            val target = selected?.instance?.getString("id")
                            val allowedSlots = when {
                                item==null -> emptyList()
                                collection -> item.strings("shelfSlots").ifEmpty {
                                    if (kind=="decor") item.strings("slots").filter { it.startsWith("shelf_slot_") }
                                    else emptyList()
                                }
                                else -> item.strings("slots")
                            }
                            val wearing = currentSlot(equipped,target)
                            val placement = currentSlot(placed,target)
                            val slot = selectedSlot?.takeIf { it in allowedSlots }
                                ?: (if (collection || kind=="decor") placement else wearing).takeIf { it in allowedSlots }
                                ?: allowedSlots.firstOrNull()
                            val furniturePreview = slot!=null && (kind=="decor" || collection)
                            if (furniturePreview && item!=null && slot!=null) {
                                val staged=decorations.filterKeys { it!=placement } + (slot to item)
                                room(staged,adornments.filterKeys { it!=wearing },false)
                            } else {
                                val staged = if (!collection && kind=="wear" && item!=null && slot!=null) {
                                    adornments + (slot to item)
                                } else adornments
                                PetShowcase(api,rig,gesture,staged,item?.takeIf { kind!="wear" || collection },offline)
                            }
                            if (item!=null) {
                                Text(item.getString("name"), style=MaterialTheme.typography.titleMedium)
                                if (collection) item.optString("series").takeIf { it.isNotBlank() && it!="null" }?.let {
                                    Text(it,style=MaterialTheme.typography.labelMedium)
                                }
                                selected.status?.let { Text(it,style=MaterialTheme.typography.labelLarge) }
                                if (allowedSlots.size>1) {
                                    Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)) {
                                        allowedSlots.forEach { option ->
                                            FilterChip(option==slot,{selectedSlot=option},{Text(Slots[option] ?: option)})
                                        }
                                    }
                                }
                                val enabled = !offline && !busy && item.optBoolean("enabled",true)
                                when {
                                    shopping && item.isNull("price") -> {
                                        OutlinedButton({ drill(PetPage.EVENTS) }) { Text("Условия получения") }
                                    }
                                    shopping && selected.count > 0 && kind != "food" -> {
                                        OutlinedButton({
                                            val instance = owned[item.getString("id")]?.firstOrNull()
                                            drill(if (kind == "wear") PetPage.WARDROBE else PetPage.DECOR)
                                            selection = instance?.getString("id")
                                        }) { Text("Использовать") }
                                    }
                                    shopping -> {
                                        val price=item.getInt("price")
                                        Button({
                                            mutate("purchase",JSONObject().put("definitionId",item.getString("id")),clip="purchase")
                                        }, modifier=Modifier.testTag("pet-buy"),
                                            enabled=enabled && item.optBoolean("forSale") && balance>=price) {
                                            Text("Купить за $price KC")
                                        }
                                    }
                                    !shopping && !collection && kind=="food" && target!=null -> {
                                        Button({
                                            mutate("consume",JSONObject().put("itemId",target),clip="eat") {
                                                serving=item
                                                drill(PetPage.ROOM)
                                            }
                                        },enabled=enabled) { Text("Угостить") }
                                    }
                                    !shopping && slot!=null && target!=null && (kind != "wear" || item.canWear(rig)) -> {
                                        val decorating=collection || kind=="decor"
                                        val endpoint=if (decorating) "decor" else "wear"
                                        val original=if (decorating) placement else wearing
                                        val reaction=when {
                                            decorating -> "inspect"
                                            slot=="head" -> "adjust_hat"
                                            slot=="face" -> "adjust_glasses"
                                            else -> "adjust_clothes"
                                        }
                                        Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                                            if (original!=slot) Button({
                                                mutate("$endpoint/$slot",JSONObject().put("itemId",target),"PUT",reaction)
                                            },modifier=Modifier.testTag(if (decorating) "pet-place" else "pet-equip"),
                                                enabled=enabled) { Text(if (decorating) "Разместить" else "Надеть") }
                                            if (original!=null) OutlinedButton({
                                                mutate("$endpoint/$original",JSONObject().put("itemId",JSONObject.NULL),"PUT") {
                                                    selection=null
                                                    selectedSlot=null
                                                }
                                            },enabled=!busy && !offline) { Text("Снять") }
                                        }
                                    }
                                }
                            }
                            if (cards.isEmpty()) {
                                Text(when {
                                    collection -> "Здесь появятся памятные вещи и трофеи."
                                    shopping && items.isEmpty() -> "Сервер пока не вернул каталог. Обновите магазин позже."
                                    shopping -> "В этой категории сейчас нет подходящих предложений."
                                    else -> "У вас пока нет предметов в этом разделе."
                                })
                            }
                            if (cards.isEmpty() && shopping) OutlinedButton({ run { load() } }, enabled = !busy) { Text("Обновить магазин") }
                            if (collection) TextButton({ drill(PetPage.EVENTS) }) { Text("Получить награду") }
                            PetCatalogGrid(api,cards.take(pageLimit),selection,offline,shopping) {
                                selection=it
                                selectedSlot=null
                                error=null
                                scope.launch { scroll.scrollTo(0) }
                            }
                            if (cards.size>pageLimit) TextButton({ pageLimit+=12 }) { Text("Ещё предметы") }
                        }
                        PetPage.EVENTS -> {
                            Text("Партнёрская награда",style=MaterialTheme.typography.titleMedium)
                            Text("Введите код события или отсканируйте QR.")
                            campaigns.forEach { campaign ->
                                val item = byDefinition[campaign.optString("itemId")]
                                if (item != null) {
                                    Text(item.getString("name"), style=MaterialTheme.typography.titleSmall)
                                    Text(when (campaign.optString("status")) {
                                        "available" -> "За подтверждённое участие"
                                        "upcoming" -> "Скоро"
                                        "ended" -> "Событие завершено"
                                        "exhausted" -> "Награды закончились"
                                        else -> "Недоступно"
                                    }, style=MaterialTheme.typography.labelMedium)
                                }
                            }
                            PetRewardScanner(!busy && !offline,rewardCamera) { code=it }
                            OutlinedTextField(code,{code=it.take(195)},
                                Modifier.fillMaxWidth().testTag("pet-reward-code"),label={Text("Код события")},singleLine=true)
                            Button({mutate("redeem",JSONObject().put("code",code.trim()),clip="celebrate"){code="";page=PetPage.ROOM}},
                                modifier=Modifier.testTag("pet-redeem"),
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

private suspend fun loadArt(api:AccountApi,file:File,hash:String,offline:Boolean):Bitmap? = withContext(Dispatchers.IO) {
    if(!hash.matches(Regex("[0-9a-f]{64}"))) return@withContext null
    if(file.isFile) BitmapFactory.decodeFile(file.path)?.let { return@withContext it }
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
internal suspend fun petArtwork(context: android.content.Context, api: AccountApi, hash: String, offline: Boolean): Bitmap? {
    if (!hash.matches(Regex("[0-9a-f]{64}"))) return null
    val directory = File(context.cacheDir, "krapet-assets").apply { mkdirs() }
    return loadArt(api, File(directory, "$hash.webp"), hash, offline)
}

@Composable
internal fun rememberItemArt(api:AccountApi,item:JSONObject,offline:Boolean):Bitmap? =
    rememberPetArt(api,item.optString("assetHash"),offline)

@Composable
internal fun rememberPetArt(api:AccountApi,hash:String,offline:Boolean):Bitmap? {
    val context=LocalContext.current
    val art by produceState<Bitmap?>(null,hash,offline) {
        value=null
        value = petArtwork(context, api, hash, offline)
    }
    return art
}
