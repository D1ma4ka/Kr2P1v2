package ru.krapiva.app.home

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import ru.krapiva.app.BuildConfig
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.designsystem.ClubCard

@Composable
internal fun rememberRecommendedBuild(api: AccountApi, refresh: Int = 0): Int? {
    var build by remember(api) { mutableStateOf<Int?>(null) }
    LaunchedEffect(api, refresh) {
        build = try {
            val settings = api.json("v1/client-settings", secure = false)
            settings.optInt("recommended").takeIf {
                BuildConfig.VERSION_CODE >= settings.optInt("minimum") && it > BuildConfig.VERSION_CODE
            }
        } catch (failure: Exception) {
            if (failure is CancellationException) throw failure
            null
        }
    }
    return build
}

@Composable
internal fun RecommendedUpdateNotice(build: Int, dismiss: () -> Unit) {
    ClubCard {
        Text("Рекомендуем обновить KraPiva", style = MaterialTheme.typography.titleMedium)
        Text("Проверьте сборку $build там, где установили приложение.")
        TextButton(onClick = dismiss) { Text("Позже") }
    }
}
