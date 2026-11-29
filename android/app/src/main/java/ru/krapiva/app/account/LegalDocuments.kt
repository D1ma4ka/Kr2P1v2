package ru.krapiva.app.account

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject

@Composable
internal fun LegalDocuments(api: AccountApi, signedIn: Boolean, close: () -> Unit) {
    var bundle by remember { mutableStateOf<JSONObject?>(null) }
    var selected by remember { mutableStateOf<JSONObject?>(null) }
    var accepted by remember { mutableStateOf(false) }
    var terms by remember { mutableStateOf(false) }
    var rules by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(true) }
    var attempt by remember { mutableIntStateOf(0) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(attempt, signedIn) {
        busy = true
        error = null
        terms = false
        rules = false
        try {
            val current = api.json("v1/legal/documents", secure = false)
            accepted = signedIn && api.json("v1/me/legal").getBoolean("accepted")
            bundle = current
        } catch (e: CancellationException) { throw e }
        catch (e: Exception) { error = "Не удалось загрузить документы. Проверьте связь и повторите." }
        finally { busy = false }
    }
    AlertDialog(onDismissRequest = close, title = { Text(selected?.getString("title") ?: "Документы и правила") },
        text = {
            key(selected, attempt) {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    val page = selected
                    val current = bundle
                    if (page != null) Text(page.getString("text").substringAfter('\n').trim())
                    else if (current != null) {
                        Text(if (current.getBoolean("approved")) "Действующая редакция" else "Проекты для ознакомления")
                        val docs = current.getJSONArray("documents")
                        for (i in 0 until docs.length()) {
                            val item = docs.getJSONObject(i)
                            TextButton({ selected = item }) { Text(item.getString("title")) }
                        }
                        if (accepted) Text("Текущая редакция принята")
                        else if (signedIn && current.getBoolean("approved")) {
                            FilterChip(terms, { terms = !terms }, label = { Text("Принимаю пользовательское соглашение") })
                            FilterChip(rules, { rules = !rules }, label = { Text("Принимаю правила сообщества и публикации") })
                            Button(enabled = terms && rules && !busy, onClick = {
                                busy = true
                                scope.launch {
                                    try {
                                        api.json("v1/me/legal", "PUT", JSONObject()
                                            .put("version", current.getString("version")).put("terms", terms).put("communityAndContent", rules))
                                        accepted = true
                                        error = null
                                    } catch (e: CancellationException) { throw e }
                                    catch (e: Exception) { error = "Принятие не подтверждено. Обновите документы и повторите." }
                                    finally { busy = false }
                                }
                            }) { Text("Подтвердить принятие") }
                        }
                    }
                    if (busy) LinearProgressIndicator()
                    error?.let { Text(it); TextButton({ bundle = null; attempt++ }) { Text("Обновить документы") } }
                }
            }
        },
        confirmButton = {
            TextButton({ if (selected != null) selected = null else close() }) {
                Text(if (selected != null) "К списку" else "Закрыть")
            }
        })
}
