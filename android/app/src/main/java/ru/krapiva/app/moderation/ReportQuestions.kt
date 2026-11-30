package ru.krapiva.app.moderation

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.designsystem.ClubCard
import ru.krapiva.app.diary.objects

@Composable
internal fun ReportQuestions(api: AccountApi) {
    val scope = rememberCoroutineScope()
    var questions by remember(api) { mutableStateOf(emptyList<JSONObject>()) }
    var current by remember(api) { mutableStateOf<JSONObject?>(null) }
    var answer by remember(api) { mutableStateOf("") }
    var submitting by remember(api) { mutableStateOf(false) }
    var failure by remember(api) { mutableStateOf<String?>(null) }
    var sent by remember(api) { mutableStateOf(false) }

    suspend fun loadQuestions() {
        questions = api.json("v1/me/report-questions").getJSONArray("items").objects()
    }

    LaunchedEffect(api) {
        try {
            loadQuestions()
        } catch (error: Exception) {
            if (error is CancellationException) throw error
        }
    }

    if (questions.isNotEmpty()) {
        Text("Вопросы модерации", style = MaterialTheme.typography.titleLarge)
        questions.forEach { item ->
            ClubCard {
                Text(item.getString("question"))
                TextButton(onClick = {
                    answer = ""
                    failure = null
                    sent = false
                    current = item
                }) { Text("Ответить модератору") }
            }
        }
    }
    if (sent) Text("Ответ отправлен модератору.")
    current?.let { item ->
        AlertDialog(
            onDismissRequest = { if (!submitting) current = null },
            title = { Text("Ответ модератору") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(item.getString("question"))
                    OutlinedTextField(
                        answer, { answer = it.take(1500) }, Modifier.fillMaxWidth(),
                        enabled = !submitting, label = { Text("Ваш ответ") },
                    )
                    failure?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                }
            },
            confirmButton = {
                TextButton(enabled = !submitting && answer.isNotBlank(), onClick = {
                    submitting = true
                    failure = null
                    scope.launch {
                        try {
                            val id = item.getString("id")
                            api.json("v1/me/report-questions/$id/reply", "PUT", JSONObject().put("answer", answer.trim()))
                            questions = questions.filterNot { it.getString("id") == id }
                            sent = true
                            current = null
                        } catch (error: Exception) {
                            if (error is CancellationException) throw error
                            failure = error.message ?: "Не удалось отправить ответ. Повторите попытку."
                        } finally {
                            submitting = false
                        }
                    }
                }) { Text("Отправить ответ") }
            },
            dismissButton = { TextButton({ current = null }, enabled = !submitting) { Text("Отмена") } },
        )
    }
}
