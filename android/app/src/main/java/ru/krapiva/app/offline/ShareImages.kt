package ru.krapiva.app.offline

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.graphics.*
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import androidx.core.content.FileProvider
import java.io.File
import java.util.UUID

/** All exported text is shown in preview; this component performs no network upload. */
object ShareImages {
    private const val Width = 1080
    private const val Left = 76f
    private const val Right = 1004f

    private data class Palette(val background: Int, val foreground: Int, val accent: Int, val muted: Int)

    internal fun render(
        context: Context,
        card: ShareCard,
        format: ShareFormat,
        theme: ShareTheme,
        artwork: Bitmap? = null,
    ): Bitmap {
        val palette = when (theme) {
            ShareTheme.GREEN -> Palette(0xff152d24.toInt(), 0xfff8f5e7.toInt(), 0xffcde88c.toInt(), 0xffc4d2bd.toInt())
            ShareTheme.DARK -> Palette(0xff171c20.toInt(), 0xfff8f1e5.toInt(), 0xffffc873.toInt(), 0xffd6c7b5.toInt())
            ShareTheme.LIGHT -> Palette(0xfff4f2e6.toInt(), 0xff182e27.toInt(), 0xff416023.toInt(), 0xff4a5d4e.toInt())
        }
        val result = Bitmap.createBitmap(Width, format.height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(result)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        canvas.drawColor(palette.background)
        val height = format.height.toFloat()
        val progress = (height - 1080f) / 840f
        fun fill(color: Int) = paint.apply { this.color = color; style = Paint.Style.FILL }
        fun text(value: String, x: Float, y: Float, size: Float, maxLines: Int, color: Int, bold: Boolean = false): Float {
            val textPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
                textSize = size
                this.color = color
                typeface = Typeface.create("sans-serif", if (bold) Typeface.BOLD else Typeface.NORMAL)
            }
            val layout = StaticLayout.Builder.obtain(value, 0, value.length, textPaint, (Right - x).toInt())
                .setAlignment(Layout.Alignment.ALIGN_NORMAL).setIncludePad(false).setMaxLines(maxLines)
                .setEllipsize(android.text.TextUtils.TruncateAt.END).build()
            canvas.save()
            canvas.translate(x, y)
            layout.draw(canvas)
            canvas.restore()
            return y + layout.height
        }

        drawPattern(canvas, result, palette.accent)
        canvas.drawRoundRect(46f, 46f, 1034f, height - 46f, 42f, 42f, paint.apply {
            color = palette.accent
            alpha = 93
            style = Paint.Style.STROKE
            strokeWidth = 2f
        })
        canvas.drawRoundRect(Left, 72f, 390f, 162f, 18f, 18f, fill(0xff202824.toInt()))
        BitmapFactory.decodeResource(context.resources, ru.krapiva.app.R.drawable.krapiva_logo)?.let { logo ->
            canvas.drawBitmap(logo, null, RectF(Left + 14, 80f, 376f, 153f), fill(Color.WHITE))
            logo.recycle()
        }

        val textOnly = artwork == null && card.kind != ShareCardKind.ACHIEVEMENT
        var y = 206f + 18f * progress + if (textOnly) 224f * progress else 0f
        y = text(card.kind.label.uppercase(java.util.Locale.forLanguageTag("ru")), Left, y, 27f, 1, palette.accent, true) + 18f
        y = text(card.title, Left, y, 60f + 12f * progress, 2, palette.foreground, true) + 18f
        card.subtitle?.let { y = text(it, Left, y, 34f, 2, palette.muted) + 20f }

        if (card.kind == ShareCardKind.PET && artwork != null) {
            // Keep the complete room in the frame, including the display shelves.
            val roomHeight = minOf(540f + 445f * progress, height - y - 158f)
            val roomWidth = roomHeight * artwork.width / artwork.height
            val left = (Width - roomWidth) / 2
            drawArt(canvas, artwork, RectF(left, y, left + roomWidth, y + roomHeight), paint)
            y += roomHeight + 22f
        } else if (artwork != null) {
            val photoHeight = 224f + 426f * progress
            drawArt(canvas, artwork, RectF(Left, y, Right, y + photoHeight), paint)
            y += photoHeight + 23f
        } else if (card.kind == ShareCardKind.ACHIEVEMENT) {
            val size = 156f + 166f * progress
            drawMedallion(canvas, Width / 2f, y + size / 2, size / 2, palette.accent, paint)
            y += size + 27f
        } else {
            y += 25f + 72f * progress
        }

        canvas.drawRoundRect(Left, y, Left + 70, y + 5, 2.5f, 2.5f, fill(palette.accent))
        y += 21f
        val bottom = height - 75f
        card.lines.forEachIndexed { index, line ->
            if (bottom - y >= 43f) {
                val size = if (card.kind == ShareCardKind.STATS && index == 0) 44f else 31f
                val maxLines = if (line.detail == CardDetail.COMMENT || card.kind == ShareCardKind.ACHIEVEMENT) 3 else 2
                val budget = ((bottom - y - (card.lines.lastIndex - index) * 52f) / (size * 1.18f)).toInt()
                y = text(line.text, Left, y, size, budget.coerceIn(1, maxLines), palette.foreground, size == 44f) + 12f
            }
        }
        return result
    }

    private fun drawArt(canvas: Canvas, bitmap: Bitmap, target: RectF, paint: Paint) {
        val scale = maxOf(target.width() / bitmap.width, target.height() / bitmap.height)
        val width = (target.width() / scale).toInt().coerceIn(1, bitmap.width)
        val height = (target.height() / scale).toInt().coerceIn(1, bitmap.height)
        val left = (bitmap.width - width) / 2
        val top = (bitmap.height - height) / 2
        val clip = Path().apply { addRoundRect(target, 24f, 24f, Path.Direction.CW) }
        canvas.save()
        canvas.clipPath(clip)
        canvas.drawBitmap(bitmap, Rect(left, top, left + width, top + height), target, paint.apply { alpha = 255 })
        canvas.restore()
    }

    private fun drawMedallion(canvas: Canvas, x: Float, y: Float, radius: Float, accent: Int, paint: Paint) {
        paint.style = Paint.Style.FILL
        paint.color = accent
        paint.alpha = 45
        canvas.drawCircle(x, y, radius, paint)
        paint.alpha = 255
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = 4f
        canvas.drawCircle(x, y, radius * .86f, paint)
        paint.strokeWidth = radius * .11f
        paint.strokeCap = Paint.Cap.ROUND
        paint.strokeJoin = Paint.Join.ROUND
        canvas.drawPath(Path().apply {
            moveTo(x - radius * .38f, y)
            lineTo(x - radius * .08f, y + radius * .29f)
            lineTo(x + radius * .4f, y - radius * .31f)
        }, paint)
    }

    private fun drawPattern(canvas: Canvas, bitmap: Bitmap, color: Int) {
        val scope = androidx.compose.ui.graphics.drawscope.CanvasDrawScope()
        scope.draw(
            androidx.compose.ui.unit.Density(1f),
            androidx.compose.ui.unit.LayoutDirection.Ltr,
            androidx.compose.ui.graphics.Canvas(canvas),
            androidx.compose.ui.geometry.Size(bitmap.width.toFloat(), bitmap.height.toFloat()),
        ) {
            ru.krapiva.app.designsystem.drawNettlePattern(
                this, androidx.compose.ui.graphics.Color(color).copy(alpha = .10f), 248f, 1.6f,
            )
        }
    }

    fun cleanup(directory: File, now:Long=System.currentTimeMillis()) {
        directory.listFiles()?.filter{it.isFile&&now-it.lastModified()>86_400_000L}?.forEach{it.delete()}
    }
    private fun ownerPrefix(owner: String) = UUID.nameUUIDFromBytes(owner.toByteArray(Charsets.UTF_8)).toString() + "_"

    fun removeOwnerCopies(context: Context, owner: String) {
        val prefix = ownerPrefix(owner)
        // Older releases wrote unscoped transient PNG copies directly into the share cache.
        File(context.cacheDir, "shares").listFiles()?.filter {
            it.isFile && it.extension == "png" && (it.name.startsWith(prefix) || '_' !in it.name)
        }?.forEach { file ->
            val uri = FileProvider.getUriForFile(context, "${context.packageName}.shares", file)
            context.revokeUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            check(file.delete() || !file.exists()) { "Не удалось очистить временное изображение" }
        }
    }

    fun shareIntent(
        context: Context,
        owner: String,
        bitmap: Bitmap,
        text: String? = null,
        title: String = "Поделиться карточкой KraPiva",
    ): Intent {
        val directory=File(context.cacheDir,"shares").apply{mkdirs()};cleanup(directory)
        val file=File(directory,"${ownerPrefix(owner)}${UUID.randomUUID()}.png")
        try {
            file.outputStream().use{check(bitmap.compress(Bitmap.CompressFormat.PNG,100,it)){"Не удалось создать изображение"}}
            val uri=FileProvider.getUriForFile(context,"${context.packageName}.shares",file)
            val intent=Intent(Intent.ACTION_SEND).apply{
                type="image/png";putExtra(Intent.EXTRA_STREAM,uri)
                text?.let { putExtra(Intent.EXTRA_TEXT, it) }
                clipData=ClipData.newUri(context.contentResolver,"KraPiva",uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            return Intent.createChooser(intent, title)
        } catch(e: Exception){file.delete();throw e}
    }
}
