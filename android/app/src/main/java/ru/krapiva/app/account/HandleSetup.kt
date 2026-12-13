package ru.krapiva.app.account

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

@Composable internal fun HandleEntry(state: AccountState, model: AccountViewModel) {
    var handle by rememberSaveable { mutableStateOf("") }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("Выбери уникальный никнейм. Отображаемое имя можно менять отдельно.")
        OutlinedTextField(handle, {handle=it}, label={Text("Никнейм")}, singleLine=true, enabled=!state.busy, modifier=Modifier.fillMaxWidth())
        state.error?.let {Text(it,color=MaterialTheme.colorScheme.error)}
        Button({model.claimHandle(handle)},enabled=!state.busy&&UserHandle.valid(handle)) {Text("Сохранить никнейм")}
    }
}

internal const val HANDLE_PROMPT = "handle-prompt-v1"

/** Later hides the automatic prompt for this account. The profile retains HandleEntry. */
@Composable internal fun HandleSetup(state: AccountState, model: AccountViewModel) {
    val profile = state.profile ?: return
    if (!profile.isNull("handle") && profile.optString("handle").isNotBlank()) return
    val owner = profile.getString("userId")
    key(owner) {
        var visible by remember { mutableStateOf(false) }
        var saving by remember { mutableStateOf(false) }
        val scope = rememberCoroutineScope()
        LaunchedEffect(model.api) {
            try {
                visible = !model.api.localDocument(HANDLE_PROMPT, owner).optBoolean("dismissed")
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // A failed read must not turn a voluntary setup into a repeated prompt.
            }
        }
        fun later() {
            if (saving) return
            saving = true
            scope.launch {
                try {
                    model.api.editLocalDocument(HANDLE_PROMPT, owner) { it.put("dismissed", true) }
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Exception) {
                    // Storage unavailable: keep the current session usable.
                } finally {
                    visible = false
                    saving = false
                }
            }
        }
        if (visible) AlertDialog(
            onDismissRequest = ::later,
            title = { Text("Твой никнейм") },
            text = { Column(Modifier.verticalScroll(rememberScrollState())) { HandleEntry(state, model) } },
            confirmButton = {},
            dismissButton = { TextButton(::later, enabled = !saving) { Text("Позже") } },
        )
    }
}
