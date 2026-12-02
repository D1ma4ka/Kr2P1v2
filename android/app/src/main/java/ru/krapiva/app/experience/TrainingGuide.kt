package ru.krapiva.app.experience

import android.Manifest
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.diary.objects
import ru.krapiva.app.places.cityChoiceLabel
import ru.krapiva.app.places.cityChoices
import ru.krapiva.app.places.hasLocationPermission

@Composable
internal fun TrainingGuide(api: AccountApi, training: Training, onCityChanged: (TrainingPreferences) -> Unit) {
    val guide = training.page ?: return
    val fullIntro = guide == TrainingPage.INTRO
    var step by remember(guide) { mutableIntStateOf(if (fullIntro) 0 else 1) }
    val last = if (fullIntro) 4 else 2
    var selected by remember(guide) { mutableStateOf(training.preferences) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val titles = listOf("Знакомство с KraPiva", "Интересующие стили", "Заведения рядом", "Каталог и дневник", "Друзья и питомцы")

    fun finish(skip: Boolean = false) {
        if (busy) return
        error = null
        busy = true
        scope.launch {
            try {
                if (skip) training.skipIntro()
                else {
                    training.save(selected, finishIntro = fullIntro)
                    onCityChanged(training.preferences)
                }
            } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
                error = "Не удалось сохранить. Проверьте соединение и повторите."
            } finally { busy = false }
        }
    }
    AlertDialog(
        onDismissRequest = {
            if (!busy) {
                if (fullIntro) finish(skip = true) else training.close()
            }
        },
        title = { Text(titles[step]) },
        text = {
            Column(Modifier.heightIn(max = 320.dp).verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                when (step) {
                    0 -> Text("KraPiva помогает вести личный дневник, искать пиво в каталоге и сохранять интересные места.")
                    1 -> StyleChoices(api, selected.styles, !busy) { selected = selected.copy(styles = it) }
                    2 -> CityChoices(api, selected.city, !busy) { selected = selected.copy(city = it) }
                    3 -> Text("Найди позицию по названию в каталоге или отсканируй штрихкод. В дневнике можно добавить запись или сохранить черновик.")
                    4 -> Text("В ленте видны записи друзей, которые они открыли для тебя. Комната питомца доступна из нижнего меню, когда захочешь познакомиться.")
                }
                if (step > (if (fullIntro) 0 else 1)) {
                    TextButton({ step-- }, enabled = !busy) { Text("Назад") }
                }
            }
        },
        dismissButton = {
            TextButton({
                if (fullIntro) finish(skip = true) else training.close()
            }, enabled = !busy) { Text(if (fullIntro) "Пропустить" else "Отмена") }
        },
        confirmButton = {
            TextButton({
                if (step < last) step++ else finish()
            }, enabled = !busy) { Text(if (step < last) "Далее" else "Готово") }
        },
    )
}

@Composable
private fun StyleChoices(api: AccountApi, selected: List<TrainingStyle>, enabled: Boolean, change: (List<TrainingStyle>) -> Unit) {
    Text("Выбери до пяти стилей для фильтров каталога и раздела «Открытия».")
    var query by remember { mutableStateOf("") }
    val options = rememberSearch(query) {
        api.json("v1/styles?limit=12&q=${Uri.encode(query.trim())}")
            .getJSONArray("items").objects()
    }
    OutlinedTextField(query, { query = it.take(80) }, label = { Text("Найти стиль") },
        singleLine = true, modifier = Modifier.fillMaxWidth(), enabled = enabled)
    for (style in selected) {
        FilterChip(true, { change(selected - style) }, { Text(style.name) }, enabled = enabled)
    }
    for (row in options) {
        val style = TrainingStyle(row.getString("id"), row.getString("name"))
        if (selected.none { it.id == style.id }) {
            TextButton({ change(selected + style) }, enabled = enabled && selected.size < 5) { Text(style.name) }
        }
    }
}

@Composable
private fun CityChoices(api: AccountApi, selected: JSONObject?, enabled: Boolean, change: (JSONObject?) -> Unit) {
    val context = LocalContext.current
    var locationAllowed by remember { mutableStateOf(hasLocationPermission(context)) }
    val requestLocation = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        locationAllowed = hasLocationPermission(context)
        if (locationAllowed) change(null)
    }
    Text("Выбери город или разреши геолокацию, чтобы увидеть заведения поблизости.")
    if (!locationAllowed) TextButton({
        requestLocation.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
    }, enabled = enabled) { Text("Разрешить геолокацию") }
    else TextButton({ change(null) }, enabled = enabled && selected != null) { Text("Использовать геолокацию") }
    selected?.let { city ->
        FilterChip(true, { change(null) }, { Text(cityChoiceLabel(city)) }, enabled = enabled)
    }
    var query by remember { mutableStateOf("") }
    val options = rememberSearch(query, minLength = 2) { cityChoices(api, query).filter { it.has("id") } }
    OutlinedTextField(query, { query = it.take(80) }, label = { Text("Найти город") },
        singleLine = true, modifier = Modifier.fillMaxWidth(), enabled = enabled)
    for (city in options) if (city.optInt("id") != selected?.optInt("id")) {
        TextButton({ change(city); query = "" }, enabled = enabled) { Text(cityChoiceLabel(city)) }
    }
}

@Composable
private fun rememberSearch(query: String, minLength: Int = 0, search: suspend () -> List<JSONObject>): List<JSONObject> {
    var rows by remember { mutableStateOf(emptyList<JSONObject>()) }
    var problem by remember { mutableStateOf(false) }
    var searching by remember { mutableStateOf(false) }
    LaunchedEffect(query) {
        rows = emptyList()
        problem = false
        searching = query.trim().length >= minLength
        if (!searching) return@LaunchedEffect
        try {
            delay(300)
            rows = search()
        } catch (error: Exception) {
            if (error is CancellationException) throw error
            problem = true
        } finally { searching = false }
    }
    if (searching) LinearProgressIndicator(Modifier.fillMaxWidth())
    if (problem) Text("Поиск недоступен. Можно продолжить знакомство.", color = MaterialTheme.colorScheme.error)
    return rows
}
