package ru.krapiva.app.pets

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi

internal enum class PetCategory(val kind: String, val title: String, val inventoryTitle: String = title) {
    FOOD("food", "Лакомства", "Мои лакомства"),
    WEAR("wear", "Одежда", "Мои вещи"),
    ACCESSORY("wear", "Аксессуары"),
    FURNITURE("decor", "Мебель"),
    DECOR("decor", "Интерьер", "Мой декор"),
    THEME("decor", "Тематическое"),
    PARTNER("", "Партнёрское"),

    ;

    fun includes(item: JSONObject): Boolean {
        val category = item.optString("category")
        val partner = !item.isNull("partnerId")
        val wearable = item.strings("slots").any { it in setOf("torso_base", "torso_outer", "legs", "footwear") }
        val furniture = category in setOf("chair", "shelf", "table", "cabinet")
        val themed = category in setOf("city", "trophy", "figure", "music") || item.optBoolean("collectible")
        if (this == PARTNER) return partner
        if (partner || item.optString("kind") != kind) return false
        return when (this) {
            WEAR -> wearable
            ACCESSORY -> !wearable
            FURNITURE -> furniture
            DECOR -> !furniture && !themed
            THEME -> themed && !furniture
            else -> true
        }
    }
}

internal enum class WardrobeGroup(val title: String) {
    ALL("Всё"), TEES("Футболки"), SHIRTS("Рубашки"), HEAD("Головные уборы"), GLASSES("Очки"),
    WATCHES("Часы"), ACCESSORIES("Аксессуары"),

    ;

    fun includes(item: JSONObject): Boolean {
        val category = item.optString("category")
        val slots = item.strings("slots")
        return when (this) {
            ALL -> true
            TEES -> category in setOf("tee", "raglan", "pocket", "stripes")
            SHIRTS -> category in setOf("shirt", "check")
            HEAD -> "head" in slots
            GLASSES -> "face" in slots
            WATCHES -> "wrist" in slots
            ACCESSORIES -> slots.any { it in setOf("neck", "accessory", "effect") }
        }
    }
}

@Composable
internal fun WardrobeGroups(selected: WardrobeGroup, onSelect: (WardrobeGroup) -> Unit) {
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        WardrobeGroup.entries.forEach { group ->
            FilterChip(selected == group, { onSelect(group) }, label = { Text(group.title) })
        }
    }
}

internal fun JSONObject.strings(name: String): List<String> {
    val array = optJSONArray(name) ?: return emptyList()
    return (0 until array.length()).map(array::getString)
}

internal fun JSONObject.fitPieces(pet: String): List<JSONObject>? = optJSONObject("fits")?.let {
    it.optJSONArray(pet)?.objects().orEmpty()
}

internal fun JSONObject.canWear(rig: PetRig?): Boolean {
    if (rig == null || !optBoolean("enabled", true) || isNull("assetHash")) return false
    val pets = strings("compatiblePets")
    if (pets.isNotEmpty() && rig.id !in pets) return false
    val pieces = fitPieces(rig.id)
    return if (pieces == null) strings("slots").any(rig::hasAnchor)
    else pieces.isNotEmpty() && pieces.all { rig.hasAnchor(it.optString("anchor")) }
}

internal data class PetFitSpec(val anchor: String, val hash: String, val render: JSONObject)

internal fun JSONObject.wearSpecs(rig: PetRig, slot: String): List<PetFitSpec> {
    if (!canWear(rig)) return emptyList()
    val pieces = fitPieces(rig.id)
    if (pieces == null && !rig.hasAnchor(slot)) return emptyList()
    val base = optJSONObject("render") ?: JSONObject()
    val hash = getString("assetHash")
    return pieces?.map { piece ->
        val render = JSONObject(base.toString())
        piece.optJSONObject("render")?.let { override ->
            override.keys().forEach { render.put(it, override.get(it)) }
        }
        PetFitSpec(piece.getString("anchor"), piece.optString("assetHash").ifBlank { hash }, render)
    } ?: listOf(PetFitSpec(slot, hash, base))
}

@Composable
internal fun rememberPetFits(
    api: AccountApi,
    rig: PetRig?,
    clothing: Map<String, JSONObject>,
    offline: Boolean,
): List<PetFit> {
    if (rig == null) return emptyList()
    return clothing.flatMap { (slot, item) ->
        key(rig.id, slot, item.getString("id")) {
            val specs = remember(rig, slot, item) { item.wearSpecs(rig, slot) }
            val fits = specs.mapNotNull { spec ->
                key(spec.anchor) {
                    rememberPetArt(api, spec.hash, offline)?.let { PetFit(spec.anchor, it, spec.render, slot) }
                }
            }
            if (fits.size == specs.size) fits else emptyList()
        }
    }
}

internal data class PetCatalogCard(
    val item: JSONObject,
    val instance: JSONObject? = null,
    val status: String? = null,
    val count: Int = 0,
) {
    val id: String get() = instance?.getString("id") ?: item.getString("id")
}

@Composable
internal fun PetShopCategories(selected: PetCategory, onSelect: (PetCategory) -> Unit) {
    Row(
        Modifier.horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        PetCategory.entries.forEach { category ->
            FilterChip(
                selected == category, { onSelect(category) },
                label = { Text(category.title) },
                modifier = Modifier.testTag("pet-category-${category.name}"),
            )
        }
    }
}

@Composable
internal fun PetCatalogTabs(category: PetCategory, shopping: Boolean, onSelect: (Boolean) -> Unit) {
    TabRow(selectedTabIndex = if (shopping) 1 else 0) {
        Tab(!shopping, { onSelect(false) }, text = { Text(category.inventoryTitle) })
        Tab(shopping, { onSelect(true) }, text = { Text("Магазин") }, modifier = Modifier.testTag("pet-shop-tab"))
    }
}

@Composable
internal fun PetShowcase(
    api: AccountApi,
    rig: PetRig?,
    gesture: PetGesture,
    clothing: Map<String, JSONObject>,
    featured: JSONObject?,
    offline: Boolean,
) {
    val shape = RoundedCornerShape(22.dp)
    val colors = MaterialTheme.colorScheme
    val fits = rememberPetFits(api, rig, clothing, offline)
    Box(
        Modifier.fillMaxWidth(),
        contentAlignment = Alignment.Center,
    ) {
        Box(
            Modifier.widthIn(max = 520.dp).fillMaxWidth().height(166.dp).clip(shape)
                .background(Brush.verticalGradient(listOf(colors.secondaryContainer, colors.surfaceContainerHigh)))
                .testTag("pet-showcase"),
            contentAlignment = Alignment.Center,
        ) {
            if (rig != null) AnimatedPet(rig, gesture, Modifier.fillMaxSize(), fits)
            if (featured != null) {
                val bitmap = rememberItemArt(api, featured, offline)
                bitmap?.let {
                    Image(it.asImageBitmap(), null, Modifier.align(Alignment.BottomEnd).padding(14.dp).size(62.dp))
                }
            }
        }
    }
}

@Composable
internal fun PetCatalogGrid(
    api: AccountApi,
    cards: List<PetCatalogCard>,
    selected: String?,
    offline: Boolean,
    shopping: Boolean,
    onSelect: (String) -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val shape = RoundedCornerShape(18.dp)
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val columns = if (maxWidth >= 540.dp) 3 else 2
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (row in cards.chunked(columns)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (card in row) key(card.id) {
                        val item = card.item
                        val active = selected == card.id
                        val art = rememberItemArt(api, item, offline)
                        Column(
                            Modifier.weight(1f).clip(shape)
                                .background(if (active) colors.secondaryContainer else colors.surfaceContainer)
                                .border(1.dp, if (active) colors.primary else colors.outlineVariant, shape)
                                .testTag("pet-item-${item.getString("id")}")
                                .semantics { this.selected = active }
                                .clickable(role = Role.Button) { onSelect(card.id) }
                                .padding(10.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Box(Modifier.fillMaxWidth().height(66.dp), contentAlignment = Alignment.Center) {
                                art?.let { Image(it.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Fit) }
                            }
                            Text(item.getString("name"), style = MaterialTheme.typography.titleSmall)
                            if (shopping && !item.isNull("price")) {
                                Text("${item.getInt("price")} KC", style = MaterialTheme.typography.labelLarge)
                            }
                            card.status?.let { Text(it, style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant) }
                        }
                    }
                    repeat(columns - row.size) { Spacer(Modifier.weight(1f)) }
                }
            }
        }
    }
}
