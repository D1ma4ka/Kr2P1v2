package ru.krapiva.app.pets

import android.graphics.BitmapFactory
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import ru.krapiva.app.R
import ru.krapiva.app.designsystem.takeCodePoints

@Composable
internal fun KrapiCoinMark(modifier: Modifier = Modifier.size(22.dp)) {
    Image(painterResource(R.drawable.ic_krapicoin), null, modifier)
}

@Composable
internal fun KrapiCoinActivityRule() {
    Text("За первую подходящую активность в сутки начисляются 2 KrapiCoin (KC). Можно сохранить новое заведение, добавить новую позицию в список желаний или опубликовать запись в дневнике. Сутки начинаются в 00:00 UTC.")
}

@Composable
private fun StarterCard(item: JSONObject, selected: Boolean, choose: () -> Unit, modifier: Modifier) {
    val id = item.getString("id")
    val assets = LocalContext.current.assets
    val image by produceState<ImageBitmap?>(null, id) {
        value = withContext(Dispatchers.IO) {
            try {
                assets.open("pets/rigs/$id/neutral.webp").use {
                    BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = 4 })?.asImageBitmap()
                }
            } catch (_: java.io.IOException) { null }
        }
    }
    Surface(
        modifier.selectable(selected, role = Role.RadioButton, onClick = choose),
        shape = MaterialTheme.shapes.large,
        color = if (selected) MaterialTheme.colorScheme.secondaryContainer else MaterialTheme.colorScheme.surfaceVariant,
        border = if (selected) BorderStroke(2.dp, MaterialTheme.colorScheme.primary) else null,
    ) {
        Column(Modifier.padding(10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Box(Modifier.fillMaxWidth().height(112.dp), contentAlignment = Alignment.Center) {
                image?.let { Image(it, null, Modifier.fillMaxSize().testTag("pet-preview-$id")) }
            }
            Text(item.getString("name"), style = MaterialTheme.typography.titleMedium)
        }
    }
}

@Composable
internal fun PetOnboarding(
    definitions: List<JSONObject>, existing: JSONObject?, online: Boolean, busy: Boolean,
    onStep: () -> Unit, onFinish: (String, String) -> Unit,
) {
    var step by rememberSaveable { mutableIntStateOf(0) }
    var selected by rememberSaveable { mutableStateOf(existing?.getString("definitionId")) }
    var name by rememberSaveable { mutableStateOf(existing?.getString("name").orEmpty()) }
    val choice = definitions.find { it.getString("id") == selected }
    fun go(next: Int) { step = next; onStep() }
    BackHandler(step > 0 && !busy) { go(step - 1) }

    Text("Шаг ${step + 1} из 4", style = MaterialTheme.typography.labelLarge)
    val title = listOf("Твой новый компаньон", "Выбери питомца", "Как его зовут?", "Знакомство с KrapiCoin")[step]
    Text(title, style = MaterialTheme.typography.headlineMedium)
    when (step) {
        0 -> {
            Text("У питомца есть своя комната. Можно подобрать ему одежду и собирать памятные вещи. Заглядывай, когда захочется.")
            if (existing != null) Text("Это повторное знакомство. Твой питомец и его имя сохранятся.")
        }
        1 -> {
            Column(Modifier.selectableGroup(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                definitions.chunked(2).forEach { pair ->
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        pair.forEach { item ->
                            val id = item.getString("id")
                            StarterCard(item, selected == id, { selected = id }, Modifier.weight(1f))
                        }
                        if (pair.size == 1) Spacer(Modifier.weight(1f))
                    }
                }
            }
            choice?.let { Text(it.getString("personality")) }
        }
        2 -> OutlinedTextField(name, { name = it.filterNot(Char::isISOControl).takeCodePoints(32) },
            Modifier.fillMaxWidth().testTag("pet-name"), label = { Text("Имя питомца") }, singleLine = true,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words))
        3 -> {
            KrapiCoinMark(Modifier.size(58.dp))
            KrapiCoinActivityRule()
            Text("В магазине монеты можно потратить на одежду и декор. Купленную одежду найдёшь в гардеробе, памятные предметы событий — в коллекции.")
            Text("KrapiCoin действуют только внутри KraPiva. У монет нет денежной стоимости, обмена на деньги и вывода. Во время перерыва баланс сохраняется.")
        }
    }
    val canContinue = when (step) {
        1 -> choice != null
        2 -> name.isNotBlank()
        3 -> existing != null || online && choice != null && name.isNotBlank()
        else -> true
    }
    if (step == 3 && existing == null && !online) Text("Для регистрации питомца подключись к интернету.")
    Button({
        if (step < 3) go(step + 1) else onFinish(selected.orEmpty(), name.trim())
    }, Modifier.fillMaxWidth().testTag(if (step == 3) "pet-adopt" else "pet-next"), enabled = !busy && canContinue) {
        Text(if (step == 3) "В комнату питомца" else "Далее")
    }
    if (step > 0) TextButton({ go(step - 1) }, enabled = !busy) { Text("Назад") }
}
