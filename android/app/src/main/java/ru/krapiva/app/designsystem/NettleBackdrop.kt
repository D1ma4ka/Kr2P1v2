package ru.krapiva.app.designsystem

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.unit.dp

/** Static vector decoration behind content. No input/semantics layer or animation work. */
@Composable
fun KraPivaBackdrop(modifier: Modifier = Modifier, authPattern: Boolean = false, content: @Composable () -> Unit) {
    val ink = nettleInk(LocalDarkPalette.current, authPattern)
    Surface(modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
        Box {
            Canvas(Modifier.matchParentSize().graphicsLayer()) {
                drawNettlePattern(this, ink, 172.dp.toPx(), density * .85f)
            }
            content()
        }
    }
}

internal fun nettleInk(dark: Boolean, authPattern: Boolean): Color =
    if (dark) Color(0xFFB0C9A5).copy(alpha = if (authPattern) .12f else .08f)
    else Color(0xFF456A16).copy(alpha = if (authPattern) .10f else .07f)

private val veinHeights = floatArrayOf(-14f, 1f, 15f)
private val leafStroke = Stroke(1f)
private val nettleLeaf by lazy {
    Path().apply {
        moveTo(0f, -40f)
        lineTo(9f, -28f); lineTo(6f, -28f); lineTo(18f, -16f); lineTo(13f, -17f)
        lineTo(24f, -3f); lineTo(18f, -6f); lineTo(23f, 9f); lineTo(17f, 6f)
        lineTo(17f, 20f); lineTo(11f, 17f); quadraticTo(8f, 28f, 0f, 31f)
        quadraticTo(-8f, 28f, -11f, 17f); lineTo(-17f, 20f); lineTo(-17f, 6f)
        lineTo(-23f, 9f); lineTo(-18f, -6f); lineTo(-24f, -3f); lineTo(-13f, -17f)
        lineTo(-18f, -16f); lineTo(-6f, -28f); lineTo(-9f, -28f); close()
    }
}

internal fun drawNettlePattern(scope: DrawScope, ink: Color, tile: Float, scale: Float) = with(scope) {
    clipRect {
        for (row in -1..(size.height / tile).toInt() + 1) {
            for (column in -1..(size.width / tile).toInt() + 1) {
                withTransform({
                    translate(column * tile + if (row % 2 == 0) tile * .2f else tile * .7f, row * tile + tile * .5f)
                    rotate(if ((row + column) % 2 == 0) -32f else 28f, Offset.Zero)
                    scale(scale, scale, Offset.Zero)
                }) {
                    drawPath(nettleLeaf, ink, style = leafStroke)
                    drawLine(ink, Offset(0f, 40f), Offset(0f, -33f), .8f)
                    for (y in veinHeights) {
                        drawLine(ink, Offset(0f, y + 9f), Offset(12f, y - 5f), .7f)
                        drawLine(ink, Offset(0f, y + 9f), Offset(-12f, y - 5f), .7f)
                    }
                }
            }
        }
    }
}
