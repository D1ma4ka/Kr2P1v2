package ru.krapiva.app.pets

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import kotlin.math.min
import kotlin.math.roundToInt

private val foregroundSlots = listOf("floor_left", "floor_right", "table_top")
private val wallpaperArea = Path().apply {
    moveTo(185f, 73f)
    lineTo(267f, 73f)
    lineTo(267f, 132f)
    lineTo(175f, 132f)
    lineTo(175f, 76f)
    close()
}
private val floorArea = Path().apply {
    moveTo(201f, 240f)
    lineTo(RoomWidth, 240f)
    lineTo(RoomWidth, RoomHeight)
    lineTo(0f, RoomHeight)
    lineTo(0f, 326f)
    lineTo(64f, 326f)
    lineTo(67f, 249f)
    lineTo(197f, 249f)
    close()
}

internal fun DrawScope.drawKraBar(background: ImageBitmap, dark: Boolean, decor: Map<String, ImageBitmap>) =
    scale(size.width / RoomWidth, size.height / RoomHeight, Offset.Zero) {
        drawImage(background, dstSize = IntSize(RoomWidth.toInt(), RoomHeight.toInt()))
        decor["wallpaper"]?.let { clipPath(wallpaperArea) { tile(it, 68f, 65f, .9f) } }
        decor["flooring"]?.let { clipPath(floorArea) { tile(it, 240f, 180f, .78f) } }
        if (dark) {
            drawRect(Color(0x2820232B), size = Size(RoomWidth, RoomHeight))
            drawRect(
                Brush.radialGradient(listOf(Color.Transparent, Color(0x30322223)), Offset(182f, 246f), 234f),
                size = Size(RoomWidth, RoomHeight),
            )
        }
        roomDecorAreas.forEach { (slot, area) ->
            if (slot !in foregroundSlots) decor[slot]?.let { artwork(it, area) }
        }
        drawOval(Color(0x3B2A1911), Offset(RoomPetX - 56f, RoomPetFloor - 9f), Size(112f, 20f))
        drawOval(Color(0x412A1911), Offset(RoomPetX - 34f, RoomPetFloor - 5f), Size(68f, 13f))
    }

internal fun DrawScope.drawKraBarForeground(decor: Map<String, ImageBitmap>, food: ImageBitmap?) =
    scale(size.width / RoomWidth, size.height / RoomHeight, Offset.Zero) {
        foregroundSlots.forEach { slot -> decor[slot]?.let { artwork(it, roomDecorAreas.getValue(slot)) } }
        food?.let { artwork(it, roomServingArea) }
    }

private fun DrawScope.tile(image: ImageBitmap, y: Float, height: Float, alpha: Float) {
    val columns = 5
    val width = RoomWidth / columns
    val rowHeight = (width * image.height / image.width).coerceIn(18f, 108f)
    clipRect(0f, y, RoomWidth, y + height) {
        for (row in 0..(height / rowHeight).toInt()) {
            for (column in 0 until columns) {
                drawImage(
                    image, dstOffset = IntOffset((column * width).roundToInt(), (y + row * rowHeight).roundToInt()),
                    dstSize = IntSize(width.roundToInt() + 1, rowHeight.roundToInt() + 1), alpha = alpha,
                )
            }
        }
    }
}

private fun DrawScope.artwork(image: ImageBitmap, area: RoomArea) {
    val scale = min(area.width / image.width, area.height / image.height)
    val width = (image.width * scale).roundToInt().coerceAtLeast(1)
    val height = (image.height * scale).roundToInt().coerceAtLeast(1)
    drawImage(
        image, dstOffset = IntOffset((area.x + (area.width - width) / 2).roundToInt(), (area.y + area.height - height).roundToInt()),
        dstSize = IntSize(width, height),
    )
}
