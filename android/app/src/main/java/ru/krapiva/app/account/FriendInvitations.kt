package ru.krapiva.app.account

import android.content.ActivityNotFoundException
import android.content.Intent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import ru.krapiva.app.BuildConfig
import ru.krapiva.app.catalog.text

internal fun friendInvitationIntent(link: String): Intent = Intent.createChooser(
    Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_TEXT, "Найдите меня в KraPiva\n$link")
    },
    "Поделиться ссылкой",
)

@Composable
internal fun InviteFriends(profileId: String, dismiss: () -> Unit, showQr: () -> Unit, search: () -> Unit) {
    val context = LocalContext.current
    val link = remember(profileId) { ProfileQrLinks(BuildConfig.PROFILE_LINK_HOST).link(profileId) }
    var shareUnavailable by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = dismiss,
        title = { Text("Пригласить друзей") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                TextButton({
                    try {
                        context.startActivity(friendInvitationIntent(link))
                        dismiss()
                    } catch (_: ActivityNotFoundException) {
                        shareUnavailable = true
                    }
                }) { Text("Поделиться персональной ссылкой") }
                TextButton(showQr) { Text("Показать мой QR-код") }
                TextButton(search) { Text("Найти по имени или никнейму") }
                if (shareUnavailable) Text("Поделиться ссылкой не удалось.", color = MaterialTheme.colorScheme.error)
            }
        },
        confirmButton = { TextButton(dismiss) { Text("Закрыть") } },
    )
}

@Composable
internal fun OpenInvitation(api: AccountApi, owner: String, target: String, dismiss: () -> Unit, open: () -> Unit) {
    var revision by remember(owner, target) { mutableIntStateOf(0) }
    var message by remember(owner, target) { mutableStateOf<String?>(null) }
    var unavailable by remember(owner, target) { mutableStateOf(false) }
    var busy by remember(owner, target) { mutableStateOf(true) }
    var displayName by remember(owner, target) { mutableStateOf<String?>(null) }
    LaunchedEffect(api, owner, target, revision) {
        busy = true
        message = null
        unavailable = false
        try {
            if (owner == target) {
                unavailable = true
                message = "Это ваша ссылка на профиль."
            } else {
                displayName = api.json("v1/users/$target").text("displayName")
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            unavailable = e is ApiFailure && e.status == 404
            message = if (unavailable) "Профиль недоступен." else "Не удалось загрузить приглашение. Проверьте связь."
        } finally {
            busy = false
        }
    }
    AlertDialog(
        onDismissRequest = dismiss,
        title = { Text("Приглашение в друзья") },
        text = {
            Column {
                if (busy) LinearProgressIndicator()
                else Text(message ?: "${displayName.orEmpty()} приглашает вас в KraPiva.")
            }
        },
        confirmButton = {
            if (!busy && !unavailable) {
                if (message == null) TextButton(open) { Text("Открыть профиль") }
                else TextButton({ revision++ }) { Text("Повторить") }
            }
        },
        dismissButton = { TextButton(dismiss) { Text(if (unavailable) "Закрыть" else "Позже") } },
    )
}
