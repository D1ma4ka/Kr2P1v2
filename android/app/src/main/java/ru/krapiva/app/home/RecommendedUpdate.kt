package ru.krapiva.app.home

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import kotlinx.coroutines.CancellationException
import org.json.JSONObject
import ru.krapiva.app.BuildConfig
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.catalog.text
import ru.krapiva.app.designsystem.ClubCard
import java.net.URI
import java.security.MessageDigest
import java.time.Instant

internal data class UpdateNotice(
    val build: Int, val version: String? = null, val type: String = "recommended",
    val notes: String? = null, val source: String? = null, val compatible: Boolean = true,
    val checksum: String? = null, val certificate: String? = null,
) {
    val mandatory get() = type == "required"
}

internal val LocalUpdateNotice = compositionLocalOf<UpdateNotice?> { null }
internal val LocalUpdateRefresh = compositionLocalOf<() -> Unit> { {} }

internal fun trustedAndroidUpdateSource(source: String, appPackage: String): Boolean {
    val uri = try { URI(source) } catch (_: Exception) { return false }
    if (uri.scheme != "https" || uri.userInfo != null || uri.port != -1 || uri.fragment != null ||
        '%' in uri.rawPath.orEmpty() || '\\' in uri.rawPath.orEmpty()) return false
    return when (uri.host) {
        "github.com" -> uri.rawQuery == null &&
            Regex("^/D1ma4ka/Kr2P1v2/releases/tag/[A-Za-z0-9._-]+$").matches(uri.rawPath.orEmpty())
        "play.google.com" -> appPackage == "ru.krapiva.app" &&
            uri.rawPath == "/store/apps/details" && uri.rawQuery == "id=$appPackage"
        "www.rustore.ru" -> appPackage == "ru.krapiva.app" &&
            uri.rawPath == "/catalog/app/$appPackage" && uri.rawQuery == null
        else -> false
    }
}

@Suppress("DEPRECATION")
private fun installedCertificates(context: Context): Set<String> = try {
    val manager = context.packageManager
    val info = manager.getPackageInfo(context.packageName,
        if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES)
    val signatures = if (Build.VERSION.SDK_INT >= 28) info.signingInfo?.apkContentsSigners else info.signatures
    signatures.orEmpty().map { signature ->
        MessageDigest.getInstance("SHA-256").digest(signature.toByteArray()).joinToString("") { "%02x".format(it) }
    }.toSet()
} catch (_: Exception) { emptySet() }

private fun toNotice(settings: JSONObject, context: Context): UpdateNotice? {
    val minimum = settings.optInt("minimum")
    val recommended = settings.optInt("recommended")
    val actual = BuildConfig.VERSION_CODE
    val required = actual < minimum
    val release = settings.optJSONObject("androidUpdate")
    if (release == null) {
        return when {
            required -> UpdateNotice(minimum, type = "required")
            recommended > actual -> UpdateNotice(recommended)
            else -> null
        }
    }
    val published = runCatching { Instant.parse(release.getString("publishedAt")) }.getOrNull()
    if (published == null || published.isAfter(Instant.now())) {
        return if (required) UpdateNotice(minimum, type = "required") else null
    }
    val build = release.optInt("build")
    if (build <= actual) return null
    val type = if (required) "required" else if (release.optString("type") == "optional") "optional" else "recommended"
    val compatible = context.packageName == release.optString("packageName") &&
        Build.VERSION.SDK_INT >= release.optInt("minimumSdk")
    val checksum = release.text("checksum")
    val certificate = release.text("certificate")
    val source = release.text("source")?.takeIf {
        compatible && trustedAndroidUpdateSource(it, context.packageName) &&
            (!it.startsWith("https://github.com/") ||
                checksum?.matches(Regex("[a-f0-9]{64}")) == true && certificate != null && certificate in installedCertificates(context))
    }
    return UpdateNotice(build,release.text("versionName"),type,release.text("notes"),source,compatible,checksum,certificate)
}

@Composable
internal fun rememberAndroidUpdate(api: AccountApi, requestedRefresh: Int): UpdateNotice? {
    val context = LocalContext.current
    var notice by remember(api) { mutableStateOf<UpdateNotice?>(null) }
    var refresh by remember { mutableLongStateOf(0) }
    var lastChecked by remember { mutableLongStateOf(0) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        val now = System.currentTimeMillis()
        if (lastChecked > 0 && now - lastChecked >= 300_000) refresh++
    }
    LaunchedEffect(api, refresh, requestedRefresh) {
        notice = try { toNotice(api.json("v1/client-settings", secure = false), context) }
        catch (failure: Exception) {
            if (failure is CancellationException) throw failure
            null
        }
        lastChecked = System.currentTimeMillis()
    }
    return notice
}

@Composable
internal fun RecommendedUpdateNotice(notice: UpdateNotice) {
    val context = LocalContext.current
    val uriHandler = LocalUriHandler.current
    val preferences = remember(context) { context.getSharedPreferences("android-update", Context.MODE_PRIVATE) }
    var dismissed by remember(notice.build) { mutableStateOf(
        preferences.getInt("build", 0) == notice.build &&
            System.currentTimeMillis() - preferences.getLong("dismissedAt", 0) < 86_400_000,
    ) }
    var showNotes by remember { mutableStateOf(false) }
    var linkError by remember { mutableStateOf(false) }
    if (dismissed && !notice.mandatory) return
    ClubCard {
        Text(when (notice.type) {
            "required" -> "Требуется обновить KraPiva"
            "optional" -> "Доступно обновление KraPiva"
            else -> "Рекомендуем обновить KraPiva"
        }, style = MaterialTheme.typography.titleMedium)
        Text(notice.version?.let { "$it · сборка ${notice.build}" }
            ?: "Проверьте сборку ${notice.build} там, где установили приложение.")
        if (!notice.compatible) Text("Эта сборка несовместима с данным приложением или версией Android.")
        if (linkError) Text("Не удалось открыть источник обновления.", color = MaterialTheme.colorScheme.error)
        Row {
            notice.source?.let { source ->
                TextButton({ linkError = runCatching { uriHandler.openUri(source) }.isFailure }) { Text("Обновить") }
            }
            if (!notice.mandatory) TextButton({
                preferences.edit().putInt("build",notice.build).putLong("dismissedAt",System.currentTimeMillis()).apply()
                dismissed = true
            }) { Text("Позже") }
            if (notice.notes != null) TextButton({ showNotes = true }) { Text("Что нового") }
        }
    }
    if (showNotes) AlertDialog(
        onDismissRequest = { showNotes = false }, title = { Text("Что нового") },
        text = {
            Column(Modifier.heightIn(max = 350.dp).verticalScroll(rememberScrollState())) {
                Text(listOfNotNull(notice.notes, notice.checksum?.let { "SHA-256 APK · $it" },
                    notice.certificate?.let { "Сертификат · $it" }).joinToString("\n\n"))
            }
        },
        confirmButton = { TextButton({ showNotes = false }) { Text("Закрыть") } },
    )
}
