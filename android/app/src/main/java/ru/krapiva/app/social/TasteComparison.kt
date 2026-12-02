package ru.krapiva.app.social

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.account.ApiFailure
import ru.krapiva.app.diary.DiaryCard
import ru.krapiva.app.diary.objects
import ru.krapiva.app.diary.strings

@Composable
internal fun TasteSummary(result: JSONObject?, error: Boolean, enabled: Boolean, open: () -> Unit) {
    DiaryCard {
        Text("Наши вкусы", style = MaterialTheme.typography.titleLarge)
        if (result?.optString("status") == "ready") {
            TasteScore(result)
            result.names("favoriteStyles").take(2).takeIf { it.isNotEmpty() }?.let {
                Text("Общие любимые стили · ${it.joinToString(", ")}")
            }
            TextButton(open, enabled = enabled) { Text("Сравнить подробнее") }
        } else {
            TasteStatus(result, error)
        }
    }
}

@Composable
internal fun TasteDetails(result: JSONObject?, error: Boolean) {
    if (result?.optString("status") != "ready") {
        TasteStatus(result, error)
        return
    }
    DiaryCard {
        TasteScore(result)
        Text("Общие оценённые позиции · ${result.getInt("commonPositions")}")
        if (!result.isNull("averageRatingDifference")) {
            val difference = result.getDouble("averageRatingDifference").toString().replace('.', ',')
            Text("Средняя разница оценок · $difference из 5")
        }
        TasteNames(result, "favoriteStyles", "Общие любимые стили")
        TasteNames(result, "differentStyles", "Стили с разными предпочтениями")
        TasteNames(result, "favoriteBreweries", "Общие любимые пивоварни")
        TasteNames(result, "favoriteTags", "Общие вкусовые характеристики")
    }
    result.optJSONArray("styles")?.objects()?.takeIf { it.isNotEmpty() }?.let { styles ->
        DiaryCard {
            Text("Вкусовые профили", style = MaterialTheme.typography.titleLarge)
            Text("Оценки каждого стиля относительно личной средней.")
            for (style in styles) {
                Text(style.getString("name"), style = MaterialTheme.typography.titleMedium)
                Text("Вы · ${preference(style.getString("own"))}")
                Text("Друг · ${preference(style.getString("friend"))}")
            }
        }
    }
}

@Composable
private fun TasteScore(result: JSONObject) {
    val score = result.getInt("score")
    val confidence = when (result.getString("confidence")) {
        "high" -> "высокая"
        "medium" -> "средняя"
        else -> "низкая"
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Box(Modifier.size(64.dp), contentAlignment = Alignment.Center) {
            CircularProgressIndicator(
                progress = { score / 100f },
                modifier = Modifier.fillMaxWidth().size(64.dp).clearAndSetSemantics { },
            )
            Text("$score%", style = MaterialTheme.typography.titleMedium)
        }
        Column {
            Text("Вкусовая совместимость", style = MaterialTheme.typography.titleMedium)
            Text("Достоверность: $confidence", style = MaterialTheme.typography.bodyMedium)
        }
    }
}

@Composable
private fun TasteStatus(result: JSONObject?, error: Boolean) {
    Text(when {
        error -> "Не удалось загрузить сравнение. Попробуйте обновить страницу."
        result?.optString("status") == "insufficient" -> "Пока недостаточно данных для сравнения"
        result?.optString("status") == "unavailable" -> "Сравнение доступно, когда оба друга делятся вкусовым профилем."
        else -> "Сравнение сейчас недоступно."
    })
}

@Composable
private fun TasteNames(result: JSONObject, field: String, label: String) {
    val names = result.names(field)
    if (names.isEmpty()) return
    Text(label, style = MaterialTheme.typography.titleMedium)
    Text(names.joinToString(", "))
}

private fun JSONObject.names(field: String) = optJSONArray(field)?.strings().orEmpty()

private fun preference(value: String) = when (value) {
    "above" -> "выше средней"
    "below" -> "ниже средней"
    else -> "близко к средней"
}

@Composable
internal fun TasteVisibilitySetting(api: AccountApi, expired: () -> Unit) {
    val scope = rememberCoroutineScope()
    var visibility by remember(api) { mutableStateOf<String?>(null) }
    var attempt by remember(api) { mutableIntStateOf(0) }
    var loading by remember(api) { mutableStateOf(true) }
    var saving by remember(api) { mutableStateOf(false) }
    var error by remember(api) { mutableStateOf<String?>(null) }
    var supported by remember(api) { mutableStateOf(true) }
    val path = "v1/me/taste-visibility"
    LaunchedEffect(api, attempt) {
        loading = true
        error = null
        try {
            visibility = api.json(path).getString("visibility")
        } catch (failure: Exception) {
            if (failure is CancellationException) throw failure
            if (failure is ApiFailure && failure.status == 401) expired()
            if (failure is ApiFailure && failure.status == 404) supported = false
            else error = "Не удалось загрузить настройку."
        } finally {
            loading = false
        }
    }
    if (!supported) return
    Text("Кому доступен вкусовой профиль", style = MaterialTheme.typography.titleMedium)
    Text("Для сравнения используются оценки из записей, которые видны обоим друзьям.")
    if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
    error?.let {
        Text(it, color = MaterialTheme.colorScheme.error)
        if (visibility == null) TextButton({ attempt++ }, enabled = !loading) { Text("Повторить") }
    }
    val selected = visibility ?: return
    Column(Modifier.selectableGroup()) {
        for ((value, label) in listOf("friends" to "Друзьям", "nobody" to "Никому")) {
            Row(
                Modifier.fillMaxWidth().selectable(selected == value, !saving, Role.RadioButton) {
                    if (value != visibility) {
                        saving = true
                        error = null
                        scope.launch {
                            try {
                                visibility = api.json(path, "PUT", JSONObject().put("visibility", value))
                                    .getString("visibility")
                            } catch (failure: Exception) {
                                if (failure is CancellationException) throw failure
                                if (failure is ApiFailure && failure.status == 401) expired()
                                error = "Не удалось подтвердить сохранение. Проверьте настройку."
                                visibility = null
                            } finally {
                                saving = false
                            }
                        }
                    }
                }.padding(vertical = 14.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                RadioButton(selected == value, onClick = null, enabled = !saving)
                Text(label)
            }
        }
    }
}
