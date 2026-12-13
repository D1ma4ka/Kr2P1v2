package ru.krapiva.app.account

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.awaitCancellation
import org.json.JSONObject
import ru.krapiva.app.badges.PinnedBadges
import ru.krapiva.app.catalog.text
import ru.krapiva.app.designsystem.*
import ru.krapiva.app.diary.DiaryFilters
import ru.krapiva.app.diary.DiaryNumbers

@Composable
fun ClubProfile(state: AccountState, model: AccountViewModel, bottomBar: @Composable () -> Unit) {
    val profile = state.profile ?: return
    val userId = profile.getString("userId")
    var statistics by remember(userId) { mutableStateOf<JSONObject?>(null) }
    var offline by remember(userId) { mutableStateOf(false) }
    var error by remember(userId) { mutableStateOf(false) }
    var loading by remember(userId) { mutableStateOf(true) }
    var refresh by remember(userId) { mutableIntStateOf(0) }
    val owner = LocalLifecycleOwner.current
    LaunchedEffect(userId, owner, refresh) {
        owner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            loading = true
            error = false
            try {
                val result = model.api.catalogGet("v1/me/statistics?groupBy=position")
                statistics = result.first
                offline = result.second
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                error = true
            } finally {
                loading = false
            }
            awaitCancellation()
        }
    }
    KraPivaBackdrop {
        Column(Modifier.safeDrawingPadding()) {
            LazyColumn(
                Modifier.weight(1f), contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                state.cover?.let { cover ->
                    item(key = "cover") {
                        Image(cover.asImageBitmap(), "Обложка профиля",
                            Modifier.fillMaxWidth().aspectRatio(3.2f).clip(ClubTokens.CardShape)
                                .clickable(role = Role.Button) { model.viewPhoto("coverAssetId") },
                            contentScale = ContentScale.Crop)
                    }
                }
                item {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Box(
                            Modifier.size(66.dp).clip(CircleShape).background(MaterialTheme.colorScheme.surfaceVariant)
                                .clickable(enabled = state.avatar != null) { model.viewPhoto("avatarAssetId") },
                            contentAlignment = Alignment.Center,
                        ) {
                            state.avatar?.let {
                                Image(it.asImageBitmap(), "Аватар профиля", Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
                            } ?: ClubGlyph(ClubIcon.PERSON, Modifier.size(32.dp))
                        }
                        Column(Modifier.weight(1f)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(profile.getString("displayName"), Modifier.weight(1f),
                                    style = MaterialTheme.typography.headlineSmall)
                                FilledTonalIconButton({ model.navigate(AccountScreen.PROFILE_QR) },
                                    Modifier.size(48.dp), enabled = !state.busy) {
                                    ClubGlyph(ClubIcon.QR, description = "Мой QR-код")
                                }
                            }
                            profile.text("handle")?.let { Text("@$it", color = KraPivaColors.Amber) }
                            profile.text("bio")?.let { Text(it, color = KraPivaColors.Muted) }
                            val location = listOfNotNull(profile.text("city"), profile.text("country")).joinToString(", ")
                            if (location.isNotEmpty()) Text(location, color = KraPivaColors.Muted)
                        }
                    }
                }
                item {
                    OutlinedButton(
                        { model.navigate(AccountScreen.EDIT) }, Modifier.fillMaxWidth().heightIn(min = 48.dp),
                        enabled = !state.busy && !state.offline,
                    ) { Text("Редактировать профиль") }
                }
                item {
                    PinnedBadges(model.api, userId, onManage = { model.navigate(AccountScreen.BADGES) })
                }
                item(key = "my-beer") {
                    FilledTonalButton({ model.openDiary("DIARY") }, Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
                        ClubGlyph(ClubIcon.BOTTLE)
                        Spacer(Modifier.width(8.dp))
                        Text("Моё пиво")
                    }
                }
                item {
                    val data = statistics
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        ProfileMetric("Всего", data?.text("totalCheckins") ?: "—", Modifier.weight(1f)) {
                            model.openDiary("DIARY")
                        }
                        ProfileMetric("Уникальных", data?.text("uniquePositions") ?: "—", Modifier.weight(1f)) {
                            model.openDiary("UNIQUE")
                        }
                        ProfileMetric("Средняя оценка", data?.text("averageRating")?.let(DiaryNumbers::average) ?: "—", Modifier.weight(1f)) {
                            model.openDiary("DIARY", filters = DiaryFilters(ratedOnly = true, sort = "rating_desc"))
                        }
                    }
                }
                item {
                    ListItem(
                        headlineContent = { Text("Друзья") },
                        leadingContent = { ClubGlyph(ClubIcon.PEOPLE) },
                        trailingContent = {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(statistics?.text("friendsCount") ?: "—")
                                ClubGlyph(ClubIcon.CHEVRON)
                            }
                        },
                        modifier = Modifier.clip(ClubTokens.CardShape).clickable(role = Role.Button, onClick = model::openFriends),
                        colors = ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.surface),
                    )
                }
                if (loading && statistics == null) item { LinearProgressIndicator(Modifier.fillMaxWidth()) }
                if (error) item {
                    TextButton({ refresh++ }) { Text("Не удалось загрузить статистику · Повторить") }
                }
                if (offline || state.offline) item { Text("Сохранённая копия", color = KraPivaColors.Muted) }
                if (state.offline || state.error != null) item {
                    state.error?.let { Text(it, color = KraPivaColors.Error) }
                    TextButton({ model.refresh(); refresh++ }, enabled = !state.busy) { Text("Обновить профиль") }
                }
                statistics?.let { data ->
                    item {
                        RatingHistogram(data) { rating ->
                            val value = rating?.let(DiaryNumbers::rating).orEmpty()
                            model.openDiary("DIARY", filters = DiaryFilters(ratingMin = value, ratingMax = value, unrated = rating == null))
                        }
                    }
                }
                item {
                    OutlinedButton({ model.openDiary("STATISTICS") }, Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
                        Text("Подробная статистика")
                    }
                }
                item {
                    ListItem(
                        headlineContent = { Text("Мои записи") },
                        leadingContent = { ClubGlyph(ClubIcon.BOTTLE) },
                        trailingContent = { ClubGlyph(ClubIcon.CHEVRON) },
                        modifier = Modifier.clip(ClubTokens.CardShape).clickable(role = Role.Button) { model.openDiary("DIARY") },
                        colors = ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.surface),
                    )
                }
                item {
                    ru.krapiva.app.experience.TrainingHint("profile", "В профиле доступны личная статистика и дневник. Имя и аватар меняются в настройках.")
                    if (profile.isNull("handle")) HandleEntry(state, model)
                    ProfileLinks(profile)
                    state.notice?.let { Text(it) }
                }
            }
            bottomBar()
        }
    }
    state.fullPhoto?.let { photo ->
        AlertDialog(
            onDismissRequest = model::closePhoto, title = { Text("Фото профиля") },
            text = { Image(photo.asImageBitmap(), "Просмотр фото", Modifier.fillMaxWidth()) },
            confirmButton = { TextButton(model::closePhoto) { Text("Закрыть") } },
        )
    }
}

@Composable
private fun ProfileMetric(label: String, value: String, modifier: Modifier, onClick: () -> Unit) {
    Column(
        modifier.heightIn(min = 56.dp).clip(ClubTokens.CardShape).clickable(role = Role.Button, onClick = onClick)
            .padding(vertical = 6.dp, horizontal = 2.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(value, style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center)
        Text(label, style = MaterialTheme.typography.labelMedium, color = KraPivaColors.Muted, textAlign = TextAlign.Center)
    }
}
