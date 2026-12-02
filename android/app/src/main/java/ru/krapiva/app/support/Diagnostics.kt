package ru.krapiva.app.support

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.util.AtomicFile
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import ru.krapiva.app.BuildConfig
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.diary.objects
import java.io.File
import java.time.Instant
import java.util.UUID

internal const val DIAGNOSTIC_PREFERENCES = "diagnostics-v1"
internal val diagnosticsOs: String get() = Build.VERSION.RELEASE.takeWhile { it.isDigit() || it == '.' }
    .take(12).ifBlank { Build.VERSION.SDK_INT.toString() }

internal object Diagnostics {
    private val lock = Any()
    private val sendLock = Mutex()
    private var installed = false
    private var device: String? = null
    private var activeFrom = 0L
    private var file: AtomicFile? = null
    @Volatile private var enabled = false
    @Volatile var section = "unknown"
    private val allowedException = Regex("^(java|kotlin|android|ru\\.krapiva\\.app)\\.[a-zA-Z0-9_.$-]+$")
    private val allowedFrame = Regex("^ru\\.krapiva\\.app\\.[a-zA-Z0-9_.$-]+:[0-9]{1,6}$")

    fun install(context: Context) = synchronized(lock) {
        if (installed) return@synchronized
        installed = true
        file = AtomicFile(File(context.noBackupFilesDir, "anonymous-diagnostics.json"))
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, error ->
            try { record("crash", error) }
            finally {
                if (previous != null) previous.uncaughtException(thread, error)
                else {
                    android.os.Process.killProcess(android.os.Process.myPid())
                    kotlin.system.exitProcess(10)
                }
            }
        }
    }

    fun configure(prefs: JSONObject) = synchronized(lock) {
        device = prefs.optString("deviceId").takeIf { it.isNotBlank() }
        activeFrom = prefs.optLong("since")
        enabled = prefs.optBoolean("enabled") && device != null && activeFrom > 0L
        if (!enabled) file?.delete()
    }

    fun signOut() = synchronized(lock) {
        enabled = false
        device = null
        activeFrom = 0L
        file?.delete()
    }

    private fun read(): JSONObject = try {
        JSONObject(file?.readFully()?.toString(Charsets.UTF_8).orEmpty())
    } catch (_: Exception) { JSONObject() }

    private fun save(items: List<JSONObject>, lastAnr: Long) {
        val storage = file ?: return
        val stream = storage.startWrite()
        try {
            val payload = JSONObject().put("events", JSONArray(items)).put("lastAnr", lastAnr)
                .put("deviceId", device)
            stream.write(payload.toString().toByteArray(Charsets.UTF_8))
            storage.finishWrite(stream)
        } catch (_: Exception) { storage.failWrite(stream) }
    }

    fun record(kind: String, error: Throwable? = null) {
        if (!enabled) return
        runCatching { synchronized(lock) {
            if (!enabled) return@synchronized
            val data = read()
            val old = data.optJSONArray("events")?.objects().orEmpty().takeLast(31)
            val now = System.currentTimeMillis()
            if (kind != "crash" && old.any {
                it.optString("kind") == kind && it.optString("section") == section && now - it.optLong("time") < 60_000
            }) return@synchronized
            val frames = error?.stackTrace.orEmpty().asSequence().filter { it.lineNumber >= 0 }.map {
                "${it.className}.${it.methodName}:${it.lineNumber}"
            }.filter { it.length <= 150 && allowedFrame.matches(it) }.take(10).toList()
            val event = JSONObject().put("id", UUID.randomUUID().toString()).put("kind", kind)
                .put("section", section).put("appVersion", BuildConfig.VERSION_NAME.take(30))
                .put("osVersion", diagnosticsOs).put("time", now)
                .put("exceptionType", error?.javaClass?.name?.takeIf { it.length <= 120 && allowedException.matches(it) } ?: JSONObject.NULL)
                .put("frames", JSONArray(frames))
            save(old + event, data.optLong("lastAnr"))
        } }
    }

    private fun scanAnr(context: Context) {
        if (Build.VERSION.SDK_INT < 30 || !enabled) return
        val service = context.getSystemService(ActivityManager::class.java) ?: return
        runCatching {
            val timestamp = service.getHistoricalProcessExitReasons(context.packageName, 0, 5)
                .firstOrNull { it.reason == ApplicationExitInfo.REASON_ANR }?.timestamp ?: return
            synchronized(lock) {
                val data = read()
                if (!enabled || timestamp <= maxOf(activeFrom, data.optLong("lastAnr"))) return@synchronized
                record("anr")
                save(read().optJSONArray("events")?.objects().orEmpty(), timestamp)
            }
        }
    }

    suspend fun flush(api: AccountApi, context: Context) = sendLock.withLock {
        if (!enabled || api.ownerId() == null) return@withLock
        val identity = api.sessionIdentity()
        withContext(Dispatchers.IO) { scanAnr(context) }
        repeat(4) {
            val snapshot = synchronized(lock) {
                val ownerDevice = device ?: return@withLock
                val data = read()
                if (!enabled || ownerDevice != data.optString("deviceId")) return@withLock
                ownerDevice to data.optJSONArray("events")?.objects().orEmpty().take(5)
            }
            if (snapshot.second.isEmpty() || identity !== api.sessionIdentity()) return@withLock
            val payload = JSONArray(snapshot.second.map { JSONObject(it.toString()).apply { remove("time") } })
            try {
                api.json("v1/me/diagnostics", "POST", JSONObject().put("deviceId", snapshot.first).put("events", payload))
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                return@withLock
            }
            val sent = snapshot.second.map { it.getString("id") }.toSet()
            synchronized(lock) {
                if (!enabled || device != snapshot.first) return@withLock
                val data = read()
                save(data.optJSONArray("events")?.objects().orEmpty().filterNot { it.getString("id") in sent }, data.optLong("lastAnr"))
            }
        }
    }

    fun manualMetadata(at: String = Instant.now().toString(), sessionId: String = UUID.randomUUID().toString()) = JSONObject()
        .put("sessionId", sessionId).put("appVersion", BuildConfig.VERSION_NAME.take(30))
        .put("osVersion", diagnosticsOs).put("section", section).put("occurredAt", at)
}

@Composable
internal fun DiagnosticLifecycle(api: AccountApi, owner: String?) {
    val context = LocalContext.current.applicationContext
    val scope = rememberCoroutineScope()
    LaunchedEffect(owner, api) {
        if (owner == null) return@LaunchedEffect
        try {
            val config = api.catalogGet("v1/client-settings").first
            val preferences = if (config.optBoolean("customerSupport")) api.localDocument(DIAGNOSTIC_PREFERENCES, owner)
                else JSONObject()
            Diagnostics.configure(preferences)
            Diagnostics.flush(api, context)
        } catch (error: Exception) { if (error is CancellationException) throw error }
    }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        if (owner != null) scope.launch { Diagnostics.flush(api, context) }
    }
    DisposableEffect(owner, api) {
        val manager = context.getSystemService(ConnectivityManager::class.java)
        val network = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                if (owner != null) scope.launch { Diagnostics.flush(api, context) }
            }
        }
        val registered = owner != null && manager != null && runCatching { manager.registerDefaultNetworkCallback(network) }.isSuccess
        onDispose { if (registered) runCatching { manager?.unregisterNetworkCallback(network) } }
    }
}
