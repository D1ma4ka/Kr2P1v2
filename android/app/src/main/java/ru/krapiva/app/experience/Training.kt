package ru.krapiva.app.experience

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.diary.objects
import ru.krapiva.app.diary.strings
import ru.krapiva.app.places.Coordinates
import ru.krapiva.app.places.DiscoveryCity

internal data class TrainingStyle(val id: String, val name: String)
internal data class TrainingPreferences(
    val styles: List<TrainingStyle> = emptyList(),
    val city: JSONObject? = null,
) {
    fun discoveryCity(): DiscoveryCity? = city?.let {
        DiscoveryCity(it.getString("city"), Coordinates(it.getDouble("latitude"), it.getDouble("longitude")))
    }
}

internal enum class TrainingPage { INTRO, PREFERENCES }

internal class Training(private val api: AccountApi, private val owner: String) {
    private val path = "v1/me/experience"
    private val localKey = "training-v1"
    private var dismissedVersion = -1
    private var version = 0
    private var hidden by mutableStateOf(false)
    private var visited by mutableStateOf(emptySet<String>())
    var enabled by mutableStateOf(false)
        private set
    var offerIntro by mutableStateOf(false)
        private set
    var preferences by mutableStateOf(TrainingPreferences())
        private set
    var page by mutableStateOf<TrainingPage?>(null)
        private set

    suspend fun load() {
        val response = api.json(path)
        val local = api.localDocument(localKey, owner)
        dismissedVersion = local.optInt("skippedIntro", -1)
        apply(response)
        if (local.optInt("version") == version) {
            hidden = local.optBoolean("hidden")
            visited = local.optJSONArray("visited")?.strings().orEmpty().toSet()
        }
    }

    private fun apply(response: JSONObject) {
        enabled = response.getBoolean("trainingEnabled")
        version = response.getInt("trainingVersion")
        offerIntro = response.getBoolean("offerIntro") && dismissedVersion < version
        preferences = TrainingPreferences(
            response.getJSONArray("styles").objects().map {
                TrainingStyle(it.getString("id"), it.getString("name"))
            },
            response.optJSONObject("city"),
        )
    }

    fun open(value: TrainingPage) { page = value }
    fun close() { page = null }

    suspend fun save(selection: TrainingPreferences, finishIntro: Boolean) {
        val city = selection.city?.let { JSONObject().put("id", it.getInt("id")).put("name", it.getString("city")) }
        val request = JSONObject().put("styleIds", JSONArray(selection.styles.map { it.id }))
            .put("city", city ?: JSONObject.NULL)
            .put("finishIntro", finishIntro)
        // Persist the choice before a network round trip, even if the screen is closed.
        // This only dismisses the introduction. Preference writes still report failures.
        if (finishIntro && dismissedVersion < version) {
            api.editLocalDocument(localKey, owner) { it.put("skippedIntro", version) }
            dismissedVersion = version
            offerIntro = false
        }
        apply(api.json(path, "PUT", request))
        close()
    }

    suspend fun skipIntro() {
        try {
            save(preferences, finishIntro = true)
        } catch (error: Exception) {
            if (error is CancellationException) throw error
            if (dismissedVersion < version) throw error
            close()
        }
    }

    fun showsHint(id: String) = enabled && !hidden && id !in visited

    suspend fun dismiss(id: String) {
        visited += id
        persist()
    }

    suspend fun hideHints() {
        hidden = true
        persist()
    }

    suspend fun replayHints() {
        hidden = false
        visited = emptySet()
        persist()
    }

    private suspend fun persist() {
        api.editLocalDocument(localKey, owner) {
            it.put("version", version).put("hidden", hidden).put("visited", JSONArray(visited.toList()))
        }
    }
}

internal val LocalTraining = compositionLocalOf<Training?> { null }

@Composable
internal fun TrainingHint(id: String, content: String, modifier: Modifier = Modifier) {
    val training = LocalTraining.current ?: return
    if (!training.showsHint(id)) return
    val scope = rememberCoroutineScope()
    Surface(modifier.fillMaxWidth(), shape = MaterialTheme.shapes.medium, color = MaterialTheme.colorScheme.secondaryContainer) {
        Column(Modifier.padding(horizontal = 12.dp, vertical = 6.dp)) {
            Text(content, style = MaterialTheme.typography.bodyMedium)
            TextButton({
                scope.launch {
                    try { training.dismiss(id) } catch (error: Exception) {
                        if (error is CancellationException) throw error
                    }
                }
            }) { Text("Понятно") }
        }
    }
}
