package ru.krapiva.app.account

import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import okhttp3.Call
import okhttp3.Callback
import okhttp3.ConnectionPool
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import org.json.JSONObject
import ru.krapiva.app.BuildConfig
import ru.krapiva.app.catalog.searchNetworkDiagnostics
import ru.krapiva.app.support.Diagnostics
import java.net.HttpURLConnection
import java.net.URL
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resumeWithException

private val searchClient = OkHttpClient.Builder()
    .connectTimeout(10, TimeUnit.SECONDS)
    .readTimeout(15, TimeUnit.SECONDS)
    .followRedirects(false)
    .followSslRedirects(false)
    .retryOnConnectionFailure(false)
    .connectionPool(ConnectionPool(2, 4, TimeUnit.SECONDS))
    .eventListenerFactory { searchNetworkDiagnostics(it) }
    .build()

class ApiFailure(val status: Int, override val message: String, val code: String? = null) : Exception(message)
class AccountApi(private val store: AccountStore) {
    private class Login(val data: JSONObject, val identity: Any = Any())
    private val sessionLock = Any()
    private val refreshMutex = Mutex()
    private val localMutex = Mutex()
    @Volatile private var login: Login? = null
    @Volatile internal var diaryRevision: Long = 0
        private set
    private val session get() = login?.data
    fun ownerId(): String? = session?.optString("userId")
    internal fun sessionIdentity(): Any? = login?.identity

    suspend fun restore(): Boolean = withContext(Dispatchers.IO) {
        synchronized(sessionLock) {
            login = store.session()?.let { Login(it) }
            login != null
        }
    }
    suspend fun accept(value: JSONObject) = withContext(Dispatchers.IO) {
        synchronized(sessionLock) {
            login = null
            store.clear(preserveDrafts = true)
            store.saveSession(value)
            login = Login(value)
        }
    }
    suspend fun clear(preserveDrafts: Boolean = false) = withContext(Dispatchers.IO) {
        synchronized(sessionLock) {
            login = null
            store.clear(preserveDrafts)
        }
    }

    private fun requireSameLogin(identity: Any?): Login =
        login?.takeIf { it.identity === identity } ?: throw CancellationException("Аккаунт изменился")

    private fun raw(path: String, method: String, body: ByteArray?, contentType: String, token: String?, requestId: String? = null): ByteArray {
        // Android's HttpURLConnection may add form Content-Type to bodyless PUT/DELETE.
        // Send valid empty JSON so Fastify's JSON-only API can parse the request.
        val payload = body ?: if (method in setOf("PUT", "DELETE")) "{}".toByteArray(Charsets.UTF_8) else null
        val connection = URL(BuildConfig.API_BASE_URL + path.removePrefix("/")).openConnection() as HttpURLConnection
        try {
            connection.requestMethod = method; connection.connectTimeout = 10_000; connection.readTimeout = 15_000
            connection.instanceFollowRedirects = false
            if (requestId != null) connection.setRequestProperty("Idempotency-Key", requestId)
            connection.setRequestProperty("Accept", "application/json, image/jpeg")
            connection.setRequestProperty("X-KraPiva-Version-Code", BuildConfig.VERSION_CODE.toString())
            if (token != null) connection.setRequestProperty("Authorization", "Bearer $token")
            if (payload != null) {
                connection.doOutput = true; connection.setRequestProperty("Content-Type", contentType)
                connection.setFixedLengthStreamingMode(payload.size)
                connection.outputStream.use { it.write(payload) }
            }
            val status = connection.responseCode
            val bytes = (if (status in 200..299) connection.inputStream else connection.errorStream)?.use { it.readBytes() } ?: byteArrayOf()
            return checkedResponse(status, bytes)
        } finally { connection.disconnect() }
    }

    private fun checkedResponse(status: Int, bytes: ByteArray): ByteArray {
        if (status in 200..299) return bytes
        val error = runCatching { JSONObject(String(bytes, Charsets.UTF_8)).getJSONObject("error") }.getOrNull()
        throw ApiFailure(
            status,
            error?.optString("message")?.takeIf { it.isNotBlank() } ?: "Сервис временно недоступен",
            error?.optString("code")?.takeIf { it.isNotBlank() },
        )
    }

    private suspend fun read(path: String, method: String, token: String?, requestId: String?): ByteArray =
        suspendCancellableCoroutine { continuation ->
            val request = Request.Builder()
                .url(BuildConfig.API_BASE_URL + path.removePrefix("/"))
                .method(method, null)
                .header("Accept", "application/json, image/jpeg")
                .header("X-KraPiva-Version-Code", BuildConfig.VERSION_CODE.toString())
                .apply {
                    if (token != null) header("Authorization", "Bearer $token")
                    if (requestId != null) header("Idempotency-Key", requestId)
                }
                .build()
            val call = searchClient.newCall(request)
            continuation.invokeOnCancellation { call.cancel() }
            call.enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) {
                    continuation.resumeWithException(e)
                }

                override fun onResponse(call: Call, response: Response) {
                    val result = runCatching {
                        response.use { checkedResponse(it.code, it.body?.bytes() ?: byteArrayOf()) }
                    }
                    continuation.resumeWith(result)
                }
            })
        }

    /** Retry only idempotent reads; writes remain single-shot to avoid duplicates. */
    private suspend fun rawWithRetry(path: String, method: String, body: ByteArray?, contentType: String, token: String?, requestId: String? = null, cancellableRead: Boolean = false): ByteArray {
        var attempt = 0
        while (true) {
            try {
                return if (cancellableRead && body == null && method == "GET") read(path, method, token, requestId)
                else withContext(Dispatchers.IO) { raw(path, method, body, contentType, token, requestId) }
            } catch (error: java.io.IOException) {
                if (method !in setOf("GET", "HEAD") || attempt >= 2) {
                    if (token != null && !path.startsWith("v1/me/diagnostics")) Diagnostics.record("network")
                    throw error
                }
                delay(250L shl attempt)
                attempt++
            } catch (error: ApiFailure) {
                if (method !in setOf("GET", "HEAD") || error.status !in 502..504 || attempt >= 2) {
                    if (token != null && error.status >= 500 && !path.startsWith("v1/me/diagnostics") &&
                        error.code !in setOf("FEATURE_UNAVAILABLE", "MAINTENANCE")) {
                        Diagnostics.record(if (method == "GET") "loading" else "operation")
                    }
                    throw error
                }
                delay(250L shl attempt)
                attempt++
            }
        }
    }
    suspend fun bytes(path: String, method: String = "GET", body: ByteArray? = null, contentType: String = "application/json", secure: Boolean = true, requestId: String? = null, cancellableRead: Boolean = false): ByteArray {
        val initial = if (!secure) null else login ?: throw ApiFailure(401, "Требуется вход")
        val access = initial?.data?.getString("accessToken")
        val response = try {
            rawWithRetry(path, method, body, contentType, access, requestId, cancellableRead)
        } catch (error: ApiFailure) {
            if (error.status != 401 || initial == null) throw error
            val token = refreshMutex.withLock {
                val current = requireSameLogin(initial.identity).data
                if (current.getString("accessToken") != access) current.getString("accessToken") else withContext(Dispatchers.IO) {
                    val response = raw("v1/auth/refresh", "POST", JSONObject().put("refreshToken", current.getString("refreshToken")).toString().toByteArray(), "application/json", null)
                    val next = JSONObject(String(response, Charsets.UTF_8))
                    synchronized(sessionLock) {
                        requireSameLogin(initial.identity)
                        store.saveSession(next)
                        login = Login(next, initial.identity)
                    }
                    next.getString("accessToken")
                }
            }
            requireSameLogin(initial.identity)
            rawWithRetry(path, method, body, contentType, token, requestId, cancellableRead)
        }
        if (initial != null) requireSameLogin(initial.identity)
        return response
    }
    suspend fun json(path: String, method: String = "GET", body: JSONObject? = null, secure: Boolean = true, requestId: String? = null, cancellableRead: Boolean = false): JSONObject {
        val trace = cancellableRead && path.startsWith("v1/positions?")
        val data = bytes(path, method, body?.toString()?.toByteArray(Charsets.UTF_8), secure = secure, requestId = requestId, cancellableRead = cancellableRead)
        if (trace) ru.krapiva.app.catalog.markSearch("response_bytes")
        val json = if (data.isEmpty()) JSONObject() else JSONObject(String(data, Charsets.UTF_8))
        if (trace) ru.krapiva.app.catalog.markSearch("decoded")
        return json
    }
    suspend fun cachedCatalog(path: String, expectedOwner: String): JSONObject? = withContext(Dispatchers.IO) {
        synchronized(sessionLock) {
            if (ownerId() == expectedOwner) store.cachedCatalog(expectedOwner, path) else null
        }
    }
    suspend fun rememberPetState(owner: String, data: JSONObject) = withContext(Dispatchers.IO) {
        synchronized(sessionLock) {
            if (ownerId() == owner) store.cacheCatalog(owner, "v1/pets/state", data)
        }
    }
    suspend fun catalogGet(path: String, cancellableRead: Boolean = false, cacheResponse: Boolean = true): Pair<JSONObject, Boolean> = withContext(Dispatchers.IO) {
        val initial = login ?: throw ApiFailure(401, "Требуется вход")
        val user = initial.data.getString("userId")
        try {
            val data = json(path, cancellableRead = cancellableRead)
            if (cacheResponse) cacheCatalog(path, data, initial.identity)
            data to false
        } catch (error: Exception) {
            if (error is CancellationException) throw error
            synchronized(sessionLock) {
                requireSameLogin(initial.identity)
                if (error is ApiFailure && error.status in setOf(403, 404)) store.evictCatalog(user, path)
                if (error !is java.io.IOException && !(error is ApiFailure && error.status >= 500)) throw error
                val cached = store.cachedCatalog(user, path) ?: throw error
                cached to true
            }
        }
    }

    internal suspend fun cacheCatalog(path: String, data: JSONObject, expectedLogin: Any?) = withContext(Dispatchers.IO) {
        synchronized(sessionLock) {
            val user = requireSameLogin(expectedLogin).data.getString("userId")
            store.cacheCatalog(user, path, data)
        }
    }

    suspend fun localDocument(name: String, expectedOwner: String? = null): JSONObject = withContext(Dispatchers.IO) {
        val user = ownerId() ?: throw ApiFailure(401,"Требуется вход")
        check(expectedOwner == null || expectedOwner == user) { "Аккаунт изменился" }
        store.localDocument(user,name) ?: JSONObject()
    }
    suspend fun editLocalDocument(name: String, expectedOwner: String? = null, edit: (JSONObject) -> Unit): JSONObject {
        val initial = login ?: throw ApiFailure(401, "Требуется вход")
        return editLocalDocument(name, expectedOwner, initial.identity, edit)
    }

    internal suspend fun editLocalDocument(name: String, expectedOwner: String?, expectedLogin: Any?, edit: (JSONObject) -> Unit): JSONObject = localMutex.withLock {
        withContext(Dispatchers.IO) {
            synchronized(sessionLock) {
                val user = requireSameLogin(expectedLogin).data.getString("userId")
                check(expectedOwner == null || expectedOwner == user) { "Аккаунт изменился" }
                val data = store.localDocument(user, name) ?: JSONObject()
                edit(data)
                store.saveLocalDocument(user, name, data)
                data
            }
        }
    }
    suspend fun availableCache(): List<Pair<String,JSONObject>> = withContext(Dispatchers.IO) {
        ownerId()?.let { store.availableCache(it) }.orEmpty()
    }
    suspend fun rememberBadges(owner: String?, data: JSONObject) = withContext(Dispatchers.IO) {
        if(owner != null && ownerId() == owner)store.cacheCatalog(owner,"v1/me/badges",data)
        Unit
    }
    suspend fun invalidateDiary() = withContext(Dispatchers.IO) {
        synchronized(sessionLock) {
            val user = session?.getString("userId") ?: return@synchronized
            store.invalidateDiary(user)
            diaryRevision++
        }
    }
    suspend fun drafts(expectedLogin: Any? = sessionIdentity()): org.json.JSONArray = withContext(Dispatchers.IO) {
        synchronized(sessionLock) { store.drafts(requireSameLogin(expectedLogin).data.getString("userId")) }
    }
    // The upgrade fixture also calls the one-argument API on the previous installation.
    suspend fun saveDraft(data: JSONObject) = saveDraft(data, sessionIdentity())
    suspend fun saveDraft(data: JSONObject, expectedLogin: Any?) = withContext(Dispatchers.IO) {
        synchronized(sessionLock) {
            val owner = requireSameLogin(expectedLogin).data.getString("userId")
            store.saveDraft(owner, data.getString("draftId"), data)
        }
    }
    suspend fun removeDraft(id: String, expectedLogin: Any? = sessionIdentity()) = withContext(Dispatchers.IO) {
        synchronized(sessionLock) { store.removeDraft(requireSameLogin(expectedLogin).data.getString("userId"), id) }
    }
    suspend fun cached(): JSONObject? = withContext(Dispatchers.IO) { session?.let { store.cached(it.getString("userId")) } }
    suspend fun cache(profile: JSONObject) = withContext(Dispatchers.IO) { store.cache(profile.getString("userId"), profile) }
    suspend fun photo(mediaId: String, offline: Boolean = false): ByteArray? = withContext(Dispatchers.IO) {
        val owner = session?.getString("userId") ?: return@withContext null
        if (offline) return@withContext store.photo(owner, mediaId)
        try { bytes("v1/media/$mediaId?size=thumbnail").also { store.cachePhoto(owner, mediaId, it) } }
        catch (error: java.io.IOException) { store.photo(owner, mediaId) ?: throw error }
    }
}
