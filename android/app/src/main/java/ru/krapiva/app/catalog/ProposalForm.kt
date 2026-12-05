package ru.krapiva.app.catalog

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
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import ru.krapiva.app.diary.objects
import java.util.UUID

internal val servingLabels = linkedMapOf("can" to "Банка", "bottle" to "Бутылка", "draft" to "Разливное", "other" to "Другое", "unknown" to "Не знаю")

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ProposalForm(state: CatalogState, model: CatalogViewModel, onCheckin: ((JSONObject?) -> Unit)?) {
    val existing = state.proposal
    val original = remember(existing) { existing?.getJSONObject("proposedData") ?: JSONObject() }
    var name by rememberSaveable(existing) { mutableStateOf(original.text("name") ?: state.filters.q) }
    var brewery by rememberSaveable(existing) { mutableStateOf(original.text("breweryName").orEmpty()) }
    var breweryId by rememberSaveable(existing) { mutableStateOf(original.text("breweryId")) }
    var serving by rememberSaveable(existing) { mutableStateOf(original.text("servingFormat") ?: original.text("packaging").takeIf { it in servingLabels }) }
    var barcode by rememberSaveable(existing) { mutableStateOf(original.text("gtin") ?: state.code.orEmpty()) }
    val requestId by rememberSaveable { mutableStateOf(UUID.randomUUID().toString()) }
    var photo by rememberSaveable { mutableStateOf<String?>(null) }
    var oldPhoto by rememberSaveable(existing) { mutableStateOf(original.text("imageAssetId")) }
    var rights by rememberSaveable(existing) { mutableStateOf(original.optBoolean("rightsConfirmed")) }
    var localError by rememberSaveable { mutableStateOf<String?>(null) }
    var checking by remember { mutableStateOf(false) }
    var candidates by remember { mutableStateOf<List<JSONObject>?>(null) }
    var breweries by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var choosingFormat by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val enabled = !state.busy && !checking
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) { photo = uri.toString(); rights = false }
    }
    LaunchedEffect(brewery, breweryId) {
        breweries = emptyList()
        if (breweryId == null && brewery.trim().length >= 2) {
            delay(300)
            try {
                breweries = model.proposalLookup("v1/breweries?q=${Uri.encode(brewery.trim())}&limit=5").getJSONArray("items").objects()
            } catch (e: Exception) {
                if (e is CancellationException) throw e
            }
        }
    }
    fun submit() {
        val data = JSONObject(original.toString()).put("name", name.trim()).put("breweryName", brewery.trim())
            .put("breweryId", breweryId ?: JSONObject.NULL).put("gtin", barcode.trim().ifBlank { null } ?: JSONObject.NULL)
            .put("rightsConfirmed", rights).put("imageAssetId", oldPhoto ?: JSONObject.NULL)
            .put("imageSource", if (photo != null) "Собственное фото пользователя" else original.text("imageSource") ?: JSONObject.NULL)
        // Preserve the fields of older submissions when editing one.
        if (existing == null || original.text("servingFormat") != null) {
            data.put("servingFormat", serving).put("packaging", serving.takeIf { it in setOf("can", "bottle", "draft") } ?: JSONObject.NULL)
        }
        if (existing == null) data.put("requestId", requestId)
        model.submit(data, photo)
    }
    candidates?.let { matches ->
        AlertDialog(
            onDismissRequest = { candidates = null }, title = { Text("Похожие позиции") },
            text = {
                Column(Modifier.heightIn(max = 280.dp).verticalScroll(rememberScrollState())) {
                    matches.forEach { item ->
                        TextButton({
                            candidates = null
                            if (onCheckin == null) model.detail(item.getString("id")) else onCheckin(item)
                        }, Modifier.fillMaxWidth()) {
                            Column {
                                Text(item.getString("name"))
                                Text(listOfNotNull(item.text("breweryName"), item.text("packaging"), item.text("volumeMl")?.let { "$it мл" }).joinToString(" · "))
                            }
                        }
                    }
                }
            },
            confirmButton = { TextButton({ candidates = null; submit() }) { Text("Это другая позиция") } },
            dismissButton = { TextButton({ candidates = null }) { Text("Назад") } },
        )
    }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        CatalogTitle(if (existing == null) "Добавить позицию" else "Исправить предложение")
        CatalogInput("Название", name, enabled) { name = it.take(200) }
        CatalogInput("Пивоварня", brewery, enabled) { brewery = it.take(200); breweryId = null }
        breweries.forEach { item ->
            TextButton({ brewery = item.getString("name"); breweryId = item.getString("id") }, enabled = enabled) {
                Text(item.getString("name"))
            }
        }
        if (existing == null || original.text("servingFormat") != null) {
            ExposedDropdownMenuBox(choosingFormat, { if (enabled) choosingFormat = it }) {
                OutlinedTextField(servingLabels[serving].orEmpty(), {}, Modifier.menuAnchor(MenuAnchorType.PrimaryNotEditable).fillMaxWidth(),
                    label = { Text("Формат подачи") }, readOnly = true, enabled = enabled,
                    trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(choosingFormat) })
                ExposedDropdownMenu(choosingFormat, { choosingFormat = false }) {
                    servingLabels.forEach { (value, label) ->
                        DropdownMenuItem(text = { Text(label) }, onClick = { serving = value; choosingFormat = false })
                    }
                }
            }
        }
        CatalogInput("Штрихкод (необязательно)", barcode, enabled) { barcode = it.filter(Char::isDigit).take(14) }
        TextButton({ picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }, enabled = enabled) {
            Text(if (photo == null && oldPhoto == null) "Добавить фото" else "Заменить фото")
        }
        if (photo != null || oldPhoto != null) {
            Row {
                Checkbox(rights, { rights = it }, enabled = enabled)
                Text("У меня есть право публиковать это фото", Modifier.padding(top = 12.dp))
            }
            TextButton({ photo = null; oldPhoto = null; rights = false }, enabled = enabled) { Text("Убрать фото") }
        }
        localError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        CatalogAction(if (checking) "Проверяем совпадения…" else "Отправить на проверку", enabled) {
            localError = when {
                name.isBlank() || brewery.isBlank() || (existing == null && serving == null) -> "Заполните название, пивоварню и формат подачи"
                barcode.isNotBlank() && Gtin.normalize(barcode.trim()) == null -> "Проверьте штрихкод"
                (photo != null || oldPhoto != null) && !rights -> "Подтвердите права на фото"
                else -> null
            }
            if (localError == null) {
                if (existing != null) submit() else scope.launch {
                    checking = true
                    try {
                        val path = buildString {
                            append("v1/positions/similar?name=${Uri.encode(name.trim())}&breweryName=${Uri.encode(brewery.trim())}")
                            if (barcode.isNotBlank()) append("&gtin=${Uri.encode(barcode.trim())}")
                            if (serving in setOf("bottle", "can", "draft")) append("&packaging=$serving")
                        }
                        val matches = model.proposalLookup(path).getJSONArray("items").objects().filter {
                            it.optString("match") in setOf("barcode", "name") || it.optDouble("score", 0.0) >= .65
                        }.take(5)
                        if (matches.isEmpty()) submit() else candidates = matches
                    } catch (e: Exception) {
                        if (e is CancellationException) throw e
                        localError = "Не удалось проверить совпадения. Повторите поиск."
                    } finally { checking = false }
                }
            }
        }
    }
}
