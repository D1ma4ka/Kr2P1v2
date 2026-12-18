package ru.krapiva.app.account

import android.os.SystemClock
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalAutofillManager
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.credentials.CreatePasswordRequest
import androidx.credentials.CredentialManager
import androidx.credentials.exceptions.CreateCredentialException
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import ru.krapiva.app.BuildConfig
import ru.krapiva.app.R
import ru.krapiva.app.designsystem.*
import ru.krapiva.app.diary.CheckinVisibility
import ru.krapiva.app.diary.defaultCheckinVisibility
import ru.krapiva.app.diary.saveDefaultCheckinVisibility
import ru.krapiva.app.places.NearbyPreference
import ru.krapiva.app.places.NearbyRadiusDialog
import ru.krapiva.app.places.hasLocationPermission
import ru.krapiva.app.experience.LocalTraining
import ru.krapiva.app.experience.Training
import ru.krapiva.app.experience.TrainingGuide
import ru.krapiva.app.experience.TrainingHint
import ru.krapiva.app.experience.TrainingPage
import ru.krapiva.app.widgets.WidgetDestination
import ru.krapiva.app.widgets.WidgetSettings
import ru.krapiva.app.widgets.refreshWidgetData
import ru.krapiva.app.support.DiagnosticLifecycle
import ru.krapiva.app.support.Diagnostics
import ru.krapiva.app.support.FeedbackEntry
import ru.krapiva.app.home.LocalUpdateNotice
import ru.krapiva.app.home.LocalUpdateRefresh
import ru.krapiva.app.home.RecommendedUpdateNotice
import ru.krapiva.app.home.rememberAndroidUpdate

@Composable
fun AccountApp(model: AccountViewModel = viewModel(), reminderRequest: Pair<String,String>? = null, consumeReminder: () -> Unit = {}, profileLink: String? = null, consumeProfileLink: () -> Unit = {}, invitationId: String? = null, widgetRequest: WidgetDestination? = null, consumeWidget: () -> Unit = {}) {
    val state by model.state.collectAsStateWithLifecycle()
    val owner = state.profile?.optString("userId")
    DiagnosticLifecycle(model.api, owner)
    val widgetContext = LocalContext.current
    LaunchedEffect(owner, state.offline) {
        if (owner != null && !state.offline) {
            try { refreshWidgetData(model.api, widgetContext) }
            catch (error: Exception) { if (error is CancellationException) throw error }
        }
    }
    val training = remember(owner, model.api) { owner?.let { Training(model.api, it) } }
    LaunchedEffect(owner) {
        owner?.let(model::restoreDiscoveryCity)
    }
    LaunchedEffect(training, state.offline) {
        if (training != null && !state.offline) {
            try {
                training.load()
                if (training.enabled && !model.discoveryChoiceMade && model.discoveryCity == null) {
                    model.selectDiscoveryCity(training.preferences.discoveryCity())
                }
            } catch (error: Exception) {
                if (error is CancellationException) throw error
            }
        }
    }
    var updateRefresh by remember { mutableIntStateOf(0) }
    val update = rememberAndroidUpdate(model.api, updateRefresh)
    CompositionLocalProvider(LocalTraining provides training,
        LocalUpdateNotice provides update, LocalUpdateRefresh provides { updateRefresh++ }) {
        AccountContent(model, state, reminderRequest, consumeReminder, profileLink, consumeProfileLink, invitationId, widgetRequest, consumeWidget)
    }
}

@Composable
private fun AccountContent(model: AccountViewModel, state: AccountState, reminderRequest: Pair<String,String>?, consumeReminder: () -> Unit, profileLink: String?, consumeProfileLink: () -> Unit, invitationId: String?, widgetRequest: WidgetDestination?, consumeWidget: () -> Unit) {
    val owner = state.profile?.optString("userId")
    val training = LocalTraining.current
    var documentsOpen by remember(owner) { mutableStateOf(false) }
    LaunchedEffect(owner) {
        if (owner != null) {
            try {
                val status = model.api.json("v1/me/legal")
                if (status.getBoolean("approved") && !status.getBoolean("accepted")) documentsOpen = true
            } catch (e: kotlinx.coroutines.CancellationException) { throw e }
            catch (_: Exception) { /* Offline reading stays available; the server checks each publication. */ }
        }
    }
    if (documentsOpen) LegalDocuments(model.api, owner != null) { documentsOpen = false }
    LaunchedEffect(widgetRequest, owner, state.busy, documentsOpen) {
        if (widgetRequest != null && owner != null && !state.busy && !documentsOpen) {
            training?.close()
            when (widgetRequest) {
                WidgetDestination.SCANNER -> model.openScanner()
                WidgetDestination.NEW_CHECKIN -> model.openDiary("new")
                WidgetDestination.COLLECTIONS -> model.openDiary("COLLECTIONS")
                WidgetDestination.PET -> model.navigate(AccountScreen.PETS)
                WidgetDestination.STATISTICS -> model.openDiary("STATISTICS")
            }
            consumeWidget()
        }
    }
    if (training?.enabled == true && !documentsOpen && profileLink == null && widgetRequest == null && !state.busy) {
        LaunchedEffect(training.offerIntro, state.screen) {
            if (state.screen == AccountScreen.HOME && training.offerIntro && training.page == null) {
                training.open(TrainingPage.INTRO)
            }
        }
        TrainingGuide(model.api, training) { model.selectDiscoveryCity(it.discoveryCity()) }
    }
    val activity = LocalActivity.current
    LaunchedEffect(activity, state.profile?.optString("userId")) {
        if (activity != null && state.profile != null) {
            model.takeVerifiedCredentials()?.let { (email, password) ->
                try {
                    CredentialManager.create(activity).createCredential(activity, CreatePasswordRequest(email, password))
                } catch (_: CreateCredentialException) {
                    // Saving is optional and depends on the active Android credential provider.
                }
            }
        }
    }
    LaunchedEffect(reminderRequest,state.profile,state.busy) {
        val request=reminderRequest
        if(request!=null && state.profile!=null && !state.busy) {
            if(request.first==state.profile!!.optString("userId") && request.second in setOf("DRAFTS","COLLECTIONS"))model.openDiary(request.second)
            consumeReminder()
        }
    }
    var linkWaitedForSignIn by rememberSaveable(profileLink) { mutableStateOf(false) }
    var invitationOpen by rememberSaveable(owner) { mutableStateOf(false) }
    var qrFromInvitation by rememberSaveable(owner) { mutableStateOf<String?>(null) }
    LaunchedEffect(profileLink, owner, state.screen, state.busy) {
        if (profileLink != null && !state.busy) {
            if (owner == null && state.screen != AccountScreen.RESTORING) linkWaitedForSignIn = true
            if (owner != null && !linkWaitedForSignIn) {
                model.openSocialProfile(profileLink)
                consumeProfileLink()
            }
        }
    }
    if (profileLink != null && owner != null && linkWaitedForSignIn && !state.busy) {
        OpenInvitation(model.api, owner, profileLink, consumeProfileLink) {
            model.openSocialProfile(profileLink)
            consumeProfileLink()
        }
    }
    if (owner != null && invitationOpen) InviteFriends(model.api, owner, { invitationOpen = false }, {
        invitationOpen = false
        qrFromInvitation = state.screen.name
        model.navigate(AccountScreen.PROFILE_QR)
    }) {
        invitationOpen = false
        model.openFriendSearch()
    }
    val savedScreens = rememberSaveableStateHolder()
    val scroll = rememberScrollState()
    LaunchedEffect(state.screen) { scroll.scrollTo(0) }
    val authenticated = state.profile != null
    val autofill = LocalAutofillManager.current
    if (authenticated) HandleSetup(state, model)
    BackHandler(enabled = state.screen !in setOf(AccountScreen.WELCOME, AccountScreen.HOME, AccountScreen.RESTORING)) {
        if (!authenticated && !state.busy) autofill?.cancel()
        model.navigate(if (authenticated) AccountScreen.HOME else AccountScreen.WELCOME)
    }
    if(state.screen == AccountScreen.RESTORING && state.busy) {
        ru.krapiva.app.welcome.ClubSplash()
        return
    }
    val selected = when(state.screen) {
        AccountScreen.HOME -> ClubDestination.HOME
        AccountScreen.PETS, AccountScreen.PET_GUIDE -> ClubDestination.PETS
        AccountScreen.CATALOG -> ClubDestination.CATALOG
        AccountScreen.DIARY -> ClubDestination.PROFILE
        AccountScreen.SOCIAL -> ClubDestination.FEED
        else -> ClubDestination.PROFILE
    }
    val activitySection = when (state.screen) {
        AccountScreen.HOME -> "home"
        AccountScreen.PETS, AccountScreen.PET_GUIDE -> "pets"
        AccountScreen.CATALOG -> "catalog"
        AccountScreen.DIARY -> "diary"
        AccountScreen.SOCIAL -> "social"
        AccountScreen.PROFILE -> "profile"
        AccountScreen.VENUES -> "venues"
        AccountScreen.BADGES -> "badges"
        else -> null
    }
    SideEffect {
        Diagnostics.section = when (activitySection) {
            "venues" -> "places"
            "badges" -> "profile"
            null -> if (owner == null) "auth" else "profile"
            else -> activitySection
        }
    }
    LaunchedEffect(owner, activitySection) {
        if (owner != null && activitySection != null) {
            try {
                model.api.json("v1/me/activity", "POST", JSONObject().put("section", activitySection))
            } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
            }
        }
    }
    val navigation: @Composable ((() -> Unit) -> Unit) -> Unit = { guard ->
        ClubNavigation(selected,!state.busy) { destination -> guard {
            when(destination) {
                ClubDestination.HOME -> model.openHome()
                ClubDestination.PETS -> model.navigate(AccountScreen.PETS)
                ClubDestination.CATALOG -> model.navigate(AccountScreen.CATALOG)
                ClubDestination.FEED -> model.openFeedTab()
                ClubDestination.PROFILE -> model.navigate(AccountScreen.PROFILE)
            }
        } }
    }
    var helpAvailable by remember(owner) { mutableStateOf(true) }
    var suggestionsAvailable by remember(owner) { mutableStateOf(false) }
    LaunchedEffect(owner) {
        if (owner == null) return@LaunchedEffect
        try {
            val configuration = model.api.catalogGet("v1/client-settings").first
            if (configuration.has("helpCenter")) helpAvailable = configuration.getBoolean("helpCenter")
            suggestionsAvailable = configuration.optBoolean("helpCenter")
        } catch (failure: Exception) {
            if (failure is CancellationException) throw failure
        }
    }
    if (state.screen == AccountScreen.HELP && authenticated) {
        ru.krapiva.app.support.HelpCenter(model.api, suggestionsAvailable, { model.navigate(AccountScreen.SETTINGS) }) {
            when (it) {
                "home" -> model.openHome()
                "settings" -> model.navigate(AccountScreen.SETTINGS)
                "profile" -> model.navigate(AccountScreen.PROFILE)
                "diary" -> model.openDiary()
                "newCheckin" -> model.openDiary("new")
                "catalog" -> model.navigate(AccountScreen.CATALOG)
                "scanner" -> model.openScanner()
                "collections" -> model.openDiary("COLLECTIONS")
                "social" -> model.openSocial()
                "places" -> model.openVenues()
                "pets" -> model.navigate(AccountScreen.PETS)
                "badges" -> model.navigate(AccountScreen.BADGES)
            }
        }
        return
    }
    if(state.screen in setOf(AccountScreen.VENUES,AccountScreen.BADGES) && authenticated) {
        CompositionLocalProvider(androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner provides model.catalogOwner) {
            if (state.screen == AccountScreen.VENUES) {
                val userId = state.profile!!.getString("userId")
                savedScreens.SaveableStateProvider("places-$userId") {
                    ru.krapiva.app.places.PlacesApp(model.api,userId,model.placesRequest,model.venueId,{model.navigate(model.placesReturn)},model::checkinAt,model::sessionExpired,
                        chooseCityOnEntry = model.chooseCityOnPlacesEntry, onDiscoveryCity = model::selectDiscoveryCity,
                        initialArea = model.initialArea, initialCity = model.discoveryCity?.let { city ->
                            JSONObject().put("city", city.name).put("latitude", city.center?.latitude).put("longitude", city.center?.longitude)
                        },
                        openMenuPosition = model::openMenuPosition, onMenuCheckin = model::checkinFromMenu, uploadCorrection = model::upload) { navigation { it() } }
                }
            }
            else ru.krapiva.app.badges.BadgesApp(model.api,{model.navigate(AccountScreen.PROFILE)},model::sessionExpired, handle = state.profile?.text("handle")?.takeIf(String::isNotBlank)) {navigation {it()}}
        }
        return
    }
    if (state.screen in setOf(AccountScreen.PETS, AccountScreen.PET_GUIDE) && authenticated) {
        val owner = state.profile!!.getString("userId")
        val review = state.screen == AccountScreen.PET_GUIDE
        savedScreens.SaveableStateProvider("pets-$owner-$review") {
            ru.krapiva.app.pets.PetScreen(model.api, owner, model::sessionExpired, reviewGuide = review,
                onGuideFinished = { model.navigate(AccountScreen.PETS) }, handle = state.profile?.text("handle")?.takeIf(String::isNotBlank)) { navigation { it() } }
        }
        return
    }
    if (state.screen == AccountScreen.HOME && authenticated) {
        CompositionLocalProvider(androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner provides model.catalogOwner) {
            savedScreens.SaveableStateProvider("home-${state.profile!!.getString("userId")}") {
            ru.krapiva.app.home.HomeApp(model.api,state.profile!!,state.avatar,
                { model.openDiary("new") },{ model.openDiary() },model::openOwnCheckin,model::openSocial,model::openFriends,
                { model.navigate(AccountScreen.PROFILE) },{ model.navigate(AccountScreen.SETTINGS) },model::sessionExpired,
                onScanner = model::openScanner,
                bottomBar = { navigation { it() } }, onPlaces = model::openDiscoveryArea,
                onCity = model::selectDiscoveryCity, discoveryCity = model.discoveryCity,
                onVenue = { model.openVenues(it) }, onSubscriptions = { model.navigate(AccountScreen.SUBSCRIPTIONS) })
            }
        }
        return
    }
    if (state.screen == AccountScreen.SUBSCRIPTIONS && authenticated) {
        ru.krapiva.app.organizations.SubscriptionsScreen(model.api, model::openHome,
            { model.openVenues(it) }, model::openBrewery, model::sessionExpired)
        return
    }
    if (state.screen == AccountScreen.PROFILE_QR && authenticated) {
        ProfileQrScreen(state, model) {
            val destination = qrFromInvitation
            qrFromInvitation = null
            if (destination == AccountScreen.SOCIAL.name) model.openFriends() else model.navigate(AccountScreen.PROFILE)
        }
        return
    }
    if(state.screen == AccountScreen.PROFILE && authenticated) {
        savedScreens.SaveableStateProvider("profile-$owner") {
            ClubProfile(state, model) { navigation { it() } }
        }
        return
    }
    if (state.screen == AccountScreen.CATALOG && authenticated) {
        CompositionLocalProvider(androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner provides model.catalogOwner) {
            val menuVenue = model.menuPositionVenue
            val shortcut = model.catalogReturn != null || menuVenue != null
            savedScreens.SaveableStateProvider("catalog-$owner-$shortcut") {
            ru.krapiva.app.catalog.CatalogApp(model.api, state.profile!!.getString("userId"), model::upload,
                model::returnFromCatalog, model::sessionExpired,
                onHome = model::openHome, onCheckin = { if (menuVenue != null) model.checkinFromMenu(it, menuVenue) else model.openDiary("new", it) }, requestedPosition = model.catalogPosition,
                consumePosition = model::consumeCatalogPosition,onOwnCheckin = model::openOwnCheckin, bottomBar = { navigation { it() } },
                onSettings = {model.navigate(AccountScreen.SETTINGS)}, standalonePosition = shortcut,
                requestedBrewery = model.catalogBrewery, consumeBrewery = model::consumeCatalogBrewery,
                requestedScanner = model.catalogScannerRequested, consumeScanner = model::consumeScanner,
                onVenue = { model.openVenues(it) }, onPeople = model::openFriendSearch)
            }
        }
        return
    }
    if (state.screen == AccountScreen.SOCIAL && authenticated) {
        val shortcut = model.socialReturn != null
        CompositionLocalProvider(androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner provides model.catalogOwner) {
            savedScreens.SaveableStateProvider("social-$owner-$shortcut") {
                ru.krapiva.app.social.SocialApp(model.api, state.profile!!.getString("userId"), model::openHome,
                    { model.navigate(AccountScreen.PROFILE) }, model::openPosition, model::sessionExpired,
                    initialTarget = model.socialTargetId.takeIf { shortcut },
                    request = if (shortcut) model.socialRequest else 0,
                    initialPage = if (shortcut) model.socialPage else ru.krapiva.app.social.SocialPage.FEED,
                    bottomBar = { navigation { it() } },
                    onSettings = { model.navigate(AccountScreen.SETTINGS) }, onVenue = { model.openVenues(it) },
                    onInviteFriends = { invitationOpen = true },
                    onBrewery = model::openBrewery, feedTab = !shortcut,
                    onExitEntry = (model::returnFromSocial).takeIf { shortcut })
            }
        }
        return
    }
    if (state.screen == AccountScreen.DIARY && authenticated) {
        val shortcut = model.diaryShortcut
        CompositionLocalProvider(androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner provides model.catalogOwner) {
            savedScreens.SaveableStateProvider("diary-$owner-$shortcut") {
                ru.krapiva.app.diary.DiaryApp(model.api, state.profile!!.getString("userId"),
                    if (shortcut) model.diaryRequest else 0, if (shortcut) model.diaryEntry else "DIARY",
                    model.diaryPosition.takeIf { shortcut }, model::upload,
                    { model.navigate(AccountScreen.PROFILE) }, { model.navigate(AccountScreen.CATALOG) },
                    model::openPosition, model::sessionExpired, onSocial = model::openSocial,
                    onHome = model::openHome, bottomBar = navigation, venue = model.diaryVenue.takeIf { shortcut },
                    onVenue = { model.openVenues(it) }, onBadges = { model.navigate(AccountScreen.BADGES) },
                    onPlaces = { model.openVenues() }, returnFromMenu = (model::returnToMenu).takeIf { model.diaryReturnsToMenu },
                    onSocialProfile = model::openSocialProfile,
                    initialFilters = if (shortcut) model.diaryFilters else ru.krapiva.app.diary.DiaryFilters(),
                    returnToProfile = shortcut && model.diaryReturnToProfile,
                    onExitEntry = (model::returnFromDiary).takeIf { shortcut }, diaryTab = !shortcut)
            }
        }
        return
    }
    KraPivaBackdrop(authPattern = state.screen in setOf(AccountScreen.LOGIN, AccountScreen.REGISTER)) {
        Box {
        if (state.screen == AccountScreen.WELCOME) ru.krapiva.app.welcome.WelcomeBeerBackground(Modifier.matchParentSize())
        Column(Modifier.safeDrawingPadding().imePadding()) {
            BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
            val welcome = state.screen == AccountScreen.WELCOME
            Column(Modifier.fillMaxSize().verticalScroll(scroll)
                .then(if (welcome) Modifier.heightIn(min = maxHeight) else Modifier).padding(24.dp),
                verticalArrangement = if (welcome) Arrangement.SpaceBetween else Arrangement.spacedBy(16.dp)) {
                when (state.screen) {
                    AccountScreen.LOGIN, AccountScreen.REGISTER -> key(state.screen) { AuthBrand(animateBeer = true) }
                    AccountScreen.FORGOT, AccountScreen.RESET, AccountScreen.RESTORING -> AuthBrand(animateBeer = false)
                    else -> Unit
                }
                state.error?.let {
                    val message = if (!authenticated) visibleAuthError(it) else it
                    Text(message, color = MaterialTheme.colorScheme.error, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Assertive })
                    if (authenticated && state.screen != AccountScreen.SETTINGS) {
                        if (helpAvailable) TextButton({ model.navigate(AccountScreen.HELP) }) { Text("Помощь и поддержка") }
                        FeedbackEntry(model.api)
                    }
                }
                LocalUpdateNotice.current?.takeIf { it.mandatory }?.let { RecommendedUpdateNotice(it) }
                state.notice?.let { Text(it, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) }
                if (state.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                key(state.screen) {
                    when (state.screen) {
                        AccountScreen.RESTORING -> { Title(if (state.error != null && !state.busy) "Не удалось восстановить сессию" else "Восстанавливаем сессию")
                            if (!state.busy) { Action("Повторить", true, model::restore)
                                ClearLocalAction("Очистить локальную сессию",true,model::clearLocally) } }
                        AccountScreen.WELCOME -> Welcome(state, model)
                        AccountScreen.LOGIN, AccountScreen.REGISTER, AccountScreen.VERIFY,
                        AccountScreen.FORGOT, AccountScreen.RESET -> AuthForm(state, model,
                            profileLink?.let { ProfileLink(it, invitationId) })
                        AccountScreen.PROFILE -> Profile(state, model)
                        AccountScreen.EDIT -> key(owner, state.profile?.optInt("version")) { ProfileEditor(state, model) }
                        AccountScreen.SETTINGS -> Settings(state, model, helpAvailable) {
                            savedScreens.removeState("pets-${state.profile?.optString("userId")}-true")
                            model.navigate(AccountScreen.PET_GUIDE)
                        }
                        AccountScreen.CATALOG, AccountScreen.DIARY, AccountScreen.SOCIAL, AccountScreen.HOME, AccountScreen.VENUES, AccountScreen.BADGES, AccountScreen.PETS, AccountScreen.PET_GUIDE, AccountScreen.PROFILE_QR, AccountScreen.SUBSCRIPTIONS, AccountScreen.HELP -> Unit
                    }
                }
            }
            }
            if (authenticated) navigation { it() }
        }
        }
    }
    state.fullPhoto?.let { photo -> AlertDialog(onDismissRequest = model::closePhoto,
        title = { Text("Фото профиля") }, text = { Image(photo.asImageBitmap(), "Просмотр фото", Modifier.fillMaxWidth()) },
        confirmButton = { TextButton(model::closePhoto) { Text("Закрыть") } }) }
}
@Composable internal fun NavigationMark(label: String, color: Color) {
    Canvas(Modifier.size(24.dp)) {
        val w = size.width; val h = size.height; val stroke = Stroke(w * .075f)
        when (label) {
            "Главная" -> drawPath(Path().apply { moveTo(w*.12f,h*.45f); lineTo(w*.5f,h*.12f); lineTo(w*.88f,h*.45f); moveTo(w*.24f,h*.38f); lineTo(w*.24f,h*.88f); lineTo(w*.76f,h*.88f); lineTo(w*.76f,h*.38f) }, color, style = stroke)
            "Каталог" -> {
                drawRect(color, Offset(w*.2f,h*.14f), Size(w*.6f,h*.72f), style = stroke)
                for (y in listOf(.32f,.5f,.68f)) drawLine(color, Offset(w*.33f,h*y), Offset(w*.67f,h*y), w*.06f)
            }
            "Чекин" -> { drawLine(color, Offset(w*.2f,h*.5f), Offset(w*.8f,h*.5f),w*.08f); drawLine(color, Offset(w*.5f,h*.2f), Offset(w*.5f,h*.8f),w*.08f) }
            "Бары" -> {
                drawPath(Path().apply { moveTo(w*.5f,h*.92f); cubicTo(w*.12f,h*.52f,w*.08f,h*.12f,w*.5f,h*.12f); cubicTo(w*.92f,h*.12f,w*.88f,h*.52f,w*.5f,h*.92f) },color,style=stroke)
                drawCircle(color,w*.1f,Offset(w*.5f,h*.37f),style=stroke)
            }
            else -> { drawCircle(color,w*.17f,Offset(w*.5f,h*.28f),style=stroke); drawArc(color,180f,180f,false,Offset(w*.16f,h*.56f),Size(w*.68f,h*.62f),style=stroke) }
        }
    }
}
@Composable internal fun Title(value: String) { Text(value, style = MaterialTheme.typography.headlineMedium, modifier = Modifier.semantics { heading() }) }
@Composable internal fun Action(label: String, enabled: Boolean, onClick: () -> Unit) {
    Button(onClick, Modifier.fillMaxWidth().heightIn(min = 52.dp), enabled = enabled) { Text(label) }
}
@Composable internal fun Link(label: String, enabled: Boolean = true, onClick: () -> Unit) {
    OutlinedButton(onClick, enabled = enabled, modifier = Modifier.heightIn(min = 48.dp)) { Text(label) }
}
@Composable private fun Welcome(state: AccountState, model: AccountViewModel) {
    Column(Modifier.fillMaxWidth(),horizontalAlignment = Alignment.CenterHorizontally,verticalArrangement = Arrangement.spacedBy(12.dp)) {
        AuthBrand(animateBeer = true)
        Text("Твоя пивная история",style = MaterialTheme.typography.headlineMedium,textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        Text("Вкус. Впечатления. Люди.",color = KraPivaColors.Amber)
    }
    Column(Modifier.fillMaxWidth().padding(top = 24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Action("Создать аккаунт", !state.busy) { model.navigate(AccountScreen.REGISTER) }
        Action("Войти", !state.busy) { model.navigate(AccountScreen.LOGIN) }
    }
}
/** Exact approved wordmark, on its original dark ground in both themes. */
@Composable private fun AuthBrand(animateBeer: Boolean = false) {
    Surface(Modifier.fillMaxWidth(), color = Color(0xFF1B211E), shape = ClubTokens.CardShape) {
        Image(painterResource(R.drawable.krapiva_logo), "Логотип KraPiva",
            Modifier.padding(12.dp).fillMaxWidth().aspectRatio(940f / 240f).testTag("auth-logo"),
            contentScale = ContentScale.Fit)
    }
    if (animateBeer) {
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
            ClubBeer(Modifier.size(width = 136.dp, height = 172.dp).testTag("auth-beer"))
        }
    }
    Text("Крафтовое сообщество · 18+", style = MaterialTheme.typography.labelSmall, color = KraPivaColors.Muted)
}
@Composable internal fun Input(label: String, value: String, enabled: Boolean = true, password: Boolean = false,
    keyboard: KeyboardType = KeyboardType.Text, singleLine: Boolean = true, autofill: ContentType? = null,
    readOnly: Boolean = false, capitalization: KeyboardCapitalization = KeyboardCapitalization.None,
    error: String? = null, leadingIcon: (@Composable () -> Unit)? = null, onChange: (String) -> Unit) {
    val modifier = if (autofill == null) Modifier else Modifier.semantics { contentType = autofill }
    OutlinedTextField(value, onChange, modifier = modifier.fillMaxWidth(), enabled = enabled,
        label = { Text(label) }, singleLine = singleLine, readOnly = readOnly, leadingIcon = leadingIcon,
        minLines = if (singleLine) 1 else 3, maxLines = if (singleLine) 1 else 6,
        isError = error != null, supportingText = if (error == null) null else { { Text(error) } },
        keyboardOptions = KeyboardOptions(capitalization = capitalization, keyboardType = if (password) KeyboardType.Password else keyboard,
            autoCorrectEnabled = !password && autofill == null && keyboard == KeyboardType.Text),
        visualTransformation = if (password) PasswordVisualTransformation() else VisualTransformation.None)
}
@Composable private fun AuthForm(state: AccountState, model: AccountViewModel, link: ProfileLink?) {
    var email by rememberSaveable { mutableStateOf(state.authEmail) }; var password by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }; var name by rememberSaveable { mutableStateOf("") }
    var token by remember { mutableStateOf("") }; var adult by rememberSaveable { mutableStateOf(false) }
    var registrationError by remember { mutableStateOf<String?>(null) }
    val screen = state.screen; val enabled = !state.busy
    val autofillManager = LocalAutofillManager.current
    val focus = LocalFocusManager.current
    Title(when(screen) { AccountScreen.LOGIN -> "Вход"; AccountScreen.REGISTER -> "Новый аккаунт"; AccountScreen.VERIFY -> "Подтвердите почту"; AccountScreen.RESET -> "Новый пароль"; else -> "Восстановление доступа" })
    if (screen == AccountScreen.REGISTER) {
        var showDocuments by remember { mutableStateOf(false) }
        Link("Документы и правила") { showDocuments = true }
        if (showDocuments) LegalDocuments(model.api, false) { showDocuments = false }
        Input("Никнейм", name, enabled) { name = it }
        Link("Проверить никнейм", enabled && UserHandle.valid(name)) { model.checkHandle(name) }
    }
    if (screen in setOf(AccountScreen.LOGIN, AccountScreen.REGISTER, AccountScreen.FORGOT, AccountScreen.RESET)) {
        val emailHint = when (screen) {
            AccountScreen.LOGIN -> ContentType.Username + ContentType.EmailAddress
            AccountScreen.REGISTER -> ContentType.NewUsername + ContentType.EmailAddress
            else -> ContentType.EmailAddress
        }
        Input(if (screen == AccountScreen.LOGIN) "Почта или никнейм" else "E-mail", email, enabled,
            error = if (screen in setOf(AccountScreen.FORGOT, AccountScreen.RESET) &&
                email.isNotBlank() && !AuthValidation.email(email)) "Введите корректный e-mail" else null,
            keyboard = KeyboardType.Email, autofill = emailHint) { email = it.replace("\n", "").replace("\r", "").take(254) }
    }
    if (screen in setOf(AccountScreen.LOGIN, AccountScreen.REGISTER, AccountScreen.RESET)) {
        Input("Пароль — от 8 символов", password, enabled, password = true,
            autofill = if (screen == AccountScreen.LOGIN) ContentType.Password else ContentType.NewPassword) { password = it }
    }
    if (screen in setOf(AccountScreen.REGISTER, AccountScreen.RESET)) {
        Input("Повторите пароль", confirm, enabled, password = true, autofill = ContentType.NewPassword) { confirm = it }
    }
    if (screen == AccountScreen.VERIFY) {
        Text("Мы отправили код на вашу почту")
        Text(state.authEmail, modifier = Modifier.fillMaxWidth().testTag("verification-email"))
    }
    if (screen in setOf(AccountScreen.VERIFY, AccountScreen.RESET)) {
        Input("Код из 6 цифр", token, enabled, keyboard = KeyboardType.Number) { token = EmailVerificationCode.input(it) }
    }
    if (screen == AccountScreen.REGISTER) Row(Modifier.fillMaxWidth().heightIn(min = 48.dp)
        .toggleable(adult, enabled = enabled, role = Role.Checkbox) { adult = it }, verticalAlignment = Alignment.CenterVertically) {
        Checkbox(adult, null, enabled = enabled); Text("Подтверждаю, что мне исполнилось 18 лет", Modifier.weight(1f))
    }
    when(screen) {
        AccountScreen.LOGIN -> {
            Action("Войти", enabled && email.isNotBlank() && password.isNotEmpty()) {
                focus.clearFocus()
                model.login(email, password) { autofillManager?.commit() }
            }
            Link("Забыли пароль?", enabled) {
                autofillManager?.cancel()
                model.navigate(AccountScreen.FORGOT)
            }
        }
        AccountScreen.REGISTER -> {
            Text("Профиль изначально закрыт. После входа вы сможете открыть его для поиска в редакторе профиля.")
            registrationError?.let { Text(it, color = MaterialTheme.colorScheme.error,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Assertive }) }
            Button(onClick = {
                registrationError = AuthValidation.registrationError(email, name, password, confirm, adult)
                if (registrationError == null) {
                    focus.clearFocus()
                    // Defer saving to Credential Manager until the email is verified.
                    autofillManager?.cancel()
                    model.register(email, password, name, adult, link)
                }
            }, modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
                enabled = enabled && AuthValidation.registrationReady(email, name, password, confirm, adult),
                colors = ButtonDefaults.buttonColors(containerColor = ClubTokens.Amber, contentColor = ClubTokens.OnAmber,
                    disabledContainerColor = Color(0xFF676B69), disabledContentColor = Color.White)) {
                Text("Зарегистрироваться")
            }
            Link("Продолжить регистрацию по коду", enabled && AuthValidation.email(email)) {
                autofillManager?.cancel()
                model.mail(email, false)
            }
        }
        AccountScreen.VERIFY -> {
            val deadline = state.resendAvailableAt
            fun remainingSeconds() = ((deadline - SystemClock.elapsedRealtime()).coerceAtLeast(0) + 999) / 1000
            var seconds by remember(deadline) { mutableLongStateOf(remainingSeconds()) }
            LaunchedEffect(deadline) {
                while (seconds > 0) {
                    delay(1_000)
                    seconds = remainingSeconds()
                }
            }
            Action("Подтвердить", enabled && EmailVerificationCode.isComplete(token) && state.authEmail.isNotBlank()) {
                focus.clearFocus()
                model.verifyCode(state.authEmail, token)
            }
            val resendLabel = if (seconds > 0) "Отправить код снова · ${seconds} с" else "Отправить код снова"
            Link(resendLabel, enabled && seconds == 0L && state.authEmail.isNotBlank()) {
                token = ""
                model.mail(state.authEmail, false)
            }
        }
        AccountScreen.FORGOT -> Action("Получить код", enabled && AuthValidation.email(email)) { model.mail(email, true) }
        AccountScreen.RESET -> {
            if (password.isNotEmpty() && !AuthValidation.password(password)) Text(if (AuthValidation.passwordLength(password) > 128) "Пароль слишком длинный" else "Пароль — от 8 символов", color = MaterialTheme.colorScheme.error)
            if (confirm.isNotEmpty() && confirm != password) Text("Пароли должны совпадать", color = MaterialTheme.colorScheme.error)
            Action("Сменить пароль", enabled && AuthValidation.email(email) && EmailVerificationCode.isComplete(token) && AuthValidation.password(password) && confirm == password) { model.reset(email, token, password) }
            Link("Отправить код снова", enabled && AuthValidation.email(email)) { model.mail(email, true); token = "" }
        }
        else -> Unit
    }
    if (screen != AccountScreen.VERIFY) Link("Назад", enabled) {
        autofillManager?.cancel()
        model.navigate(AccountScreen.WELCOME)
    }
}
private fun JSONObject.text(key: String): String = if (isNull(key)) "" else optString(key)
@Composable private fun Profile(state: AccountState, model: AccountViewModel) {
    val p = state.profile ?: return
    state.cover?.let { Image(it.asImageBitmap(), "Обложка профиля", Modifier.fillMaxWidth().height(144.dp).clickable { model.viewPhoto("coverAssetId") }, contentScale = ContentScale.Crop) }
    state.avatar?.let { Image(it.asImageBitmap(), "Аватар профиля", Modifier.size(96.dp).clickable { model.viewPhoto("avatarAssetId") }, contentScale = ContentScale.Crop) }
    if (state.avatar == null) BeerHero(Modifier.size(72.dp), forceReducedMotion = true)
    Title(p.text("displayName"))
    Text(listOf(p.text("firstName"), p.text("lastName")).filter { it.isNotBlank() }.joinToString(" "))
    Text(listOf(p.text("city"), p.text("country")).filter { it.isNotBlank() }.joinToString(", "), color = KraPivaColors.Muted)
    if (p.text("bio").isNotBlank()) Text(p.text("bio"))
    if (p.text("gender").isNotBlank()) Text("Пол: ${p.text("gender")}")
    ProfileLinks(p)
    Text("Публичность: ${visibilityLabel(p.text("profileVisibility"))}", color = KraPivaColors.Muted)
    if (state.offline) Text("Сохранённая копия · изменения требуют сети", color = KraPivaColors.Amber)
    Action("Обновить", !state.busy, model::refresh)
    Action("Редактировать профиль", !state.busy && !state.offline) { model.navigate(AccountScreen.EDIT) }
    ru.krapiva.app.diary.ProfileDiarySummary(model.api) { model.openDiary(it) }
    Action("Друзья и лента", !state.busy && !state.offline) { model.openSocial() }
    Link("Настройки аккаунта", !state.busy) { model.navigate(AccountScreen.SETTINGS) }
}
private fun visibilityLabel(value: String) = when(value) { "public" -> "Все пользователи"; "friends" -> "Друзья"; else -> "Только я" }
@Composable private fun Settings(state: AccountState, model: AccountViewModel, helpAvailable: Boolean, openPetGuide: () -> Unit) {
    var deleteDialog by remember { mutableStateOf(false) }
    var licenses by remember {mutableStateOf(false)}
    val licenseContext = androidx.compose.ui.platform.LocalContext.current
    val radius = remember(licenseContext) { NearbyPreference(licenseContext) }
    var radiusDialog by rememberSaveable { mutableStateOf(false) }
    var privacyInfo by rememberSaveable { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    var checkinVisibility by remember { mutableStateOf<CheckinVisibility?>(null) }
    var savingVisibility by remember { mutableStateOf(false) }
    var visibilityError by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(state.profile?.optString("userId")) {
        try { checkinVisibility = model.api.defaultCheckinVisibility() }
        catch (error: Exception) {
            if (error is CancellationException) throw error
            visibilityError = "Не удалось открыть настройку видимости."
        }
    }
    if (radiusDialog) NearbyRadiusDialog(radius.radius, { radiusDialog = false }) {
        radius.select(it)
        radiusDialog = false
    }
    if (privacyInfo) AlertDialog(
        onDismissRequest = { privacyInfo = false },
        title = { Text("Данные и конфиденциальность") },
        text = {
            Text("Профиль, опубликованные чекины и выбранные фотографии хранятся в аккаунте. " +
                "Доступ к ним зависит от настроек профиля и каждого чекина. Геопозиция используется " +
                "для поиска мест. Другим пользователям доступны город, указанный в профиле, и места " +
                "из видимых им чекинов. Черновики и настройки этого устройства сохранены локально. " +
                "Запрос на удаление аккаунта доступен в этом разделе.")
        },
        confirmButton = { TextButton({ privacyInfo = false }) { Text("Закрыть") } },
    )
    if(licenses)AlertDialog(onDismissRequest={licenses=false},title={Text("Лицензии и источники")},text={
        val notices=remember {licenseContext.assets.open("map-notices.txt").bufferedReader().use {it.readText()}}
        val handler = LocalUriHandler.current
        Column(Modifier.heightIn(max = 360.dp).verticalScroll(rememberScrollState())) {
            TextButton({ runCatching { handler.openUri("https://yandex.ru/legal/maps_api/ru/") } }) {
                Text("Условия использования Яндекс Карт")
            }
            Text(notices)
            TextButton({ runCatching { handler.openUri("https://www.geonames.org/about.html") } }) {
                Text("Справочник городов · GeoNames · CC BY 4.0")
            }
        }
    },confirmButton={TextButton({licenses=false}){Text("Закрыть")}})
    Title("Настройки")
    Text("Профиль", style = MaterialTheme.typography.titleLarge)
    OutlinedButton({ model.navigate(AccountScreen.EDIT) }, Modifier.fillMaxWidth().heightIn(min = 48.dp),
        enabled = !state.busy && !state.offline) { Text("Имя, аватар и информация о себе") }
    val training = LocalTraining.current
    if (training?.enabled == true) {
        var trainingNotice by remember { mutableStateOf<String?>(null) }
        Text("Знакомство и предпочтения", style = MaterialTheme.typography.titleMedium)
        OutlinedButton({ training.open(TrainingPage.PREFERENCES) }, Modifier.fillMaxWidth(), enabled = !state.offline) {
            Text("Интересующие стили и город")
        }
        TextButton({ training.open(TrainingPage.INTRO) }, enabled = !state.offline) { Text("Повторить знакомство") }
        TextButton({
            scope.launch {
                try { training.replayHints(); trainingNotice = "Подсказки снова включены." }
                catch (error: Exception) {
                    if (error is CancellationException) throw error
                    trainingNotice = "Не удалось сохранить выбор."
                }
            }
        }) { Text("Перезапустить подсказки") }
        TextButton({
            scope.launch {
                try { training.hideHints(); trainingNotice = "Подсказки скрыты." }
                catch (error: Exception) {
                    if (error is CancellationException) throw error
                    trainingNotice = "Не удалось сохранить выбор."
                }
            }
        }) { Text("Пропустить подсказки") }
        trainingNotice?.let { Text(it) }
    }
    OutlinedButton(openPetGuide, Modifier.fillMaxWidth(), enabled = !state.busy) { Text("Знакомство с питомцем") }
    Text("Конфиденциальность", style = MaterialTheme.typography.titleLarge)
    OutlinedButton(model::openBlockedUsers, Modifier.fillMaxWidth().heightIn(min = 48.dp),
        enabled = !state.busy && !state.offline) { Text("Заблокированные пользователи") }
    TrainingHint("privacy", "Настрой видимость профиля и отдельно выбери, кто видит новые записи дневника.")
    OutlinedButton({ model.navigate(AccountScreen.EDIT) }, Modifier.fillMaxWidth().heightIn(min = 48.dp),
        enabled = !state.busy && !state.offline) { Text("Видимость профиля и фото") }
    ru.krapiva.app.diary.CheckinTaggingSetting(model.api)
    ru.krapiva.app.social.TasteVisibilitySetting(model.api, model::sessionExpired)
    Text("Кто видит новые чекины", style = MaterialTheme.typography.titleMedium)
    Text("Выбор применяется на этом устройстве. Видимость отдельной записи можно изменить перед публикацией.")
    visibilityError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
    checkinVisibility?.let { current ->
        Column(Modifier.selectableGroup()) {
            for (option in CheckinVisibility.entries) {
                SettingsRadio(option.label, option == current, enabled = !savingVisibility) {
                    savingVisibility = true
                    scope.launch {
                        try {
                            model.api.saveDefaultCheckinVisibility(option)
                            checkinVisibility = option
                            visibilityError = null
                        } catch (error: Exception) {
                            if (error is CancellationException) throw error
                            visibilityError = "Не удалось сохранить видимость."
                        } finally {
                            savingVisibility = false
                        }
                    }
                }
            }
        }
    }
    Text("Внешний вид", style = MaterialTheme.typography.titleLarge)
    val theme = LocalThemeMode.current
    val selectTheme = LocalThemeSelection.current
    Column(Modifier.selectableGroup()) {
        val options = listOf(
            ThemeMode.SYSTEM to "Системная",
            ThemeMode.LIGHT to "Светлая",
            ThemeMode.DARK to "Тёмная",
        )
        for ((mode, label) in options) {
            SettingsRadio(label, theme == mode) { selectTheme(mode) }
        }
    }
    Text("Геолокация", style = MaterialTheme.typography.titleLarge)
    Text(if (hasLocationPermission(licenseContext)) "Доступ к геопозиции разрешён" else "Доступ к геопозиции выключен")
    OutlinedButton({ model.openVenues() }, Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text("Карта и текущая геопозиция") }
    OutlinedButton({ model.openVenueCities() }, Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text("Выбрать город вручную") }
    OutlinedButton({ radiusDialog = true }, Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text("Радиус · ${radius.radius} км") }
    WidgetSettings(model.api)
    Text("Уведомления", style = MaterialTheme.typography.titleLarge)
    OutlinedButton({ model.openDiary("NOTIFICATIONS") }, Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text("Открыть центр уведомлений") }
    ru.krapiva.app.moderation.CorrectionsEntry(model.api)
    Text("Аккаунт", style = MaterialTheme.typography.titleLarge)
    state.profile?.text("email")?.let { Text(it) }
    Action("Выйти из аккаунта", !state.busy, model::logout)
    if (state.error != null || state.offline) ClearLocalAction("Очистить данные на этом телефоне",!state.busy,model::clearLocally)
    Link("Запросить удаление аккаунта", !state.busy) { deleteDialog = true }
    Text("Помощь", style = MaterialTheme.typography.titleLarge)
    if (helpAvailable) OutlinedButton({ model.navigate(AccountScreen.HELP) }, Modifier.fillMaxWidth()) {
        Text("Помощь и поддержка")
    }
    FeedbackEntry(model.api, offerConsent = true)
    Text("О приложении", style = MaterialTheme.typography.titleLarge)
    Text("KraPiva ${BuildConfig.VERSION_NAME}")
    var showDocuments by remember { mutableStateOf(false) }
    Link("Документы и правила") { showDocuments = true }
    if (showDocuments) LegalDocuments(model.api, true) { showDocuments = false }
    Link("Данные и конфиденциальность") { privacyInfo = true }
    Link("Лицензии и источники") { licenses = true }
    if (deleteDialog) {
        var password by remember { mutableStateOf("") }
        AlertDialog(onDismissRequest = { deleteDialog = false }, title = { Text("Удалить аккаунт?") },
        text = { Column {
            Text("Сразу после подтверждения вы выйдете со всех устройств. Профиль, публикации, фотографии, питомец, инвентарь и кошелёк подлежат удалению. На этом телефоне будут очищены черновики и подборки аккаунта.")
            Input("Текущий пароль", password, true, password = true) { password = it }
        } },
        confirmButton = { TextButton({ model.deleteAccount(password); deleteDialog = false }, enabled = password.isNotEmpty()) { Text("Отправить запрос") } },
        dismissButton = { TextButton({ deleteDialog = false }) { Text("Отмена") } })
    }
}

@Composable
private fun SettingsRadio(label: String, selected: Boolean, enabled: Boolean = true, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp)
            .selectable(selected, enabled = enabled, role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        RadioButton(selected = selected, onClick = null, enabled = enabled)
        Text(label)
    }
}

@Composable private fun ClearLocalAction(label:String,enabled:Boolean,clear:()->Unit) {
    var confirm by remember {mutableStateOf(false)}
    Link(label,enabled){confirm=true}
    if(confirm)AlertDialog(onDismissRequest={confirm=false},title={Text("Очистить данные устройства?")},
        text={Text("Удалятся локальные черновики, подборки, история поиска и напоминания всех аккаунтов на этом устройстве. Восстановление этих данных с сервера пока не предусмотрено. Серверные записи сохранятся.")},
        confirmButton={TextButton({confirm=false;clear()}){Text("Удалить локальные данные")}},
        dismissButton={TextButton({confirm=false}){Text("Отмена")}})
}
