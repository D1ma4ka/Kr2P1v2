package ru.krapiva.app.account

import android.app.Application
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.SystemClock
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONObject
import ru.krapiva.app.places.DiscoveryCity
import androidx.compose.runtime.mutableStateOf
import java.io.IOException

enum class AccountScreen { RESTORING, WELCOME, LOGIN, REGISTER, VERIFY, FORGOT, RESET, PROFILE, SUBSCRIPTIONS, PROFILE_QR, EDIT, SETTINGS, CATALOG, DIARY, SOCIAL, HOME, VENUES, BADGES, PETS, PET_GUIDE, HELP }
data class AccountState(
    val authEmail: String = "", val screen: AccountScreen = AccountScreen.RESTORING, val busy: Boolean = false,
    val error: String? = null, val notice: String? = null, val profile: JSONObject? = null,
    val resendAvailableAt: Long = 0L,
    val avatar: Bitmap? = null, val cover: Bitmap? = null, val offline: Boolean = false, val fullPhoto: Bitmap? = null, val catalogPosition: String? = null,
)
internal const val verificationResendDelayMillis = 60_000L
private const val pendingProfilePhotoEditor = "pendingProfilePhotoEditor"

class AccountViewModel(
    application: Application,
    private val savedState: SavedStateHandle = SavedStateHandle(),
) : AndroidViewModel(application) {
    private val store = AccountStore(application)
    val api = AccountApi(store)
    // Retained with the account across Activity recreation, cleared on every session change.
    val catalogOwner = object : androidx.lifecycle.ViewModelStoreOwner {
        override val viewModelStore = androidx.lifecycle.ViewModelStore()
    }
    var socialRequest by mutableIntStateOf(0); private set
    var socialTargetId: String? = null; private set
    var socialPage = ru.krapiva.app.social.SocialPage.FEED; private set
    var socialReturn by mutableStateOf<AccountScreen?>(null)
        private set
    private fun openSocialShortcut(page: ru.krapiva.app.social.SocialPage, id: String? = null) {
        if (mutable.value.busy) return
        if (mutable.value.screen != AccountScreen.SOCIAL || socialReturn == null) socialReturn = mutable.value.screen
        socialRequest++
        socialTargetId = id
        socialPage = page
        navigate(AccountScreen.SOCIAL)
    }
    fun openBlockedUsers() = openSocialShortcut(ru.krapiva.app.social.SocialPage.BLOCKS)
    fun openFriends() = openSocialShortcut(ru.krapiva.app.social.SocialPage.FRIENDS)
    fun openFriendSearch() = openSocialShortcut(ru.krapiva.app.social.SocialPage.SEARCH)
    fun openHome() = navigate(AccountScreen.HOME)
    fun openOwnCheckin(id: String) = openDiary("detail:$id")
    fun openSocial(id: String? = null) {
        if (id == null) openFeedTab() else openSocialShortcut(ru.krapiva.app.social.SocialPage.DETAIL, id)
    }
    fun openFeedTab() {
        if (mutable.value.busy) return
        socialReturn = null
        navigate(AccountScreen.SOCIAL)
    }
    fun returnFromSocial() {
        val source = socialReturn ?: AccountScreen.HOME
        socialReturn = null
        if (source == AccountScreen.SOCIAL) openFeedTab() else returnToScreen(source)
    }
    fun openSocialProfile(id: String) {
        if (mutable.value.busy) return
        if (id == api.ownerId()) {
            navigate(AccountScreen.PROFILE)
            return
        }
        openSocialShortcut(ru.krapiva.app.social.SocialPage.PROFILE, id)
    }
    var discoveryCity by mutableStateOf<DiscoveryCity?>(null)
        private set
    private val cityPreferences = application.getSharedPreferences("discovery-city", Application.MODE_PRIVATE)
    var discoveryChoiceMade = false
        private set

    fun restoreDiscoveryCity(owner: String) {
        val raw = cityPreferences.getString(owner, null) ?: return
        discoveryChoiceMade = true
        discoveryCity = if (raw.isBlank()) null else runCatching {
            val value = JSONObject(raw)
            val center = if (value.has("lat") && value.has("lon"))
                ru.krapiva.app.places.Coordinates(value.getDouble("lat"), value.getDouble("lon")) else null
            DiscoveryCity(value.getString("name"), center)
        }.getOrNull()
    }

    fun selectDiscoveryCity(city: DiscoveryCity?) {
        discoveryCity = city
        discoveryChoiceMade = true
        val owner = api.ownerId() ?: return
        // Persist only the selected city centre. Never persist a device fix.
        val encoded = city?.let {
            JSONObject().put("name", it.name).put("lat", it.center?.latitude).put("lon", it.center?.longitude).toString()
        }.orEmpty()
        cityPreferences.edit().putString(owner, encoded).apply()
    }
    var placesRequest=0;private set
    var venueId: String? = null; private set
    var placesReturn = AccountScreen.HOME; private set
    var chooseCityOnPlacesEntry = false; private set
    var diaryVenue: JSONObject? = null; private set
    var diaryReturnsToMenu = false; private set
    var initialArea: ru.krapiva.app.places.DiscoveryArea? = null
        private set
    fun openDiscoveryArea(area: ru.krapiva.app.places.DiscoveryArea?) = openPlaces(null, false, area)
    fun openVenues(id: String? = null) = openPlaces(id, chooseCity = false)
    fun openVenueCities() = openPlaces(null, chooseCity = true)
    private fun openPlaces(id: String?, chooseCity: Boolean, area: ru.krapiva.app.places.DiscoveryArea? = null) {
        if (mutable.value.busy) { return }
        placesRequest++
        initialArea = area
        placesReturn = mutable.value.screen
        venueId = id
        chooseCityOnPlacesEntry = chooseCity
        navigate(AccountScreen.VENUES)
    }
    fun checkinAt(venue: JSONObject) { openDiary("new",venue=venue) }
    fun checkinFromMenu(position: JSONObject?, venue: JSONObject) {
        if (mutable.value.busy) return
        openDiary("new", position, venue)
        diaryReturnsToMenu = true
    }
    var diaryRequest by mutableIntStateOf(0); private set
    var diaryEntry = "HOME"; private set
    var diaryPosition: JSONObject? = null; private set
    var diaryFilters = ru.krapiva.app.diary.DiaryFilters(); private set
    var diaryReturnToProfile = false; private set
    var diaryShortcut by mutableStateOf(false)
        private set
    private var diaryReturn = AccountScreen.HOME
    fun returnFromDiary() {
        if (diaryReturn == AccountScreen.DIARY) openDiaryTab() else returnToScreen(diaryReturn)
    }
    val catalogPosition: String? get() = mutable.value.catalogPosition
    fun openDiary(entry: String = "HOME",position: JSONObject? = null,venue: JSONObject? = null,
        filters: ru.krapiva.app.diary.DiaryFilters = ru.krapiva.app.diary.DiaryFilters()) {
        if (mutable.value.busy) return
        diaryFilters = filters
        diaryReturnToProfile = mutable.value.screen == AccountScreen.PROFILE
        if (mutable.value.screen != AccountScreen.DIARY || !diaryShortcut) diaryReturn = mutable.value.screen
        diaryShortcut = true
        diaryRequest++; diaryEntry = entry; diaryPosition = position; diaryVenue=venue; navigate(AccountScreen.DIARY)
    }
    fun openDiaryTab() {
        if (mutable.value.busy) return
        diaryShortcut = false
        navigate(AccountScreen.DIARY)
    }
    var menuPositionVenue by mutableStateOf<JSONObject?>(null)
        private set
    fun openMenuPosition(id: String, venue: JSONObject) {
        if (mutable.value.busy) return
        openPosition(id)
        menuPositionVenue = venue
    }
    fun returnToMenu() = navigate(AccountScreen.VENUES)
    var catalogReturn by mutableStateOf<AccountScreen?>(null)
        private set
    fun returnFromCatalog() {
        val source = catalogReturn ?: AccountScreen.HOME
        catalogReturn = null
        navigate(source)
    }
    private fun returnToScreen(screen: AccountScreen) {
        val shortcut = catalogReturn
        navigate(screen)
        if (screen == AccountScreen.CATALOG) catalogReturn = shortcut
    }
    fun openPosition(id: String) {
        if (mutable.value.busy) return
        if (mutable.value.screen != AccountScreen.CATALOG) catalogReturn = mutable.value.screen
        menuPositionVenue = null
        consumeCatalogBrewery()
        consumeScanner()
        mutable.value = mutable.value.copy(screen = AccountScreen.CATALOG, catalogPosition = id, error = null, notice = null)
    }
    var catalogBrewery by mutableStateOf<String?>(null)
        private set
    fun openBrewery(id: String) {
        if (mutable.value.busy) return
        if (mutable.value.screen != AccountScreen.CATALOG) catalogReturn = mutable.value.screen
        menuPositionVenue = null
        consumeScanner()
        catalogBrewery = id
        mutable.value = mutable.value.copy(screen = AccountScreen.CATALOG, catalogPosition = null, error = null, notice = null)
    }
    var catalogScannerRequested by mutableStateOf(false)
        private set
    fun openScanner() {
        if (mutable.value.busy) return
        val source = mutable.value.screen
        consumeCatalogPosition()
        consumeCatalogBrewery()
        navigate(AccountScreen.CATALOG)
        if (source != AccountScreen.CATALOG) catalogReturn = source
        catalogScannerRequested = true
    }
    fun consumeScanner() { catalogScannerRequested = false }
    fun consumeCatalogBrewery() { catalogBrewery = null }
    fun consumeCatalogPosition() { mutable.value = mutable.value.copy(catalogPosition = null) }
    private suspend fun clearSession(preserveDrafts: Boolean = true) {
        finishProfilePhotoPicker()
        catalogOwner.viewModelStore.clear()
        discoveryCity = null
        discoveryChoiceMade = false
        menuPositionVenue = null
        catalogReturn = null
        placesRequest++
        venueId = null
        diaryReturnsToMenu = false
        diaryReturn = AccountScreen.HOME
        diaryShortcut = false
        diaryRequest = 0
        diaryEntry = "HOME"
        diaryPosition = null
        diaryVenue = null
        diaryFilters = ru.krapiva.app.diary.DiaryFilters()
        diaryReturnToProfile = false
        socialTargetId = null
        socialReturn = null
        socialPage = ru.krapiva.app.social.SocialPage.FEED
        consumeCatalogPosition()
        consumeCatalogBrewery()
        consumeScanner()
        api.clear(preserveDrafts)
    }
    private val mutable = MutableStateFlow(AccountState())
    val state = mutable.asStateFlow()
    private var registrationCredentials: Pair<String, String>? = null
    private var verifiedCredentials: Pair<String, String>? = null
    internal fun takeVerifiedCredentials() = verifiedCredentials.also { verifiedCredentials = null }
    init { restore() }

    private fun profileEditSnapshot(profile: JSONObject) = "${profile.getString("userId")}:${profile.getInt("version")}"

    internal fun startProfilePhotoPicker() {
        val profile = mutable.value.profile ?: return
        savedState[pendingProfilePhotoEditor] = profileEditSnapshot(profile)
    }

    internal fun finishProfilePhotoPicker() {
        savedState.remove<String>(pendingProfilePhotoEditor)
    }

    fun navigate(screen: AccountScreen, authEmail: String = mutable.value.authEmail) {
        if (mutable.value.busy) return
        if (screen != AccountScreen.EDIT) finishProfilePhotoPicker()
        if (screen != AccountScreen.VERIFY || !authEmail.equals(mutable.value.authEmail, ignoreCase = true)) registrationCredentials = null
        menuPositionVenue = null
        if (screen == AccountScreen.CATALOG) catalogReturn = null
        diaryReturnsToMenu = false
        val deadline = mutable.value.resendAvailableAt.takeIf { authEmail.equals(mutable.value.authEmail, ignoreCase = true) } ?: 0L
        mutable.value = mutable.value.copy(screen = screen, authEmail = authEmail, resendAvailableAt = deadline, error = null, notice = null)
    }
    private fun task(action: suspend () -> Unit) {
        if (mutable.value.busy) return
        mutable.value = mutable.value.copy(busy = true, error = null, notice = null)
        viewModelScope.launch {
            try { action() }
            catch (error: Exception) {
                if (error is kotlinx.coroutines.CancellationException) throw error
                if (error is ApiFailure && error.status == 401 && mutable.value.profile != null) {
                    clearSession(); mutable.value = AccountState(screen = AccountScreen.LOGIN, error = "Сессия завершена. Войдите снова.")
                } else mutable.value = mutable.value.copy(error = when (error) {
                    is ApiFailure -> error.message
                    is SecurityException -> "Нет доступа к выбранной фотографии. Выберите её ещё раз."
                    is IOException -> "Нет связи с сервером. Проверьте сеть и повторите."
                    else -> "Не удалось выполнить действие. Повторите попытку."
                })
            } finally { mutable.value = mutable.value.copy(busy = false) }
        }
    }
    fun restore() = task {
        val restored = try {
            api.restore()
        } catch (error: Exception) {
            if (error is kotlinx.coroutines.CancellationException) throw error
            // A truncated/invalid encrypted session must not strand the app on RESTORING.
            clearSession()
            mutable.value = AccountState(screen = AccountScreen.WELCOME, error = "Сохранённая сессия недоступна. Войдите снова.")
            return@task
        }
        if (!restored) {
            finishProfilePhotoPicker()
            mutable.value = AccountState(screen = AccountScreen.WELCOME)
            return@task
        }
        try {
            loadProfile(AccountScreen.HOME, restorePhotoPicker = true)
        } catch (error: ApiFailure) {
            if (error.status == 401) { clearSession(); mutable.value = AccountState(screen = AccountScreen.LOGIN) } else throw error
        }
    }
    private suspend fun loadProfile(destination: AccountScreen = AccountScreen.PROFILE, restorePhotoPicker: Boolean = false) {
        fun restoredDestination(profile: JSONObject): AccountScreen {
            if (!restorePhotoPicker) return destination
            if (savedState.get<String>(pendingProfilePhotoEditor) == profileEditSnapshot(profile)) return AccountScreen.EDIT
            finishProfilePhotoPicker()
            return destination
        }
        val profile = try { api.json("v1/me") } catch (error: Exception) {
            if (error !is IOException && !(error is ApiFailure && error.status >= 500)) throw error
            val cached = api.cached() ?: throw error
            mutable.value = AccountState(screen = restoredDestination(cached), profile = cached, offline = true,
                error = "Нет связи. Показана сохранённая копия профиля.")
            loadPhotos(cached)
            return
        }
        api.cache(profile)
        mutable.value = AccountState(screen = restoredDestination(profile), profile = profile, busy = true)
        loadPhotos(profile)
    }
    private suspend fun loadPhotos(profile: JSONObject) {
        suspend fun image(field: String): Bitmap? {
            if (profile.isNull(field)) return null
            return try {
            val bytes = api.photo(profile.getString(field), mutable.value.offline) ?: return null
            withContext(Dispatchers.IO) { BitmapFactory.decodeByteArray(bytes, 0, bytes.size) }
            } catch (error: Exception) {
                if (error is kotlinx.coroutines.CancellationException || error is ApiFailure && error.status == 401) throw error
                mutable.value = mutable.value.copy(error = "Не удалось загрузить фото профиля.")
                null
            }
        }
        val avatar = image("avatarAssetId"); val cover = image("coverAssetId")
        mutable.value = mutable.value.copy(avatar = avatar, cover = cover)
    }
    fun refresh() = task { loadProfile() }
    internal fun register(email: String, password: String, name: String, adult: Boolean, link: ProfileLink? = null) = task {
        val address = email.trim()
        val body = JSONObject().put("email", address).put("password", password)
            .put("displayName", UserHandle.normalize(name)).put("handle", UserHandle.normalize(name)).put("adultConfirmed", adult)
        link?.invitationId?.let {
            body.put("profileInvitation", JSONObject().put("id", it).put("profileId", link.profileId))
        }
        api.json("v1/auth/register", "POST", body, false)
        // Kept in memory only until confirmation so Android can offer to save it.
        registrationCredentials = address to password
        mutable.value = mutable.value.copy(authEmail = address, screen = AccountScreen.VERIFY,
            resendAvailableAt = SystemClock.elapsedRealtime() + verificationResendDelayMillis)
    }
    fun checkHandle(handle: String) = task {
        val result = api.json("v1/auth/handles/${android.net.Uri.encode(UserHandle.normalize(handle))}", secure = false)
        mutable.value = mutable.value.copy(notice = "@${UserHandle.normalize(handle)}: " + if (result.getBoolean("available")) "свободен. Окончательная проверка — при регистрации." else "Этот никнейм уже занят. Попробуй другой")
    }
    fun claimHandle(handle: String) = task {
        val profile = api.json("v1/me/handle", "PUT", JSONObject().put("handle", UserHandle.normalize(handle)))
        api.cache(profile); mutable.value = mutable.value.copy(profile = profile, notice = "Никнейм сохранён")
    }
    fun login(email: String, password: String, onAuthenticated: () -> Unit = {}) = task {
        val session = api.json("v1/auth/login", "POST", JSONObject().put("identifier", email.trim()).put("password", password), false)
        catalogOwner.viewModelStore.clear()
        api.accept(session)
        onAuthenticated()
        mutable.value = AccountState(busy = true)
        loadProfile(AccountScreen.HOME)
    }
    fun verify(token: String) = task {
        api.json("v1/auth/verify", "POST", JSONObject().put("token", token.trim()), false)
        mutable.value = mutable.value.copy(screen = AccountScreen.LOGIN, notice = "Почта подтверждена. Войдите в аккаунт.")
    }
    fun verifyCode(email: String,code: String) = task {
        val address = email.trim()
        val session = api.json("v1/auth/verify-code", "POST",
            JSONObject().put("email", address).put("code", code).put("createSession", true), false)
        check(session.has("accessToken") && session.has("refreshToken") && session.has("userId"))
        catalogOwner.viewModelStore.clear()
        api.accept(session)
        verifiedCredentials = registrationCredentials?.takeIf { it.first.equals(address, ignoreCase = true) }
        registrationCredentials = null
        mutable.value = AccountState(busy = true)
        loadProfile(AccountScreen.HOME)
    }
    fun mail(email: String, reset: Boolean) {
        val address = email.trim()
        if (!reset && address.equals(mutable.value.authEmail, ignoreCase = true) &&
            SystemClock.elapsedRealtime() < mutable.value.resendAvailableAt) {
            if (mutable.value.screen != AccountScreen.VERIFY) navigate(AccountScreen.VERIFY, address)
            return
        }
        task {
            api.json("v1/auth/${if (reset) "forgot-password" else "resend"}", "POST", JSONObject().put("email", address), false)
            mutable.value = mutable.value.copy(authEmail = address, screen = if (reset) AccountScreen.RESET else AccountScreen.VERIFY,
                resendAvailableAt = if (reset) 0L else SystemClock.elapsedRealtime() + verificationResendDelayMillis,
                notice = if (reset) "Если данные подходят, письмо отправлено. Проверьте почту." else null)
        }
    }
    fun reset(email: String, code: String, password: String) = task {
        api.json("v1/auth/reset-password-code", "POST", JSONObject().put("email", email.trim()).put("code", code).put("password", password), false)
        clearSession(); mutable.value = AccountState(screen = AccountScreen.LOGIN, authEmail = email.trim(), notice = "Пароль изменён. Войдите снова; прежние сессии отозваны.")
    }
    fun save(profile: JSONObject, avatar: Uri? = null, cover: Uri? = null) = task {
        val oldPhotos = listOfNotNull(mutable.value.profile?.optString("avatarAssetId"), mutable.value.profile?.optString("coverAssetId")).filter { it.isNotBlank() && it != "null" }.toSet()
        val uploaded = mutableListOf<String>()
        try {
            if (avatar != null) profile.put("avatarAssetId", upload(avatar).also { uploaded.add(it) })
            if (cover != null) profile.put("coverAssetId", upload(cover).also { uploaded.add(it) })
        val result = api.json("v1/me/profile", "PATCH", profile)
        api.cache(result); mutable.value = mutable.value.copy(screen = AccountScreen.PROFILE, profile = result, offline = false, notice = "Профиль сохранён")
        loadPhotos(result)
        val kept = setOf(result.optString("avatarAssetId"), result.optString("coverAssetId"))
        for (id in oldPhotos - kept) runCatching { api.json("v1/media/$id", "DELETE") }
        } catch (error: Exception) {
            for (id in uploaded) runCatching { api.json("v1/media/$id", "DELETE") }
            throw error
        }
    }
    fun viewPhoto(field: String) = task {
        val id = mutable.value.profile?.optString(field)?.takeIf { it.isNotBlank() && it != "null" } ?: return@task
        val bytes = if (mutable.value.offline) api.photo(id, true) else api.bytes("v1/media/$id")
        if (bytes != null) mutable.value = mutable.value.copy(fullPhoto = withContext(Dispatchers.IO) { BitmapFactory.decodeByteArray(bytes, 0, bytes.size) })
    }
    fun closePhoto() { mutable.value = mutable.value.copy(fullPhoto = null) }
    // Photo edits are staged in the form; only Save attaches the uploaded asset.
    suspend fun upload(uri: Uri): String = withContext(Dispatchers.IO) {
        val resolver = getApplication<Application>().contentResolver
        val type = resolver.getType(uri) ?: "image/jpeg"
        if (type !in setOf("image/jpeg", "image/png", "image/webp")) throw ApiFailure(415, "Выберите JPEG, PNG или WebP")
        val bytes = resolver.openInputStream(uri)?.use { input ->
            val output = java.io.ByteArrayOutputStream()
            val buffer = ByteArray(8192)
            var count = input.read(buffer)
            while (count >= 0) {
                if (count > 0) output.write(buffer, 0, count)
                if (output.size() > 8 * 1024 * 1024) throw ApiFailure(413, "Фото должно быть меньше 8 МБ")
                count = input.read(buffer)
            }
            output.toByteArray()
        } ?: throw IOException()
        if (bytes.size > 8 * 1024 * 1024) throw ApiFailure(413, "Фото должно быть меньше 8 МБ")
        JSONObject(String(api.bytes("v1/media", "POST", bytes, type), Charsets.UTF_8)).getString("id")
    }
    fun sessionExpired() = task { clearSession(); mutable.value = AccountState(screen = AccountScreen.LOGIN, error = "Сессия завершена. Войдите снова.") }
    fun logout() = task {
        val serverFailure = try {
            api.json("v1/session", "DELETE")
            null
        } catch (error: Exception) {
            if (error is kotlinx.coroutines.CancellationException) throw error
            error
        }
        // Logout is a local security action even when the network is down.
        clearSession()
        mutable.value = AccountState(screen = AccountScreen.LOGIN, notice = if (serverFailure == null) {
            "Вы вышли из аккаунта. Черновики, подборки и другие локальные данные сохранены для вашего аккаунта на этом устройстве."
        } else {
            "Вы вышли на этом устройстве. Черновики сохранены. Сервер не подтвердил выход. Сессия может оставаться активной до истечения срока или сброса пароля."
        })
    }
    fun clearLocally() = task { clearSession(false); mutable.value = AccountState(screen = AccountScreen.LOGIN,
        notice = "Данные удалены с телефона, включая черновики, подборки, историю поиска и напоминания. Серверная сессия действует до истечения срока или сброса пароля.") }
    fun deleteAccount(password: String) = task {
        val owner = requireNotNull(api.ownerId())
        val response = api.json("v1/me/deletion-request", "POST", JSONObject().put("password", password).put("confirmed", true))
        ru.krapiva.app.offline.ReminderJobs.cancel(getApplication(), owner)
        val filesCleared = withContext(Dispatchers.IO) {
            store.eraseLocalOwner(owner)
            runCatching { ru.krapiva.app.offline.ShareImages.removeOwnerCopies(getApplication(), owner) }.isSuccess
        }
        clearSession()
        mutable.value = AccountState(screen = AccountScreen.LOGIN, notice = response.getString("message"),
            error = if (filesCleared) null else "Очистите кэш KraPiva в системных настройках, чтобы удалить временные копии изображений.")
    }
    override fun onCleared() { catalogOwner.viewModelStore.clear(); store.close(); super.onCleared() }
}
