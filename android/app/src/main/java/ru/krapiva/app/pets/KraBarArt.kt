package ru.krapiva.app.pets

import android.graphics.Paint
import android.graphics.Typeface
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import kotlin.math.min
import kotlin.math.roundToInt

private val Ink = Color(0xff251c19)
private val Walnut = Color(0xff50372b)
private val Oak = Color(0xff9d6746)
private val Edge = Color(0xffd9a46c)
private val Brass = Color(0xffcb9554)
private val Light = Color(0xffffdc9b)
private val ShelfSlots = listOf("shelf_slot_01", "shelf_slot_02", "shelf_slot_03", "shelf_slot_04")
private val ForegroundSlots = listOf("floor_left", "floor_right", "table_top")
private const val FloorStart = 282f

internal fun DrawScope.drawKraBar(
    dark: Boolean,
    wardrobeOpen: Boolean,
    decor: Map<String, ImageBitmap>,
) = scale(size.width / RoomWidth, size.height / RoomHeight, Offset.Zero) {
    roomSurfaces(dark, decor)
    lightPool(180f, 37f, 160f, if (dark) 0x53ffba67 else 0x41ffd18b)
    backBar(dark, decor)
    cabinet(wardrobeOpen)
    snackTable()

    if ("wall_center" !in decor) brandPlaque()
    if ("wall_right" !in decor) wallPrint()
    roomDecorAreas.forEach { (slot, area) ->
        if (slot !in ShelfSlots && slot !in ForegroundSlots) decor[slot]?.let { artwork(it, area) }
    }
    if ("lighting" !in decor) pendant()
}

internal fun DrawScope.drawKraBarForeground(
    decor: Map<String, ImageBitmap>,
    food: ImageBitmap?,
) = scale(size.width / RoomWidth, size.height / RoomHeight, Offset.Zero) {
    ForegroundSlots.forEach { slot ->
        decor[slot]?.let { artwork(it, roomDecorAreas.getValue(slot)) }
    }
    food?.let { artwork(it, roomServingArea) }
}

private fun DrawScope.roomSurfaces(dark: Boolean, decor: Map<String, ImageBitmap>) {
    val wall = if (dark) Color(0xff414c43) else Color(0xff798477)
    val wallEdge = if (dark) Color(0xff202a27) else Color(0xff4a594e)
    drawRect(
        Brush.radialGradient(listOf(wall, wallEdge), Offset(177f, 109f), 232f),
        size = Size(RoomWidth, FloorStart),
    )
    decor["wallpaper"]?.let { tile(it, 0f, FloorStart, .54f, 5) }
    for (row in 0..9) {
        val y = 40f + row * 23f
        line(Color(0x43202a24), 26f, y, 335f, y, .8f)
        line(Color(0x24c4c1a1), 26f, y + 1f, 335f, y + 1f, .65f)
        for (column in 0..6) {
            val x = 30f + column * 49f + (row % 2) * 24f
            if (x < 335f) line(Color(0x38212c25), x, y, x, y + 22f, .8f)
        }
    }
    polygon(Color(0x4b18231f), 0f, 0f, 28f, 31f, 28f, 273f, 0f, 299f)
    polygon(Color(0x621d2421), 335f, 31f, 360f, 0f, 360f, 300f, 335f, 273f)
    panel(Brush.verticalGradient(listOf(Ink, Walnut), 0f, 17f), 0f, 0f, RoomWidth, 17f)
    line(Oak, 0f, 16f, 360f, 16f)
    for (x in listOf(27f, 335f)) {
        line(Color(0x74202924), x, 18f, x, 275f, 2f)
    }

    val floor = if (dark) listOf(Color(0xff493528), Color(0xff70503b), Color(0xff352822))
        else listOf(Color(0xff77563d), Color(0xffaa7c55), Color(0xff6d4d37))
    panel(Brush.verticalGradient(floor, FloorStart, RoomHeight), 0f, FloorStart, RoomWidth, RoomHeight - FloorStart)
    decor["flooring"]?.let { tile(it, FloorStart, RoomHeight - FloorStart, .75f, 5) }
    for (end in -270..630 step 54) {
        val start = 180f + (end - 180f) * .38f
        line(Color(0x7333231b), start, FloorStart, end.toFloat(), RoomHeight, 1.15f)
        line(Color(0x55edb57d), start + 1f, FloorStart, end + 1.7f, RoomHeight, .65f)
    }
    for (y in listOf(295f, 314f, 341f, 377f)) {
        line(Color(0x3b33231b), 0f, y, RoomWidth, y, .9f)
    }
    panel(Ink, 0f, 275f, RoomWidth, 8f)
    line(Oak, 0f, 275f, RoomWidth, 275f, 1.2f)

    lightPool(182f, 331f, 130f, if (dark) 0x41ffb567 else 0x29ffe6aa)
    val rug = if (dark) Color(0xff35463a) else Color(0xff52604d)
    val rugTop = RoomPetFloor - 34f
    val outer = Offset(82f, rugTop)
    drawOval(Color(0x6a231b17), outer + Offset(0f, 3f), Size(203f, 67f))
    drawOval(Brush.verticalGradient(listOf(rug, rug, Color(0xff2c3b33)), rugTop, rugTop + 66f), outer, Size(203f, 66f))
    drawOval(Color(0x9abc9567), outer + Offset(5f, 4f), Size(193f, 58f), style = Stroke(1.4f))
    drawOval(Color(0x60d1a773), outer + Offset(10f, 7f), Size(183f, 52f), style = Stroke(.7f))
}

private fun DrawScope.backBar(dark: Boolean, decor: Map<String, ImageBitmap>) {
    shadow(35f, 267f, 246f, 27f)
    panel(Color(0x8c1c201a), 42f, 86f, 229f, 132f, 7f)
    panel(Walnut, 40f, 80f, 228f, 134f, 6f)
    panel(Brush.verticalGradient(listOf(Oak, Ink), 81f, 212f), 42f, 82f, 224f, 130f, 5f)
    panel(Brush.verticalGradient(listOf(Color(0xff292a25), Color(0xff414338), Color(0xff292d27)), 88f, 216f),
        47f, 86f, 214f, 128f, 3f)
    for (y in listOf(93f, 136f, 177f)) {
        panel(Brush.verticalGradient(listOf(Color(0x69f1af5d), Color.Transparent), y, y + 32f),
            49f, y, 210f, 32f)
        line(Color(0x7cf7bb79), 51f, y, 257f, y, 1f)
    }
    for (y in listOf(121f, 164f)) {
        panel(Ink, 44f, y, 220f, 7f, 1.5f)
        panel(Oak, 44f, y, 220f, 2.5f, 1f)
        line(Edge, 47f, y, 261f, y, .85f)
        line(Color(0xff594030), 50f, y + 4f, 259f, y + 4f, .6f)
    }
    for (x in listOf(99f, 114f, 210f, 225f)) {
        bottle(x, 120f, if (x == 114f || x == 210f) 24f else 18f,
            if (x < 200f) Color(0xff81704a) else Color(0xff536d58))
    }
    for (x in listOf(52f, 67f, 139f, 154f, 169f)) glass(x, 163f)
    ShelfSlots.forEach { slot -> decor[slot]?.let { artwork(it, roomDecorAreas.getValue(slot)) } }

    panel(Ink, 48f, 224f, 218f, 56f, 4f)
    val front = if (dark) Color(0xff47564b) else Color(0xff596b5b)
    panel(Brush.verticalGradient(listOf(front, Color(0xff29382f)), 224f, 275f), 52f, 227f, 210f, 46f, 2f)
    for (x in 55..261 step 5) {
        line(Color(0x56301f1a), x.toFloat(), 231f, x.toFloat(), 269f, 1.1f)
        line(Color(0x41839b7e), x + 1.2f, 231f, x + 1.2f, 268f, .6f)
    }
    for (x in listOf(63f, 155f, 249f)) line(Ink, x, 269f, x, 277f, 2.2f)
    line(Color(0xff6c4b37), 59f, 270f, 255f, 270f, 3.5f)
    line(Brass, 60f, 268.8f, 254f, 268.8f, 1.4f)

    polygon(Oak, 36f, 217f, 49f, 202f, 261f, 202f, 275f, 217f)
    line(Edge, 51f, 203f, 260f, 203f, .8f)
    panel(Ink, 35f, 217f, 241f, 11f, 3f)
    panel(Brush.verticalGradient(listOf(Edge, Oak, Walnut), 215f, 222f), 35f, 215f, 241f, 7f, 2f)
    line(Color(0xfff1ac69), 46f, 226f, 265f, 226f, 1.2f)

    panel(Color(0xff473d2f), 89f, 202f, 111f, 9f, 2f)
    panel(Brush.verticalGradient(listOf(Brass, Ink), 203f, 211f), 91f, 203f, 107f, 7f, 1.5f)
    for (x in 95..193 step 4) line(Color(0xff483a31), x.toFloat(), 205f, x + 1.5f, 208f, .65f)
    for ((x, handle) in listOf(103f to Oak, 128f to Color(0xff365143), 153f to Oak, 178f to Color(0xff783f35))) {
        beerTap(x, handle)
    }
    glass(231f, 206f)
}

private fun DrawScope.beerTap(x: Float, handle: Color) {
    drawOval(Ink, Offset(x - 7f, 200f), Size(14f, 5f))
    drawOval(Brass, Offset(x - 6f, 199f), Size(12f, 4f))
    val neck = Path().apply {
        moveTo(x, 201f)
        lineTo(x, 187f)
        cubicTo(x, 179f, x + 11f, 180f, x + 11f, 187f)
        lineTo(x + 11f, 191f)
    }
    drawPath(neck, Color(0xff503b2f), style = Stroke(6.3f, cap = StrokeCap.Round))
    drawPath(neck, Brush.horizontalGradient(listOf(Light, Brass, Color(0xff746052), Light), x - 3f, x + 14f),
        style = Stroke(4.2f, cap = StrokeCap.Round))
    line(Brass, x + 3f, 180f, x + 6f, 173f, 2.1f)
    polygon(handle, x + 3f, 176f, x + 4f, 169f, x + 12f, 169f, x + 8f, 176f)
    line(Color(0x9affdaa0), x + 5f, 169.5f, x + 11f, 169.5f, .75f)
}

private fun DrawScope.cabinet(open: Boolean) {
    shadow(265f, 315f, 93f, 21f)
    panel(Ink, 285f, 305f, 6f, 21f, 1.5f)
    panel(Ink, 340f, 305f, 6f, 21f, 1.5f)
    polygon(Walnut, 271f, 146f, 281f, 134f, 281f, 316f, 271f, 307f)
    panel(Ink, 279f, 134f, 73f, 185f, 5f)
    panel(Brush.horizontalGradient(listOf(Walnut, Oak, Walnut), 281f, 350f), 281f, 137f, 69f, 178f, 4f)
    panel(Edge, 276f, 132f, 78f, 4f, 1.5f)
    panel(Walnut, 277f, 136f, 76f, 4f, 1f)
    panel(Ink, 284f, 144f, 63f, 138f, 3f)
    if (open) {
        panel(Brush.verticalGradient(listOf(Color(0xff584032), Ink), 145f, 279f), 286f, 146f, 59f, 134f, 2f)
        line(Brass, 287f, 162f, 343f, 162f, 1.5f)
        for ((x, fabric) in listOf(296f to Color(0xff987458), 313f to Color(0xff586f5c), 330f to Color(0xff9a6550))) {
            line(Brass, x, 162f, x, 173f)
            polygon(fabric, x, 171f, x + 9f, 177f, x + 7f, 210f, x - 7f, 210f, x - 9f, 177f)
            line(fabric.copy(alpha = .6f), x - 5f, 211f, x + 5f, 211f, 1.2f)
        }
        panel(Oak, 286f, 232f, 59f, 4f, 1f)
        panel(Color(0xff576951), 295f, 225f, 28f, 7f, 2f)
        panel(Color(0xff9d7854), 299f, 220f, 20f, 5f, 1f)
        polygon(Oak, 341f, 145f, 358f, 155f, 358f, 277f, 341f, 281f)
        line(Edge, 355f, 157f, 355f, 274f)
        line(Brass, 351f, 208f, 351f, 219f, 2.2f)
    } else {
        for (x in listOf(286f, 316f)) {
            panel(Brush.horizontalGradient(listOf(Oak, Walnut, Color(0xff805b42)), x, x + 29f), x, 146f, 29f, 134f, 1.8f)
            drawRoundRect(Color(0xffa57a54), Offset(x + 3f, 151f), Size(23f, 122f), CornerRadius(2f), style = Stroke(1.1f))
            for (i in 0..3) {
                val grain = x + 7f + 4f * i
                line(Color(0x32e3a675), grain, 157f + i * 2f, grain, 263f - i * 3f, .65f)
            }
        }
        line(Brass, 310f, 210f, 310f, 223f, 2.2f)
        line(Brass, 321f, 210f, 321f, 223f, 2.2f)
    }
    panel(Walnut, 285f, 286f, 61f, 25f, 2f)
    line(Oak, 287f, 289f, 343f, 289f)
    line(Brass, 310f, 298f, 321f, 298f, 2.2f)
}

private fun DrawScope.snackTable() {
    shadow(9f, 344f, 107f, 25f)
    shadow(107f, 353f, 44f, 12f)
    line(Ink, 115f, 338f, 111f, 360f, 4.8f)
    line(Ink, 142f, 338f, 146f, 360f, 4.8f)
    line(Brass, 113f, 352f, 144f, 352f, 1.2f)
    drawOval(Walnut, Offset(107f, 331f), Size(44f, 13f))
    drawOval(Color(0xff966049), Offset(107f, 329f), Size(44f, 10f))
    drawArc(Edge, 10f, 160f, false, Offset(109f, 330f), Size(40f, 8f), style = Stroke(.8f))

    line(Ink, 25f, 291f, 21f, 353f, 6f)
    line(Ink, 95f, 291f, 99f, 352f, 6f)
    line(Oak, 23f, 341f, 97f, 341f, 2f)
    line(Color(0x9caf855a), 27f, 302f, 24f, 351f, 1f)
    line(Color(0x9caf855a), 96f, 303f, 98f, 350f, 1f)
    polygon(Oak, 10f, 289f, 24f, 270f, 95f, 270f, 111f, 289f)
    line(Edge, 27f, 271f, 93f, 271f, 1f)
    line(Walnut, 15f, 285f, 106f, 285f, .7f)
    panel(Brush.verticalGradient(listOf(Edge, Walnut), 288f, 297f), 10f, 288f, 101f, 9f, 2f)
    drawOval(Color(0x8b3f2c24), Offset(63f, 278f), Size(35f, 9f))
    drawOval(Color(0xffd8ba95), Offset(63f, 276f), Size(35f, 8f))
    drawOval(Color(0xffa58061), Offset(68f, 277f), Size(25f, 5f))
    // A small jar is part of the furniture. An actual serving is drawn from the inventory above the plate.
    panel(Color(0xff534537), 18f, 263f, 11f, 17f, 3f)
    panel(Color(0xffc1a079), 18f, 260f, 11f, 5f, 1.4f)
    panel(Color(0xffaf895a), 19f, 269f, 9f, 5f, 1f)
}

private fun DrawScope.brandPlaque() {
    panel(Color(0x62221e18), 119f, 44f, 127f, 31f, 8f)
    panel(Brush.verticalGradient(listOf(Color(0xff383d30), Color(0xff252d26)), 42f, 72f), 118f, 42f, 127f, 31f, 8f)
    drawRoundRect(Brass, Offset(120f, 44f), Size(123f, 27f), CornerRadius(6f), style = Stroke(.9f))
    drawIntoCanvas { canvas ->
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            typeface = Typeface.create("serif", Typeface.BOLD)
            color = 0xffefd3a7.toInt()
            textAlign = Paint.Align.CENTER
            textSize = 18f
        }
        canvas.nativeCanvas.drawText("KraPiva", 181.5f, 64f, paint)
    }
    for (x in listOf(128f, 235f)) drawCircle(Brass, 1.4f, Offset(x, 57f))
}

private fun DrawScope.wallPrint() {
    panel(Walnut, 294f, 49f, 37f, 52f, 3f)
    panel(Brass, 296f, 50f, 33f, 48f, 2f)
    panel(Color(0xffcdb58c), 298f, 52f, 29f, 44f, 1f)
    line(Color(0xff5c6142), 311f, 61f, 314f, 88f, 1.3f)
    for (row in 0..3) {
        val y = 63f + 5f * row
        drawOval(Color(0xff6a7147), Offset(306f, y), Size(7f, 4f))
        drawOval(Color(0xff798055), Offset(313f, y + 1f), Size(7f, 4f))
    }
}

private fun DrawScope.pendant() {
    line(Ink, 181f, 0f, 181f, 25f, 2.2f)
    lightPool(181f, 41f, 41f, 0x88ffbd68)
    drawOval(Light, Offset(161f, 31f), Size(40f, 9f))
    polygon(Color(0xff624c39), 158f, 35f, 170f, 22f, 192f, 22f, 204f, 35f)
    line(Edge, 169f, 24f, 192f, 24f, 1.25f)
    line(Brass, 159f, 35f, 203f, 35f, 1.4f)
}

private fun DrawScope.lightPool(x: Float, y: Float, radius: Float, tint: Long) {
    val center = Offset(x, y)
    drawCircle(Brush.radialGradient(listOf(Color(tint), Color.Transparent), center, radius), radius, center)
}

private fun DrawScope.bottle(x: Float, y: Float, height: Float, tint: Color) {
    panel(tint, x + 2.7f, y - height, 5f, 10f, 1.2f)
    panel(Brush.horizontalGradient(listOf(Color(0xff343c30), tint, Color(0xff37362d)), x, x + 11f),
        x, y - height + 7f, 11f, height - 7f, 2.7f)
    line(Brass, x + 2.7f, y - height, x + 7.7f, y - height, 1.4f)
    line(Color(0x99e2d0a7), x + 2f, y - height + 9f, x + 2f, y - 3f, .7f)
    panel(Color(0xffa58b62), x + 4f, y - 9f, 5f, 5.5f, .6f)
}

private fun DrawScope.glass(x: Float, base: Float) {
    polygon(Color(0x596e9a88), x, base - 11f, x + 10f, base - 11f, x + 8f, base, x + 2f, base)
    line(Color(0xa5dfd7b4), x, base - 11f, x + 10f, base - 11f, .8f)
    line(Color(0x9ad6d3b6), x + 2f, base - 9f, x + 3f, base - 2f, .7f)
    line(Color(0x64e5d1a4), x + 2f, base, x + 8f, base, .75f)
}

private fun DrawScope.tile(image: ImageBitmap, y: Float, height: Float, alpha: Float, columns: Int) {
    val width = RoomWidth / columns
    val rowHeight = width * image.height / image.width
    clipRect(0f, y, RoomWidth, y + height) {
        for (row in 0..(height / rowHeight).toInt()) for (column in 0 until columns) {
            drawImage(image, dstOffset = IntOffset((column * width).roundToInt(), (y + row * rowHeight).roundToInt()),
                dstSize = IntSize(width.roundToInt() + 1, rowHeight.roundToInt() + 1), alpha = alpha)
        }
    }
}

private fun DrawScope.artwork(image: ImageBitmap, area: RoomArea) {
    val scale = min(area.width / image.width, area.height / image.height)
    val width = (image.width * scale).roundToInt().coerceAtLeast(1)
    val height = (image.height * scale).roundToInt().coerceAtLeast(1)
    drawImage(image,
        dstOffset = IntOffset((area.x + (area.width - width) / 2).roundToInt(), (area.y + area.height - height).roundToInt()),
        dstSize = IntSize(width, height),
    )
}

private fun DrawScope.shadow(x: Float, y: Float, width: Float, height: Float) {
    drawOval(Color(0x39251a14), Offset(x, y), Size(width, height))
    drawOval(Color(0x48251a14), Offset(x + width * .10f, y + height * .15f), Size(width * .80f, height * .7f))
}

private fun DrawScope.panel(color: Color, x: Float, y: Float, width: Float, height: Float, radius: Float = 0f) =
    drawRoundRect(color, Offset(x, y), Size(width, height), CornerRadius(radius))

private fun DrawScope.panel(brush: Brush, x: Float, y: Float, width: Float, height: Float, radius: Float = 0f) =
    drawRoundRect(brush, Offset(x, y), Size(width, height), CornerRadius(radius))

private fun DrawScope.line(color: Color, x: Float, y: Float, toX: Float, toY: Float, width: Float = 1f) =
    drawLine(color, Offset(x, y), Offset(toX, toY), width, StrokeCap.Round)

private fun DrawScope.polygon(color: Color, vararg points: Float) {
    drawPath(Path().apply {
        moveTo(points[0], points[1])
        for (index in 2 until points.size step 2) lineTo(points[index], points[index + 1])
        close()
    }, color)
}
