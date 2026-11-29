package ru.krapiva.app.offline

import android.graphics.BitmapFactory
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.catalog.text
import ru.krapiva.app.diary.DiaryDates
import ru.krapiva.app.diary.DiaryNumbers

@Composable
fun ShareCheckin(api: AccountApi, data: JSONObject) {
    val owner = api.ownerId() ?: return
    val id = data.text("id") ?: return
    if (data.text("userId") != owner) return
    var opened by remember(owner, id) { mutableStateOf(false) }
    TextButton({ opened = true }) { Text("Поделиться чекином") }
    if (!opened) return

    val media = data.optJSONArray("mediaIds")?.let { ids ->
        (0 until ids.length()).mapNotNull { ids.optString(it).takeIf(String::isNotBlank) }
    }.orEmpty()
    val card = ShareCard(
        ShareCardKind.CHECKIN, data.getString("positionName"),
        listOfNotNull(data.text("breweryName"), data.text("styleName")).joinToString(" · ").ifBlank { null },
        listOfNotNull(
            data.text("ratingQuarters")?.toIntOrNull()?.let { CardLine("Моя оценка · ${DiaryNumbers.rating(it)} / 5") },
            data.text("occurredAt")?.let { CardLine(DiaryDates.display(it), CardDetail.DATE) },
            (data.text("venueName") ?: data.text("venueText"))?.let { CardLine(it, CardDetail.VENUE) },
            data.text("body")?.let { CardLine(it.take(220), CardDetail.COMMENT) },
        ),
    )
    SharePreview(
        api, owner, card,
        warning = if (data.optString("visibility") != "public") {
            "Чекин ограниченного доступа. Выберите сведения для отправки за пределы KraPiva."
        } else null,
        photoAvailable = media.isNotEmpty(),
        loadArtwork = { _, include ->
            if (!include) null else withContext(Dispatchers.IO) {
                for (asset in media) {
                    if (api.ownerId() != owner) break
                    val bytes = try {
                        api.photo(asset, false)
                    } catch (cancel: kotlinx.coroutines.CancellationException) {
                        throw cancel
                    } catch (_: Exception) {
                        null
                    } ?: continue
                    val image = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                    if (image != null) return@withContext image
                }
                null
            }
        },
        onClose = { opened = false },
    )
}
