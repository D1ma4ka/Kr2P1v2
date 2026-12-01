package ru.krapiva.app.organizations

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.account.ApiFailure
import ru.krapiva.app.diary.objects
import ru.krapiva.app.moderation.ReportAction
import java.util.UUID

@Composable
internal fun BusinessDiscussion(api: AccountApi, id: String, expired: () -> Unit) {
    var open by rememberSaveable(id) { mutableStateOf(false) }
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        TextButton({ open = true }) { Text("Обсуждение") }
        ReportAction(api, "business_post", id, expired)
    }
    if (!open) return
    val scope = rememberCoroutineScope()
    val path = "v1/social/organization-publications/$id"
    var data by remember(id) { mutableStateOf<JSONObject?>(null) }
    var busy by remember(id) { mutableStateOf(false) }
    var error by remember(id) { mutableStateOf<String?>(null) }
    var body by rememberSaveable(id) { mutableStateOf("") }
    var commentId by rememberSaveable(id) { mutableStateOf(UUID.randomUUID().toString()) }
    var pending by rememberSaveable(id) { mutableStateOf(false) }

    suspend fun refresh(action: suspend () -> Unit = {}) {
        busy = true
        error = null
        try {
            action()
            data = api.json(path)
        } catch (failure: CancellationException) {
            throw failure
        } catch (failure: Exception) {
            if (failure is ApiFailure && failure.status == 401) expired()
            if (failure is ApiFailure && failure.status in setOf(400, 403, 404, 422)) pending = false
            error = if (failure is ApiFailure) failure.message else "Не удалось обновить обсуждение"
        } finally {
            busy = false
        }
    }

    LaunchedEffect(api, id) { refresh() }
    AlertDialog(
        onDismissRequest = { if (!busy) open = false },
        title = { Text("Обсуждение публикации") },
        text = {
            Column(
                Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                error?.let { message ->
                    Text(message, color = MaterialTheme.colorScheme.error)
                    if (data == null) TextButton({ scope.launch { refresh() } }, enabled = !busy) { Text("Повторить") }
                }
                data?.let { discussion ->
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        for ((reaction, label) in listOf("like" to "Нравится", "cheers" to "Поддерживаю")) {
                            val ownReaction = discussion.optString("myReaction") == reaction
                            val count = discussion.optInt(if (reaction == "like") "likes" else "cheers")
                            FilterChip(ownReaction, {
                                scope.launch {
                                    refresh {
                                        api.json("$path/reaction", "PUT",
                                            JSONObject().put("kind", if (ownReaction) JSONObject.NULL else reaction))
                                    }
                                }
                            }, label = { Text("$label $count") }, enabled = !busy)
                        }
                    }
                    OutlinedTextField(body, { body = it.take(2000) }, Modifier.fillMaxWidth(),
                        enabled = !busy && !pending, label = { Text("Ваш комментарий") })
                    TextButton({
                        pending = true
                        scope.launch {
                            refresh {
                                api.json("$path/comments/$commentId", "PUT", JSONObject().put("body", body.trim()))
                                body = ""
                                pending = false
                                commentId = UUID.randomUUID().toString()
                            }
                        }
                    }, enabled = !busy && body.isNotBlank()) { Text(if (pending) "Повторить отправку" else "Отправить") }
                    val comments = discussion.getJSONArray("comments").objects()
                    if (comments.isEmpty()) Text("Комментариев пока нет")
                    for (comment in comments) {
                        val target = comment.getString("id")
                        Text(comment.getString("author"), style = MaterialTheme.typography.labelLarge)
                        Text(comment.getString("body"))
                        if (comment.getBoolean("mine")) {
                            TextButton({
                                scope.launch { refresh { api.json("$path/comments/$target", "DELETE") } }
                            }, enabled = !busy) { Text("Удалить комментарий") }
                        } else ReportAction(api, "business_comment", target, expired)
                    }
                }
            }
        },
        confirmButton = { TextButton({ open = false }, enabled = !busy) { Text("Закрыть") } },
    )
}
