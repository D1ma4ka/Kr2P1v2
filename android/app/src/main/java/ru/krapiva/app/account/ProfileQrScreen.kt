package ru.krapiva.app.account

import android.Manifest
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import ru.krapiva.app.BuildConfig
import ru.krapiva.app.catalog.CameraPreview
import ru.krapiva.app.catalog.text
import ru.krapiva.app.designsystem.*
import ru.krapiva.app.offline.ShareImages

internal fun profileQrBitmap(link: String): Bitmap {
    val matrix = QRCodeWriter().encode(link, BarcodeFormat.QR_CODE, 720, 720, mapOf(
        EncodeHintType.MARGIN to 4,
        EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.M,
    ))
    val pixels = IntArray(matrix.width * matrix.height) { offset ->
        if (matrix[offset % matrix.width, offset / matrix.width]) Color.BLACK else Color.WHITE
    }
    return Bitmap.createBitmap(pixels, matrix.width, matrix.height, Bitmap.Config.ARGB_8888)
}

@Composable
internal fun ProfileQrScreen(state: AccountState, model: AccountViewModel,
    onBack: () -> Unit = { model.navigate(AccountScreen.PROFILE) },
) {
    val profile = state.profile ?: return
    val id = profile.getString("userId")
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val links = remember { ProfileQrLinks(BuildConfig.PROFILE_LINK_HOST) }
    val link = remember(id) { links.link(id) }
    var scanning by rememberSaveable(id) { mutableStateOf(false) }
    var error by remember(id) { mutableStateOf<String?>(null) }
    var sharing by remember(id) { mutableStateOf(false) }
    val bitmap by produceState<Bitmap?>(null, link) {
        value = withContext(Dispatchers.Default) { profileQrBitmap(link) }
    }
    fun back() {
        if (scanning) {
            scanning = false
            error = null
        } else onBack()
    }
    fun open(value: String) {
        val target = links.target(value)
        when (target) {
            null -> error = "Это не QR-код профиля KraPiva"
            id -> error = "Это ваш QR-код"
            else -> model.openSocialProfile(target)
        }
    }
    BackHandler(onBack = ::back)
    KraPivaBackdrop {
        Column(
            Modifier.fillMaxSize().safeDrawingPadding().imePadding().verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 10.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                TextButton(::back) { Text("Назад") }
                Text(if (scanning) "Сканировать QR-код" else "Мой QR-код", style = MaterialTheme.typography.titleLarge)
            }
            if (scanning) {
                ProfileQrScanner(::open, error) { error = null }
            } else {
                ClubBrand()
                Box(Modifier.size(64.dp).clip(CircleShape).background(MaterialTheme.colorScheme.surfaceVariant),
                    contentAlignment = Alignment.Center) {
                    state.avatar?.let {
                        Image(it.asImageBitmap(), "Аватар профиля", Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
                    } ?: ClubGlyph(ClubIcon.PERSON, Modifier.size(32.dp))
                }
                Text(profile.getString("displayName"), style = MaterialTheme.typography.headlineSmall)
                profile.text("handle")?.let { Text("@$it", color = MaterialTheme.colorScheme.primary) }
                val image = bitmap
                if (image == null) LinearProgressIndicator(Modifier.fillMaxWidth())
                else Image(
                    image.asImageBitmap(), "QR-код профиля KraPiva",
                    Modifier.widthIn(max = 300.dp).fillMaxWidth().aspectRatio(1f).clip(ClubTokens.CardShape),
                    filterQuality = FilterQuality.None,
                )
                if (profile.text("profileVisibility") != "public") {
                    Text("QR-код учитывает видимость профиля в настройках.", style = MaterialTheme.typography.bodySmall)
                }
                Button(
                    {
                        val export = bitmap ?: return@Button
                        scope.launch {
                            sharing = true
                            try {
                                val intent = withContext(Dispatchers.IO) {
                                    ShareImages.shareIntent(context, id, export, link, "Поделиться QR-кодом")
                                }
                                if (model.api.ownerId() == id) context.startActivity(intent)
                            } catch (cancel: kotlinx.coroutines.CancellationException) {
                                throw cancel
                            } catch (_: Exception) {
                                error = "Не удалось поделиться QR-кодом"
                            } finally {
                                sharing = false
                            }
                        }
                    }, enabled = image != null && !sharing,
                ) { Text("Поделиться") }
                OutlinedButton({ error = null; scanning = true }) { Text("Сканировать QR-код") }
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        }
    }
}

@Composable
private fun ProfileQrScanner(onLink: (String) -> Unit, error: String?, clearError: () -> Unit) {
    val context = LocalContext.current
    var permission by remember { mutableStateOf(ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) }
    var requested by rememberSaveable { mutableStateOf(false) }
    var input by rememberSaveable { mutableStateOf("") }
    var failure by remember { mutableStateOf<String?>(null) }
    var ready by remember { mutableStateOf(false) }
    var revision by remember { mutableIntStateOf(0) }
    val request = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { permission = it }
    LaunchedEffect(Unit) {
        if (!permission && !requested) {
            requested = true
            request.launch(Manifest.permission.CAMERA)
        }
    }
    if (permission && error == null && failure == null) key(revision) {
        Box(Modifier.fillMaxWidth().height(240.dp).clip(ClubTokens.CardShape)) {
            CameraPreview(context, { code, _ -> onLink(code) }, { failure = it }, { ready = true },
                accept = { _, kind -> kind == "qr" })
        }
        if (ready) Text("Наведите камеру на QR-код профиля")
        else LinearProgressIndicator(Modifier.fillMaxWidth())
    }
    if (!permission) TextButton({ request.launch(Manifest.permission.CAMERA) }) { Text("Разрешить камеру") }
    (error ?: failure)?.let {
        Text(it, color = MaterialTheme.colorScheme.error)
        TextButton({ failure = null; ready = false; revision++; clearError() }) { Text("Сканировать снова") }
    }
    OutlinedTextField(input, { input = it.take(256) }, label = { Text("Ссылка на профиль") },
        modifier = Modifier.fillMaxWidth(), singleLine = true)
    TextButton({ onLink(input) }, enabled = input.isNotBlank()) { Text("Открыть профиль") }
}
