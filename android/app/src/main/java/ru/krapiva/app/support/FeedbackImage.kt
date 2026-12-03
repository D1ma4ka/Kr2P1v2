package ru.krapiva.app.support

import android.content.ContentResolver
import android.net.Uri
import java.io.ByteArrayOutputStream
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

internal suspend fun readFeedbackImage(resolver: ContentResolver, image: Uri): Pair<ByteArray, String> =
    withContext(Dispatchers.IO) {
        val type = resolver.getType(image) ?: "image/jpeg"
        require(type in setOf("image/jpeg", "image/png", "image/webp")) { "Выберите JPEG, PNG или WebP." }
        val bytes = resolver.openInputStream(image)?.use { source ->
            val maximum = 8 * 1024 * 1024
            val buffer = ByteArrayOutputStream()
            val chunk = ByteArray(8192)
            var count = source.read(chunk)
            while (count >= 0 && buffer.size() + count <= maximum) {
                buffer.write(chunk, 0, count)
                count = source.read(chunk)
            }
            require(count < 0 && buffer.size() > 0) { "Размер изображения должен быть до 8 МБ." }
            buffer.toByteArray()
        } ?: error("Изображение недоступно.")
        bytes to type
    }
