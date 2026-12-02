package ru.krapiva.app.widgets

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.BitmapFactory
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import androidx.compose.ui.graphics.toArgb
import org.json.JSONObject
import ru.krapiva.app.MainActivity
import ru.krapiva.app.R
import ru.krapiva.app.account.AccountStore
import ru.krapiva.app.catalog.text
import ru.krapiva.app.designsystem.Dark
import ru.krapiva.app.designsystem.Light
import ru.krapiva.app.designsystem.ThemePreference
import ru.krapiva.app.diary.objects
import java.util.concurrent.Executors

enum class WidgetDestination { SCANNER, NEW_CHECKIN, COLLECTIONS, PET, STATISTICS }

class QuickActionsWidget : HomeWidget()
class PersonalStatsWidget : HomeWidget()
class PetHomeWidget : HomeWidget()

abstract class HomeWidget : AppWidgetProvider() {
    final override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        val pending = goAsync()
        WidgetViews.refresh(context) { pending.finish() }
    }

    final override fun onAppWidgetOptionsChanged(
        context: Context, manager: AppWidgetManager, id: Int, options: Bundle,
    ) {
        val pending = goAsync()
        WidgetViews.refresh(context) { pending.finish() }
    }
}

internal const val WIDGET_ACTION = "ru.krapiva.app.OPEN_WIDGET_DESTINATION"
internal const val WIDGET_DESTINATION = "widgetDestination"
internal const val WIDGET_PREFS = "home-widgets-v1"
internal const val WIDGET_MOOD = "home-widget-mood-v1"
internal const val COLLECTION_DOCUMENT = "collections-v1"

internal data class WidgetData(
    val statisticsAllowed: Boolean = false,
    val petAllowed: Boolean = false,
    val style: String? = null,
    val badge: String? = null,
    val recent: String? = null,
    val collection: String? = null,
    val petName: String? = null,
    val petDefinition: String? = null,
    val outfit: String? = null,
    val mood: String? = null,
    val balance: Int? = null,
)

internal object WidgetViews {
    private val worker = Executors.newSingleThreadExecutor()
    private val publishLock = Any()
    private var generation = 0

    fun refresh(context: Context, done: () -> Unit = {}) {
        val app = context.applicationContext
        val ids = widgetIds(app)
        if (ids.all { it.isEmpty() }) {
            done()
            return
        }
        val revision = synchronized(publishLock) { ++generation }
        worker.execute {
            try {
                if (synchronized(publishLock) { revision != generation }) return@execute
                val data = if (ids[1].isNotEmpty() || ids[2].isNotEmpty()) {
                    runCatching { AccountStore(app).use(::readData) }.getOrDefault(WidgetData())
                } else WidgetData()
                synchronized(publishLock) {
                    if (revision == generation) runCatching { publish(app, ids, data) }
                }
            } finally { done() }
        }
    }

    fun clear(context: Context) {
        val app = context.applicationContext
        synchronized(publishLock) {
            generation++
            runCatching { publish(app, widgetIds(app), WidgetData()) }
        }
    }

    fun hasPersonalWidgets(context: Context) = widgetIds(context).drop(1).any { it.isNotEmpty() }

    private fun widgetIds(context: Context): List<IntArray> {
        val manager = AppWidgetManager.getInstance(context)
        return listOf(QuickActionsWidget::class.java, PersonalStatsWidget::class.java, PetHomeWidget::class.java)
            .map { manager.getAppWidgetIds(ComponentName(context, it)) }
    }

    private fun readData(store: AccountStore): WidgetData {
        val owner = store.session()?.text("userId") ?: return WidgetData()
        val preferences = store.localDocument(owner, WIDGET_PREFS) ?: return WidgetData()
        val flags = store.cachedCatalog(owner, "v1/client-settings")
        if (flags?.optBoolean("homeWidgets") != true) return WidgetData()
        val statistics = preferences.optBoolean("statistics")
        val showPet = preferences.optBoolean("pet") && flags.optBoolean("pets")
        val home = if (statistics) store.cachedCatalog(owner, "v1/me/home") else null
        val badge = if (statistics) store.cachedCatalog(owner, "v1/me/badges")?.optJSONArray("items")
            ?.objects()?.filter { it.text("pinSlot") != null }?.minByOrNull { it.getInt("pinSlot") }?.text("title") else null
        val recent = if (statistics && preferences.optBoolean("recent")) {
            home?.optJSONObject("recent")?.optJSONArray("items")?.objects()
                ?.firstOrNull { it.optString("visibility") == "public" }?.text("positionName")
        } else null
        val collection = if (statistics) store.localDocument(owner, COLLECTION_DOCUMENT)?.optJSONArray("items")
            ?.objects()?.filter { !it.optBoolean("deleted") }?.maxByOrNull { it.optString("updatedAt") }?.text("name") else null
        val state = if (showPet) store.cachedCatalog(owner, "v1/pets/state") else null
        val pet = state?.optJSONObject("pet")
        val inventory = state?.optJSONArray("inventory")?.objects().orEmpty().associate {
            it.getString("id") to it.getString("definitionId")
        }
        val catalog = if (showPet) store.cachedCatalog(owner, "v1/pets/catalog")?.optJSONArray("items")
            ?.objects().orEmpty().associate { it.getString("id") to it.getString("name") } else emptyMap()
        val equipment = state?.optJSONObject("equipped")
        val outfit = equipment?.keys()?.asSequence()?.sorted()?.mapNotNull { slot ->
            inventory[equipment.getString(slot)]?.let(catalog::get)
        }?.distinct()?.joinToString(", ")?.takeIf(String::isNotBlank)
        val mood = if (pet != null) store.localDocument(owner, WIDGET_MOOD)
            ?.takeIf { it.text("petId") == pet.text("id") }?.text("mood") else null
        return WidgetData(statisticsAllowed = statistics, petAllowed = showPet,
            style = home?.optJSONObject("statistics")?.optJSONArray("styles")?.objects()
                ?.firstOrNull { it.text("id") != null && it.text("name") != null }?.text("name"),
            badge = badge, recent = recent, collection = collection,
            petName = pet?.text("name"), petDefinition = pet?.text("definitionId"), outfit = outfit, mood = mood,
            balance = if (pet != null && preferences.optBoolean("coins") && state?.isNull("balance") == false)
                state.getInt("balance") else null)
    }

    private fun publish(context: Context, ids: List<IntArray>, data: WidgetData) {
        val manager = AppWidgetManager.getInstance(context)
        val darkSystem = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK ==
            Configuration.UI_MODE_NIGHT_YES
        val palette = if (ThemePreference(context).mode.isDark(darkSystem)) Dark else Light
        fun surface(layout: Int): RemoteViews = RemoteViews(context.packageName, layout).apply {
            setInt(R.id.widget_root, "setBackgroundColor", palette.surface.toArgb())
        }
        if (ids[0].isNotEmpty()) {
            val actions = surface(R.layout.widget_quick_actions)
            for ((view, destination) in listOf(
                R.id.widget_scanner to WidgetDestination.SCANNER,
                R.id.widget_checkin to WidgetDestination.NEW_CHECKIN,
                R.id.widget_collections to WidgetDestination.COLLECTIONS,
                R.id.widget_room to WidgetDestination.PET,
            )) {
                actions.setTextColor(view, palette.onSurface.toArgb())
                actions.setOnClickPendingIntent(view, click(context, destination))
            }
            manager.updateAppWidget(ids[0], actions)
        }
        fun info(id: Int, title: String, lines: List<String>, target: WidgetDestination, sprite: String? = null) {
            val large = manager.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT) >= 144
            val views = surface(R.layout.widget_personal)
            views.setTextViewText(R.id.widget_title, title)
            views.setTextColor(R.id.widget_title, palette.onSurface.toArgb())
            views.setTextViewText(R.id.widget_primary, lines.firstOrNull().orEmpty())
            views.setTextColor(R.id.widget_primary, palette.onSurfaceVariant.toArgb())
            val extra = if (large) lines.drop(1).joinToString("\n") else ""
            views.setTextViewText(R.id.widget_secondary, extra)
            views.setTextColor(R.id.widget_secondary, palette.onSurfaceVariant.toArgb())
            views.setViewVisibility(R.id.widget_secondary, if (extra.isBlank()) View.GONE else View.VISIBLE)
            val art = sprite?.takeIf { it in starterAssets }?.let {
                runCatching { context.assets.open("pets/rigs/$it/neutral.webp").use { stream ->
                    BitmapFactory.decodeStream(stream, null, BitmapFactory.Options().apply { inSampleSize = 2 })
                } }.getOrNull()
            }
            views.setViewVisibility(R.id.widget_pet_art, if (art == null) View.GONE else View.VISIBLE)
            if (art != null) views.setImageViewBitmap(R.id.widget_pet_art, art)
            views.setOnClickPendingIntent(R.id.widget_root, click(context, target))
            manager.updateAppWidget(id, views)
        }
        for (id in ids[1]) info(id, "Моя статистика", if (data.statisticsAllowed) listOfNotNull(
            data.style?.let { "Частый стиль · $it" },
            data.badge?.let { "Медаль · $it" },
            data.recent?.let { "Запись · $it" },
            data.collection?.let { "Подборка · $it" },
        ).ifEmpty { listOf("Открой дневник, чтобы обновить данные") }
        else listOf("Разреши показ в настройках KraPiva"), WidgetDestination.STATISTICS)
        for (id in ids[2]) info(id, data.petName ?: "KraPet", if (data.petAllowed && data.petName != null) {
            listOfNotNull(
                listOfNotNull(data.mood, data.balance?.let { "$it KC" }).joinToString(" · ").takeIf(String::isNotBlank),
                data.outfit?.let { "Одежда · $it" },
            )
                .ifEmpty { listOf("Открыть комнату") }
        } else listOf(if (data.petAllowed) "Открой свою комнату" else "Разреши показ в настройках KraPiva"),
            WidgetDestination.PET, data.petDefinition)
    }

    private fun click(context: Context, destination: WidgetDestination): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).setAction(WIDGET_ACTION)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(WIDGET_DESTINATION, destination.name)
        return PendingIntent.getActivity(context, destination.ordinal, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private val starterAssets = setOf("starter_bottle", "starter_cap", "starter_hop", "starter_nettle", "starter_tap")
}
