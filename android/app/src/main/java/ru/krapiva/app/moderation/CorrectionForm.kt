package ru.krapiva.app.moderation

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.account.ApiFailure
import ru.krapiva.app.designsystem.ClubGlyph
import ru.krapiva.app.designsystem.ClubIcon
import java.util.UUID

internal enum class CorrectionTarget(val apiName: String, val fields: List<Pair<String, String>>) {
    POSITION("position", listOf("name" to "Название", "brewery" to "Пивоварня", "style" to "Стиль",
        "abv" to "Крепость", "barcode" to "Штрихкод", "image" to "Изображение",
        "volume" to "Объём", "packaging" to "Упаковка", "duplicate" to "Дубликат", "other" to "Другая ошибка")),
    BREWERY("brewery", listOf("name" to "Название", "country" to "Страна", "city" to "Город",
        "address" to "Адрес", "website" to "Сайт", "logo" to "Логотип", "duplicate" to "Дубликат")),
    VENUE("venue", listOf("name" to "Название", "address" to "Адрес", "location" to "Место на карте",
        "hours" to "Время работы", "closed" to "Заведение закрылось", "contacts" to "Контакты",
        "menu" to "Неактуальное меню", "duplicate" to "Дубликат")),
    MENU("menu", listOf("outdated" to "Неактуальное меню")),
    BARCODE("barcode", listOf("wrong_position" to "Штрихкод привязан к другой позиции",
        "missing" to "Штрихкод отсутствует", "packaging" to "Ошибка упаковки", "volume" to "Другой объём")),
}

@Composable
internal fun CorrectionMenu(
    api: AccountApi,
    target: CorrectionTarget,
    id: String,
    upload: suspend (Uri) -> String,
    barcode: String? = null,
) {
    var menu by remember(id, target) { mutableStateOf(false) }
    var form by rememberSaveable(id, target) { mutableStateOf<CorrectionTarget?>(null) }
    Box {
        IconButton({ menu = true }) { ClubGlyph(ClubIcon.MORE, description = "Действия с карточкой") }
        DropdownMenu(menu, { menu = false }) {
            DropdownMenuItem({ Text("Сообщить об ошибке") }, { menu = false; form = target })
            barcode?.let {
                DropdownMenuItem({ Text("Сообщить об ошибке штрихкода") }, { menu = false; form = CorrectionTarget.BARCODE })
            }
        }
    }
    form?.let {
        CorrectionForm(api, it, if (it == CorrectionTarget.BARCODE) barcode ?: id else id, upload) { form = null }
    }
}

@Composable
private fun CorrectionForm(
    api: AccountApi,
    target: CorrectionTarget,
    id: String,
    upload: suspend (Uri) -> String,
    close: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var field by rememberSaveable(target, id) { mutableStateOf<String?>(null) }
    var value by rememberSaveable(target, id) { mutableStateOf("") }
    var note by rememberSaveable(target, id) { mutableStateOf("") }
    var link by rememberSaveable(target, id) { mutableStateOf("") }
    var rights by rememberSaveable(target, id) { mutableStateOf(false) }
    var evidence by rememberSaveable(target, id) { mutableStateOf<String?>(null) }
    var assetId by rememberSaveable(target, id) { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var sent by rememberSaveable(target, id) { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var submitted by remember { mutableStateOf<Pair<String, String>?>(null) }
    var fieldsOpen by remember { mutableStateOf(false) }
    val imageField = field in listOf("image", "logo")
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) { evidence = uri.toString(); assetId = null }
    }
    if (sent) {
        AlertDialog(close, title = { Text("Предложение отправлено") },
            text = { Text("Статус появится в разделе «Мои исправления».") },
            confirmButton = { TextButton(close) { Text("Готово") } })
        return
    }
    AlertDialog(
        onDismissRequest = { if (!busy) close() },
        title = { Text("Сообщить об ошибке") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Box {
                    OutlinedButton({ fieldsOpen = true }, enabled = !busy) {
                        Text(target.fields.firstOrNull { it.first == field }?.second ?: "Выберите тип ошибки")
                    }
                    DropdownMenu(fieldsOpen, { fieldsOpen = false }) {
                        target.fields.forEach { (key, label) ->
                            DropdownMenuItem({ Text(label) }, { field = key; fieldsOpen = false })
                        }
                    }
                }
                val label = when {
                    target == CorrectionTarget.BARCODE -> "Название и упаковка правильной позиции"
                    field == "location" -> "Широта, долгота"
                    field == "volume" -> "Объём в мл"
                    field == "barcode" -> "Правильный штрихкод"
                    field == "duplicate" -> "Где найти дубликат"
                    imageField -> "Описание изображения"
                    else -> "Правильное значение"
                }
                OutlinedTextField(value, { value = it.take(1000) }, label = { Text(label) },
                    enabled = !busy, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(note, { note = it.take(1500) }, label = { Text("Комментарий") },
                    enabled = !busy, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(link, { link = it.take(1000) }, label = { Text("Ссылка на источник") },
                    enabled = !busy, modifier = Modifier.fillMaxWidth(), singleLine = true)
                if (evidence == null) TextButton({
                    picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                }, enabled = !busy) { Text("Прикрепить фото") }
                else {
                    Text("Фото выбрано")
                    TextButton({ evidence = null; assetId = null }, enabled = !busy) { Text("Убрать фото") }
                    Row {
                        Checkbox(rights, { rights = it }, enabled = !busy)
                        Text("У меня есть право использовать это фото", Modifier.padding(top = 12.dp))
                    }
                }
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
            }
        },
        confirmButton = {
            TextButton({
                val selected = field ?: return@TextButton
                busy = true
                error = null
                scope.launch {
                    try {
                        val payload = JSONObject().put("targetType", target.apiName).put("targetKey", id)
                            .put("field", selected).put("proposedValue", value.trim()).put("rightsConfirmed", rights)
                        if (note.isNotBlank()) payload.put("comment", note.trim())
                        if (link.isNotBlank()) payload.put("sourceUrl", link.trim())
                        evidence?.let { uri ->
                            val asset = assetId ?: upload(Uri.parse(uri)).also { assetId = it }
                            payload.put("evidenceId", asset)
                        }
                        val encoded = payload.toString()
                        val request = submitted?.takeIf { it.first == encoded }?.second ?: UUID.randomUUID().toString()
                        submitted = encoded to request
                        api.json("v1/catalog-corrections/$request", "PUT", payload)
                        sent = true
                    } catch (cancel: CancellationException) {
                        throw cancel
                    } catch (failure: Exception) {
                        error = if (failure is ApiFailure) failure.message else "Не удалось отправить предложение. Повторите попытку."
                    } finally {
                        busy = false
                    }
                }
            }, enabled = !busy && field != null && (value.isNotBlank() || imageField && evidence != null)) { Text("Отправить") }
        },
        dismissButton = { TextButton(close, enabled = !busy) { Text("Отмена") } },
    )
}
