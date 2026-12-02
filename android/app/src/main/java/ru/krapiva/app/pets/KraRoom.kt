package ru.krapiva.app.pets

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi

internal const val RoomWidth = 360f
internal const val RoomHeight = 420f
internal const val RoomAspect = RoomWidth / RoomHeight
internal const val RoomPetX = 184f
internal const val RoomPetFloor = 365f
internal const val RoomPetHeight = 172f

internal data class RoomArea(val x: Float, val y: Float, val width: Float, val height: Float) {
    fun modifier(scope: BoxWithConstraintsScope) = with(scope) {
        val shapeWidth = maxWidth * (width / RoomWidth)
        val shapeHeight = maxHeight * (height / RoomHeight)
        val targetWidth = shapeWidth.coerceIn(48.dp.coerceAtMost(maxWidth), maxWidth)
        val targetHeight = shapeHeight.coerceIn(48.dp.coerceAtMost(maxHeight), maxHeight)
        val left = (maxWidth * (x / RoomWidth) - (targetWidth - shapeWidth) / 2)
            .coerceIn(0.dp, maxWidth - targetWidth)
        val top = (maxHeight * (y / RoomHeight) - (targetHeight - shapeHeight) / 2)
            .coerceIn(0.dp, maxHeight - targetHeight)
        Modifier.offset(left, top).size(targetWidth, targetHeight)
    }
}

private enum class RoomSymbol { TROPHY, HANGER, BOWL, LAMP }

private val shelfArea = RoomArea(45f, 82f, 214f, 88f)
private val wardrobeArea = RoomArea(275f, 132f, 80f, 193f)
private val foodArea = RoomArea(7f, 253f, 106f, 103f)
private val interiorArea = RoomArea(271f, 40f, 82f, 82f)
private val petArea = RoomArea(114f, 204f, 148f, 175f)

// Artwork fits within these openings and rests on the bottom edge.
internal val roomDecorAreas = mapOf(
    "shelf_slot_01" to RoomArea(49f, 84f, 44f, 37f),
    "shelf_slot_02" to RoomArea(135f, 84f, 51f, 37f),
    "shelf_slot_03" to RoomArea(78f, 127f, 46f, 37f),
    "shelf_slot_04" to RoomArea(185f, 127f, 48f, 37f),
    "wall_left" to RoomArea(6f, 133f, 35f, 67f),
    "wall_center" to RoomArea(113f, 35f, 132f, 41f),
    "wall_right" to RoomArea(282f, 46f, 57f, 70f),
    "table_top" to RoomArea(27f, 247f, 35f, 37f),
    "floor_left" to RoomArea(6f, 348f, 65f, 57f),
    "floor_right" to RoomArea(283f, 339f, 65f, 63f),
    "lighting" to RoomArea(151f, 0f, 64f, 35f),
)
internal val roomServingArea = RoomArea(65f, 255f, 32f, 30f)

@Composable
internal fun KraRoom(
    api: AccountApi,
    rig: PetRig?,
    gesture: PetGesture,
    adornments: Map<String, JSONObject>,
    decor: Map<String, JSONObject>,
    offline: Boolean,
    wardrobeOpen: Boolean,
    serving: JSONObject?,
    maxSceneWidth: Dp,
    onPet: () -> Unit,
    onWardrobe: () -> Unit,
    onShelf: () -> Unit,
    onFood: () -> Unit,
    onInterior: () -> Unit,
    interactive: Boolean = true,
    automaticIdle: Boolean = true,
) {
    val fits = rememberPetFits(api, rig, adornments, offline)
    val artwork = decor.mapNotNull { (slot, item) ->
        key(slot, item.optString("id")) {
            rememberItemArt(api, item, offline)?.let { bitmap ->
                slot to remember(bitmap) { bitmap.asImageBitmap() }
            }
        }
    }.toMap()
    val food = serving?.let { rememberItemArt(api, it, offline) }?.let { bitmap ->
        remember(bitmap) { bitmap.asImageBitmap() }
    }
    val dark = MaterialTheme.colorScheme.surface.luminance() < .22f
    val furniture = decor.filterKeys(artwork::containsKey).values.joinToString { it.getString("name") }
    val visibleSlots = fits.map(PetFit::equipmentSlot).toSet()
    val clothing = adornments.filterKeys(visibleSlots::contains).values.joinToString { it.getString("name") }
    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
        BoxWithConstraints(
            Modifier.widthIn(max = maxSceneWidth).fillMaxWidth().aspectRatio(RoomAspect)
                .clip(RoundedCornerShape(18.dp)).then(if (interactive) Modifier.testTag("kra-room") else Modifier)
                .semantics { if (furniture.isNotEmpty()) stateDescription = "Интерьер: $furniture" },
        ) {
            Canvas(Modifier.matchParentSize().graphicsLayer()) {
                drawKraBar(dark, wardrobeOpen, artwork)
            }
            rig?.let {
                AnimatedPet(it, gesture, Modifier.matchParentSize().graphicsLayer(), fits, room = true, automaticIdle = automaticIdle)
                if (interactive) RoomTarget(
                    petArea.modifier(this).testTag("pet-gesture-${gesture.clip}"),
                    "Питомец", onPet,
                    state = if (fits.isEmpty()) null else "Предметов надето: ${visibleSlots.size}. $clothing",
                )
            }
            if (food != null || "table_top" in artwork || "floor_left" in artwork || "floor_right" in artwork) {
                Canvas(Modifier.matchParentSize().graphicsLayer()) {
                    drawKraBarForeground(artwork, food)
                }
            }
            if (interactive) {
                RoomTarget(shelfArea.modifier(this).testTag("pet-page-COLLECTION"), "Коллекция наград", onShelf,
                    RoomSymbol.TROPHY, Alignment.CenterEnd)
                RoomTarget(interiorArea.modifier(this).testTag("pet-page-DECOR"), "Настроить интерьер", onInterior,
                    RoomSymbol.LAMP, Alignment.BottomCenter)
                RoomTarget(wardrobeArea.modifier(this).testTag("pet-page-WARDROBE"), "Открыть шкаф", onWardrobe,
                    RoomSymbol.HANGER)
                RoomTarget(foodArea.modifier(this).testTag("pet-page-FOOD"), "Лакомства", onFood,
                    RoomSymbol.BOWL)
            }
        }
    }
}

@Composable
private fun RoomTarget(
    modifier: Modifier,
    label: String,
    onClick: () -> Unit,
    symbol: RoomSymbol? = null,
    markerAlignment: Alignment = Alignment.Center,
    state: String? = null,
) {
    Box(
        modifier.clip(RoundedCornerShape(8.dp)).clickable(role = Role.Button, onClick = onClick)
            .semantics {
                contentDescription = label
                state?.let { stateDescription = it }
            }.padding(8.dp),
        contentAlignment = markerAlignment,
    ) {
        if (symbol != null) RoomMarker(symbol)
    }
}

@Composable
private fun RoomMarker(symbol: RoomSymbol) {
    Canvas(Modifier.size(26.dp).background(Color(0xe626231f), CircleShape).padding(5.dp)) {
        val stroke = Stroke(width = 1.7f, cap = StrokeCap.Round, join = StrokeJoin.Round)
        scale(size.width / 24f, size.height / 24f, Offset.Zero) {
            val icon = Path().apply {
                when (symbol) {
                    RoomSymbol.TROPHY -> {
                        moveTo(7f, 4f); lineTo(17f, 4f); lineTo(17f, 9f)
                        cubicTo(17f, 16f, 7f, 16f, 7f, 9f); close()
                        moveTo(7f, 6f); lineTo(3f, 6f); quadraticTo(3f, 12f, 7f, 12f)
                        moveTo(17f, 6f); lineTo(21f, 6f); quadraticTo(21f, 12f, 17f, 12f)
                        moveTo(12f, 15f); lineTo(12f, 20f)
                        moveTo(8f, 20f); lineTo(16f, 20f)
                    }
                    RoomSymbol.HANGER -> {
                        moveTo(9f, 6f); cubicTo(9f, 2f, 16f, 2f, 15f, 7f)
                        quadraticTo(14f, 9f, 12f, 10f); lineTo(12f, 12f)
                        lineTo(3f, 17f); quadraticTo(2f, 19f, 5f, 19f)
                        lineTo(19f, 19f); quadraticTo(22f, 19f, 21f, 17f); lineTo(12f, 12f)
                    }
                    RoomSymbol.BOWL -> {
                        moveTo(3f, 11f); lineTo(21f, 11f); quadraticTo(20f, 20f, 12f, 20f)
                        quadraticTo(4f, 20f, 3f, 11f); close()
                        moveTo(7f, 7f); quadraticTo(9f, 5f, 7f, 3f)
                        moveTo(12f, 7f); quadraticTo(14f, 5f, 12f, 3f)
                        moveTo(17f, 7f); quadraticTo(19f, 5f, 17f, 3f)
                    }
                    RoomSymbol.LAMP -> {
                        moveTo(8f, 4f); lineTo(16f, 4f); lineTo(20f, 13f); lineTo(4f, 13f); close()
                        moveTo(12f, 13f); lineTo(12f, 20f)
                        moveTo(7f, 20f); lineTo(17f, 20f)
                    }
                }
            }
            drawPath(icon, Color.White, style = stroke)
        }
    }
}
