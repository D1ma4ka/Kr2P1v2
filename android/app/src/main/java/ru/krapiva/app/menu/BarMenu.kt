package ru.krapiva.app.menu

import org.json.JSONObject
import ru.krapiva.app.catalog.text
import ru.krapiva.app.diary.objects
import java.math.BigDecimal
import java.time.Duration
import java.time.Instant
import java.time.OffsetDateTime

// Instant.parse on older Android only accepts UTC with Z. PostgreSQL also emits offsets.
internal fun menuTimestamp(value: String): Instant = OffsetDateTime.parse(value).toInstant()

internal data class MenuServing(
    val offerId: String, val volumeMl: Int?, val servingFormat: String?,
    val price: BigDecimal?, val currency: String?, val available: Boolean,
) {
    fun label(): String = listOfNotNull(
        volumeMl?.let { if (it % 1000 == 0) "${it / 1000} л" else "$it мл" },
        servingFormat?.let { formatTitle(formatKey(it)).lowercase() },
        price?.let { "${it.toPlainString()} $currency" },
        if (!available) "Нет в наличии" else null,
    ).joinToString(" · ")
}

internal data class MenuPosition(
    val positionId: String,
    val sectionId: String,
    val name: String,
    val breweryId: String,
    val brewery: String,
    val styleId: String?,
    val style: String?,
    val abv: Double?,
    val ibu: Double?,
    val averageRating: Double?,
    val country: String?,
    val packaging: String?,
    val servingFormat: String?,
    val price: BigDecimal?,
    val currency: String?,
    val volumeMl: Int?,
    val available: Boolean,
    val tried: Boolean,
    val ratedCheckins: Int? = null,
    val personalCheckins: Int? = null,
    val personalAverageRating: Double? = null,
    val description: String? = null,
    val publicAverageRating: Double? = null,
    val offers: List<MenuServing> = emptyList(),
    val imageAssetId: String? = null,
) {
    val servings get() = offers.ifEmpty { listOf(MenuServing(positionId, volumeMl, servingFormat, price, currency, available)) }
}

internal data class BarMenu(
    val updatedAt: Instant,
    val source: String,
    val sections: Map<String, String>,
    val items: List<MenuPosition>,
) {
    fun isOld(now: Instant): Boolean = Duration.between(updatedAt, now) >= Duration.ofHours(24)

    companion object {
        fun read(response: JSONObject): BarMenu? = response.optJSONObject("menu")?.let { menu ->
            BarMenu(
                menuTimestamp(menu.getString("updatedAt")),
                menu.getString("source"),
                menu.getJSONArray("sections").objects().associate { it.getString("id") to it.getString("name") },
                menu.getJSONArray("items").objects().map { row ->
                    MenuPosition(
                        row.getString("positionId"), row.getString("sectionId"), row.getString("name"),
                        row.getString("breweryId"), row.getString("breweryName"), row.text("styleId"), row.text("styleName"),
                        row.text("abv")?.toDoubleOrNull(), row.text("ibu")?.toDoubleOrNull(), row.text("averageRating")?.toDoubleOrNull(),
                        row.text("country"), row.text("packaging"), row.text("servingFormat"),
                        row.text("price")?.toBigDecimalOrNull(), row.text("currency"),
                        row.text("volumeMl")?.toIntOrNull() ?: row.text("catalogVolumeMl")?.toIntOrNull(),
                        row.getBoolean("available"), row.getBoolean("tried"),
                        row.text("ratedCheckins")?.toIntOrNull(), row.text("personalCheckins")?.toIntOrNull(),
                        row.text("personalAverageRating")?.toDoubleOrNull(), row.text("description")?.takeIf { it.isNotBlank() },
                        row.text("publicAverageRating")?.toDoubleOrNull(),
                        row.optJSONArray("offers")?.objects().orEmpty().mapIndexed { index, offer ->
                            MenuServing(offer.getString("offerId"),
                                offer.text("volumeMl")?.toIntOrNull() ?: row.text("catalogVolumeMl")?.toIntOrNull()?.takeIf { index == 0 },
                                offer.text("servingFormat"), offer.text("price")?.toBigDecimalOrNull(),
                                offer.text("currency"), offer.getBoolean("available"))
                        }, row.text("imageAssetId"),
                    )
                },
            )
        }
    }
}

internal fun MenuPosition.checkinSeed(): JSONObject = JSONObject()
    .put("canonicalId", positionId)
    .put("id", positionId)
    .put("name", name)
    .put("breweryName", brewery)
    .put("styleName", style)
