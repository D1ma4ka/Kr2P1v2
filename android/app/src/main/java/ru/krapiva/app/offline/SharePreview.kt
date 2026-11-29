package ru.krapiva.app.offline

import android.graphics.Bitmap
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import ru.krapiva.app.account.AccountApi

@Composable
internal fun SharePreview(
    api: AccountApi,
    owner: String,
    card: ShareCard,
    warning: String? = null,
    photoAvailable: Boolean = false,
    loadArtwork: suspend (ShareTheme, Boolean) -> Bitmap? = { _, _ -> null },
    onClose: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var format by rememberSaveable { mutableStateOf(ShareFormat.STORY) }
    var theme by rememberSaveable { mutableStateOf(ShareTheme.GREEN) }
    var selected by remember { mutableStateOf(emptySet<CardDetail>()) }
    var revision by remember { mutableIntStateOf(0) }
    val login = remember(api, owner) { api.sessionIdentity() }
    val visible = card.copy(lines = card.visibleLines(selected))
    val photo = photoAvailable && CardDetail.PHOTO in selected
    val artwork = key(theme, photo, revision) {
        produceState<Result<Bitmap?>?>(null) {
            value = null
            value = try {
                Result.success(loadArtwork(theme, photo))
            } catch (cancel: CancellationException) {
                throw cancel
            } catch (error: Exception) {
                Result.failure(error)
            }
        }.value
    }
    var bitmap by remember(visible, format, theme, artwork) { mutableStateOf<Bitmap?>(null) }
    var error by remember(visible, format, theme, revision) { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    var saved by remember { mutableStateOf(false) }
    var pendingSave by remember { mutableStateOf<Bitmap?>(null) }

    LaunchedEffect(visible, format, theme, artwork) {
        val loaded = artwork ?: return@LaunchedEffect
        try {
            val image = loaded.getOrThrow()
            bitmap = withContext(Dispatchers.Default) {
                ShareImages.render(context, visible, format, theme, image)
            }
        } catch (cancel: CancellationException) {
            throw cancel
        } catch (_: Exception) {
            error = "Не удалось создать изображение"
        }
    }

    val saveFile = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("image/png")) { uri ->
        val image = pendingSave
        pendingSave = null
        if (uri != null && image != null && api.ownerId() == owner && api.sessionIdentity() === login) {
            scope.launch {
                saving = true
                try {
                    withContext(Dispatchers.IO) {
                        check(api.ownerId() == owner && api.sessionIdentity() === login)
                        context.contentResolver.openOutputStream(uri)?.use {
                            check(image.compress(Bitmap.CompressFormat.PNG, 100, it))
                        } ?: error("Файл недоступен")
                    }
                    saved = true
                } catch (cancel: CancellationException) {
                    throw cancel
                } catch (_: Exception) {
                    error = "Не удалось сохранить файл"
                } finally {
                    saving = false
                }
            }
        }
    }
    val canExport = bitmap != null && !saving && pendingSave == null && api.ownerId() == owner && api.sessionIdentity() === login
    AlertDialog(
        onDismissRequest = { if (!saving) onClose() },
        title = { Text("Предпросмотр карточки") },
        text = {
            Column(
                Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                warning?.let { Text(it, color = MaterialTheme.colorScheme.secondary) }
                if (bitmap == null && error == null) LinearProgressIndicator(Modifier.fillMaxWidth())
                bitmap?.let {
                    Image(it.asImageBitmap(), "Изображение для экспорта",
                        Modifier.fillMaxWidth().heightIn(max = 300.dp), contentScale = ContentScale.Fit)
                }
                ShareOption("Формат", format.label, ShareFormat.entries, { it.label }) { format = it }
                ShareOption("Оформление", theme.label, ShareTheme.entries, { it.label }) { theme = it }
                val details = card.lines.mapNotNull(CardLine::detail).distinct() +
                    if (photoAvailable) listOf(CardDetail.PHOTO) else emptyList()
                details.forEach { detail ->
                    val included = detail in selected
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 44.dp).toggleable(included, role = Role.Checkbox) {
                            selected = if (it) selected + detail else selected - detail
                        },
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Checkbox(included, onCheckedChange = null)
                        Text(detail.label, Modifier.padding(start = 8.dp))
                    }
                }
                if (photo && artwork?.isSuccess == true && artwork.getOrNull() == null) {
                    Text("Фото недоступно. Можно продолжить без фото.")
                    TextButton({ revision++ }) { Text("Загрузить фото ещё раз") }
                }
                if (saved) Text("Изображение сохранено")
                error?.let {
                    Text(it, color = MaterialTheme.colorScheme.error)
                    if (bitmap == null) TextButton({ revision++ }) { Text("Повторить") }
                }
            }
        },
        confirmButton = {
            TextButton(
                {
                    val image = bitmap ?: return@TextButton
                    scope.launch {
                        saving = true
                        try {
                            val intent = withContext(Dispatchers.IO) {
                                check(api.ownerId() == owner && api.sessionIdentity() === login)
                                ShareImages.shareIntent(context, owner, image)
                            }
                            if (api.ownerId() == owner && api.sessionIdentity() === login) context.startActivity(intent)
                        } catch (cancel: CancellationException) {
                            throw cancel
                        } catch (_: Exception) {
                            error = "Не удалось открыть отправку"
                        } finally {
                            saving = false
                        }
                    }
                },
                enabled = canExport,
            ) { Text("Поделиться") }
        },
        dismissButton = {
            TextButton(
                {
                    pendingSave = bitmap
                    try {
                        saveFile.launch("KraPiva-${card.kind.name.lowercase()}.png")
                    } catch (_: Exception) {
                        pendingSave = null
                        error = "Не удалось выбрать место сохранения"
                    }
                },
                enabled = canExport,
            ) { Text("Сохранить") }
        },
    )
}

@Composable
private fun <T> ShareOption(label: String, current: String, items: List<T>, name: (T) -> String, select: (T) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    Box {
        OutlinedButton({ expanded = true }) { Text("$label · $current") }
        DropdownMenu(expanded, { expanded = false }) {
            items.forEach { item ->
                DropdownMenuItem(text = { Text(name(item)) }, onClick = { expanded = false; select(item) })
            }
        }
    }
}
