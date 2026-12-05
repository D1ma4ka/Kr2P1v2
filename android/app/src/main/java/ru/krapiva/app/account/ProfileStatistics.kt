package ru.krapiva.app.account

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import org.json.JSONObject
import ru.krapiva.app.catalog.text
import ru.krapiva.app.designsystem.KraPivaColors
import ru.krapiva.app.diary.DiaryNumbers
import ru.krapiva.app.diary.objects

internal data class StyleShare(val name: String, val count: Int, val id: String = "unknown")

internal fun compactStyleShares(styles: List<StyleShare>): List<StyleShare> {
    val ranked = styles.filter { it.count > 0 }.sortedByDescending { it.count }
    if (ranked.size <= 6) return ranked
    return ranked.take(5) + StyleShare("Другие стили", ranked.drop(5).sumOf { it.count }, "other")
}

@Composable
internal fun RatingHistogram(stats: JSONObject, onRating: (Int?) -> Unit) {
    val counts = remember(stats) {
        val byRating = stats.getJSONArray("histogram").objects().associate { it.getInt("ratingQuarters") to it.getInt("count") }
        (1..20).map { byRating[it] ?: 0 }
    }
    val maximum = counts.maxOrNull() ?: 0
    var picker by remember { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text("Распределение оценок", style = MaterialTheme.typography.titleMedium)
        if (maximum == 0) {
            Text("Оценок пока нет", color = KraPivaColors.Muted)
        } else {
            val ink = MaterialTheme.colorScheme.primary
            val grid = MaterialTheme.colorScheme.outlineVariant
            val onSelect by rememberUpdatedState(onRating)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Column(Modifier.height(76.dp), verticalArrangement = Arrangement.SpaceBetween) {
                    Text(maximum.toString(), style = MaterialTheme.typography.labelSmall)
                    Text("0", style = MaterialTheme.typography.labelSmall)
                }
                Column(Modifier.weight(1f)) {
                    Canvas(Modifier.fillMaxWidth().height(76.dp).pointerInput(counts) {
                        detectTapGestures {
                            val index = (it.x / size.width * counts.size).toInt().coerceIn(counts.indices)
                            if (counts[index] > 0) onSelect(index + 1)
                        }
                    }) {
                        for (fraction in listOf(0f, .5f, 1f)) {
                            val y = size.height * fraction
                            drawLine(grid, Offset(0f, y), Offset(size.width, y), strokeWidth = 1.dp.toPx())
                        }
                        val slot = size.width / counts.size
                        counts.forEachIndexed { index, count ->
                            val height = size.height * count / maximum
                            if (count > 0) drawRect(ink, Offset(slot * index + slot * .15f, size.height - height), Size(slot * .7f, height))
                        }
                    }
                    Row(Modifier.fillMaxWidth()) {
                        for (rating in 1..5) Box(Modifier.weight(1f), contentAlignment = Alignment.CenterEnd) {
                            Text(rating.toString(), style = MaterialTheme.typography.labelSmall)
                        }
                    }
                }
            }
            TextButton({ picker = true }) { Text("Записи по оценке") }
        }
        val unrated = stats.getInt("unratedCheckins")
        if (unrated > 0) TextButton({ onRating(null) }) { Text("Без оценки · $unrated") }
    }
    if (picker) AlertDialog(
        onDismissRequest = { picker = false }, title = { Text("Записи по оценке") },
        text = {
            LazyColumn(Modifier.heightIn(max = 320.dp)) {
                items(counts.indices.filter { counts[it] > 0 }) { index ->
                    TextButton({ picker = false; onRating(index + 1) }, Modifier.fillMaxWidth()) {
                        Text("${DiaryNumbers.rating(index + 1)} · ${counts[index]}")
                    }
                }
            }
        }, confirmButton = { TextButton({ picker = false }) { Text("Закрыть") } },
    )
}

@Composable
internal fun StyleDonut(styles: List<StyleShare>, total: Int, onStyle: (String) -> Unit) {
    if (total <= 0) {
        Text("Стилей за этот период пока нет", color = KraPivaColors.Muted)
        return
    }
    val compact = remember(styles) { compactStyleShares(styles) }
    val colors = listOf(
        KraPivaColors.Amber, KraPivaColors.HopLight, Color(0xFF54899E), Color(0xFFAE7289), Color(0xFF8F79AC),
        MaterialTheme.colorScheme.outline,
    )
    var showOther by remember(styles) { mutableStateOf(false) }
    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
        Canvas(Modifier.size(116.dp)) {
            val stroke = 16.dp.toPx()
            var start = -90f
            compact.forEachIndexed { index, style ->
                val sweep = 360f * style.count / total
                drawArc(colors[index], start, sweep, useCenter = false, topLeft = Offset(stroke / 2, stroke / 2),
                    size = Size(size.width - stroke, size.height - stroke), style = Stroke(stroke))
                start += sweep
            }
        }
        Text(total.toString(), style = MaterialTheme.typography.headlineSmall)
    }
    compact.forEachIndexed { index, style ->
        ListItem(
            headlineContent = { Text(style.name) },
            leadingContent = { Box(Modifier.size(12.dp).background(colors[index], CircleShape)) },
            trailingContent = { Text("${style.count} · ${DiaryNumbers.average((100.0 * style.count / total).toString())}%") },
            modifier = Modifier.clickable(role = Role.Button) {
                if (style.id == "other") showOther = true else onStyle(style.id)
            },
        )
    }
    if (showOther) AlertDialog(
        onDismissRequest = { showOther = false }, title = { Text("Другие стили") },
        text = {
            LazyColumn(Modifier.heightIn(max = 320.dp)) {
                items(styles.filterNot { style -> compact.any { it.id == style.id } }) { style ->
                    TextButton({ showOther = false; onStyle(style.id) }, Modifier.fillMaxWidth()) { Text("${style.name} · ${style.count}") }
                }
            }
        }, confirmButton = { TextButton({ showOther = false }) { Text("Закрыть") } },
    )
}
