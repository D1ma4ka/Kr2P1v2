package ru.krapiva.app.pets

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import kotlin.math.min
import kotlin.math.roundToInt

internal enum class BarStyle(val title: String, val wall: Color, val wood: Color, val light: Color) {
    LOFT("Лофт", Color(0xff733e30), Color(0xff72422c), Color(0xffffb95b)),
    PUB("Английский паб", Color(0xff224337), Color(0xff592c21), Color(0xffffd477)),
    RETRO("Ретро 80-х", Color(0xff30204e), Color(0xff392340), Color(0xffff72b8)),
}

private val foregroundSlots = listOf("floor_left", "floor_right", "table_top")
private val brass = Color(0xffd69c51)
private val ink = Color(0xff241a1a)

private fun DrawScope.board(x: Float, y: Float, w: Float, h: Float, wood: Color) {
    drawRect(ink, Offset(x, y + 3), Size(w, h))
    drawRect(Brush.verticalGradient(listOf(wood, ink.copy(alpha = .8f)), y, y + h), Offset(x,y), Size(w,h))
    drawRect(brass.copy(alpha = .65f), Offset(x,y), Size(w,1.3f))
}

private fun DrawScope.backBar(style: BarStyle) {
    drawRect(Brush.verticalGradient(listOf(ink, style.wall, ink), 0f, 260f), size = Size(RoomWidth, RoomHeight))
    when (style) {
        BarStyle.LOFT -> for (row in 0..15) for (col in -1..11) {
            drawRoundRect(Color(0x29331a12), Offset(col*34f + row%2*17, row*13f),
                Size(32f,11.5f), androidx.compose.ui.geometry.CornerRadius(1f))
        }
        BarStyle.PUB -> for (panel in 0..8) {
            drawRect(Color(0x66243229), Offset(panel*40f, 0f), Size(38f, 216f))
            drawRect(Color(0x405e967d), Offset(panel*40f, 0f), Size(1.5f, 216f))
        }
        BarStyle.RETRO -> {
            for (row in 0..10) drawLine(Color(0x585447ae), Offset(0f,row*22f), Offset(360f,row*22f),1f)
            for (col in 0..16) drawLine(Color(0x583edbfa), Offset(col*22f,0f), Offset(col*22f,226f),1f)
            drawCircle(Color(0xfffa699d), 41f, Offset(181f,64f))
            for (i in 0..5) drawRect(style.wall,Offset(135f,67f+i*7),Size(90f,2f+i*.65f))
        }
    }
    // Backlit bottle bays flank the four display positions.
    for (x in listOf(0f, 276f)) {
        drawRect(Color(0x80231512),Offset(x,100f),Size(84f,108f))
        for (row in 0..1) {
            val y = 145f + 52f * row
            drawRect(Brush.verticalGradient(listOf(style.light.copy(alpha=.45f),Color.Transparent), y-42,y),
                Offset(x,y-42), Size(84f,42f))
            repeat(6) { i ->
                val left = x + 5f + 13*i
                val height = 17f + (i*7+row*4)%9
                val bottle = listOf(Color(0xff345349), Color(0xff844421), Color(0xff304031))[(i+row)%3]
                drawRoundRect(bottle,Offset(left,y-height),Size(9f,height),androidx.compose.ui.geometry.CornerRadius(3f))
                drawRect(bottle,Offset(left+2.5f,y-height-8),Size(4f,11f))
                drawRect(brass,Offset(left+2,y-height-9),Size(5f,2f))
                drawRect(Color(0xffedcc8f),Offset(left,y-14),Size(9f,8f))
                drawRect(Color(0x60ffffff),Offset(left+1,y-height+2),Size(1f,height-5))
            }
            board(x,y,84f,7f,style.wood)
        }
    }
    drawRect(Color(0x90241812),Offset(88f,87f),Size(184f,64f))
    for (i in 0..3) {
        val x = 112f+i*45
        drawCircle(Brush.radialGradient(listOf(style.light.copy(alpha=.4f),Color.Transparent),Offset(x,119f),34f),
            34f,Offset(x,119f))
        drawOval(brass,Offset(x-16,139f),Size(32f,4f))
    }
    board(85f,143f,190f,10f,style.wood)
    // Brass draught tower and handles.
    drawRect(brass,Offset(176f,175f),Size(8f,43f))
    board(126f,177f,108f,9f,brass)
    repeat(5) { i ->
        val x=136f+i*22
        drawRect(brass,Offset(x-2,168f),Size(4f,25f))
        drawRoundRect(if(i%2==0) ink else style.light,Offset(x-4,158f),Size(8f,16f),androidx.compose.ui.geometry.CornerRadius(3f))
        drawCircle(brass,4f,Offset(x,183f))
    }
    for (x in listOf(38f,322f)) {
        drawLine(ink,Offset(x,0f),Offset(x,30f),3f)
        drawCircle(Brush.radialGradient(listOf(style.light.copy(alpha=.85f),Color.Transparent),Offset(x,56f),72f),72f,Offset(x,56f))
        drawCircle(Color(0xffffebba),9f,Offset(x,47f))
        drawArc(ink,180f,180f,true,Offset(x-25f,22f),Size(50f,50f))
        drawRect(style.light,Offset(x-25,46f),Size(50f,3f))
    }
}

internal fun DrawScope.drawKraBar(style: BarStyle, dark: Boolean, decor: Map<String, ImageBitmap>) =
    scale(size.width / RoomWidth, size.height / RoomHeight, Offset.Zero) {
        backBar(style)
        decor["wallpaper"]?.let { tile(it, 0f, 87f, .52f) }
        drawRect(Brush.verticalGradient(listOf(ink,style.wood),302f,420f),Offset(0f,302f),Size(RoomWidth,118f))
        for (i in -5..5) {
            drawLine(Color(0x55241b16),Offset(180f+i*37,300f),Offset(180f+i*71,420f),2f)
        }
        decor["flooring"]?.let { tile(it, 302f, 118f, .78f) }
        for (i in 0..11) board(i*30f,230f,29f,80f,style.wood)
        board(0f,292f,360f,9f,brass)
        board(0f,214f,360f,21f,style.wood)
        drawRect(Brush.verticalGradient(listOf(style.light, style.wood),208f,221f), Offset(0f,208f),Size(360f,13f))
        drawRect(style.light,Offset(0f,232f),Size(360f,2f))
        drawOval(ink,Offset(60f,334f),Size(240f,62f))
        drawOval(style.wall,Offset(63f,336f),Size(234f,56f))
        if (dark) drawRect(Color(0x1920232B),size=Size(RoomWidth,RoomHeight))
        roomDecorAreas.forEach { (slot, area) ->
            if (slot !in foregroundSlots) decor[slot]?.let { artwork(it, area) }
        }
        drawOval(Color(0x6621140f), Offset(RoomPetX-57f, RoomPetFloor-9f), Size(114f,20f))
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
