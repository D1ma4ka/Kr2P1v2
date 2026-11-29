package ru.krapiva.app.offline

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.account.ApiFailure
import ru.krapiva.app.catalog.text
import ru.krapiva.app.diary.objects
import java.io.IOException
import java.time.LocalDate
import ru.krapiva.app.designsystem.*
import ru.krapiva.app.diary.DiaryNumbers
import java.time.ZoneId
import java.time.Year
import java.util.Locale

@Composable fun YearScreen(api:AccountApi) {
    val shareOwner = api.ownerId() ?: return
    var input by rememberSaveable{mutableStateOf(Year.now().value.toString())}
    var chosen by rememberSaveable{mutableIntStateOf(Year.now().value)}
    var zoneName by rememberSaveable{mutableStateOf(ZoneId.systemDefault().id)}
    var chosenZone by rememberSaveable{mutableStateOf(ZoneId.systemDefault().id)}
    var data by remember{mutableStateOf<AvailableData?>(null)};var error by remember{mutableStateOf<String?>(null)}
    var share by remember{mutableStateOf(false)}
    var fullPeriod by remember(shareOwner, chosen, chosenZone) { mutableStateOf<List<PersonalCheckin>?>(null) }
    var checkingPeriod by remember(shareOwner, chosen, chosenZone) { mutableStateOf(true) }
    LaunchedEffect(shareOwner, chosen, chosenZone) {
        try {
            fullPeriod = loadStatsPeriod(api, shareOwner, chosen, ZoneId.of(chosenZone))
        } catch (_: IOException) {
            // The existing owner-scoped snapshot remains available offline.
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (e !is ApiFailure || e.status != 401 && e.status != 403) {
                error = "Полная история за этот период недоступна"
            }
        } finally {
            checkingPeriod = false
        }
    }
    LaunchedEffect(api){try{data=CachedPersonalSource(api).snapshot()}catch(e:Exception){if(e is CancellationException)throw e;error="Локальная история недоступна"}}
    val summary=remember(data,chosen,chosenZone){data?.let{PersonalAnalytics.summarize(it.checkins,ZoneId.of(chosenZone),chosen)}}
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
        Text("Мой год в KraPiva",style=MaterialTheme.typography.headlineMedium);Text(COVERAGE,color=KraPivaColors.Muted)
        OutlinedTextField(input,{input=it.take(4)},label={Text("Календарный год")},modifier=Modifier.fillMaxWidth(),singleLine=true)
        OutlinedTextField(zoneName,{zoneName=it.take(80)},label={Text("Часовой пояс, например Europe/Istanbul")},modifier=Modifier.fillMaxWidth(),singleLine=true)
        Button({val year=input.toIntOrNull();val zone=runCatching{ZoneId.of(zoneName)}.getOrNull();if(year==null||year !in 1900..9999||zone==null)error="Укажите год 1900–9999 и существующий часовой пояс" else{chosen=year;chosenZone=zone.id;error=null}}){Text("Показать выбранный год")}
        error?.let{Text(it,color=KraPivaColors.Error)}
        summary?.let{s->
            Text("$chosen · $chosenZone",style=MaterialTheme.typography.titleLarge)
            ClubCard {Text("Чекинов: ${s.checkins}");Text("Уникальных позиций: ${s.uniquePositions}");Text("Средняя: ${s.average?.let{String.format(Locale.forLanguageTag("ru"),"%.2f",it)} ?: "Нет оценок"}")}
            if(s.checkins==0)Text("Нет доступных записей за выбранный год. Загрузите собственную историю или выберите другой год.")
            AnalyticsBars("Любимые стили · частота",s.styles);AnalyticsBars("Пивоварни",s.breweries)
            AnalyticsBars("Оценки",s.histogram.filter{it.second>0}.map{DiaryNumbers.rating(it.first) to it.second})
            Text("Высоко оценённые позиции",style=MaterialTheme.typography.titleLarge)
            s.top.forEach{Text("${it.name} · ${DiaryNumbers.rating(it.quarters!!)}")}
            Text("Подтверждённые достижения этого года",style=MaterialTheme.typography.titleLarge)
            val badges=data?.confirmedBadges.orEmpty().filter { it.second.atZone(ZoneId.of(chosenZone)).year==chosen }
            if(badges.isEmpty())Text("В доступном кэше нет подтверждённых значков с датой получения в этом году. Откройте достижения при наличии связи.",color=KraPivaColors.Muted)
            badges.forEach { Text(it.first) }
            val exportRows = fullPeriod ?: data?.checkins.orEmpty().filter {
                it.occurredAt.atZone(ZoneId.of(chosenZone)).year == chosen
            }
            if (checkingPeriod) LinearProgressIndicator(Modifier.fillMaxWidth())
            Button({ share = true }, enabled = !checkingPeriod && exportRows.isNotEmpty()) { Text("Поделиться статистикой") }
            if (share) {
                val export = remember(exportRows, chosen, chosenZone) {
                    PersonalAnalytics.summarize(exportRows, ZoneId.of(chosenZone), chosen)
                }
                val positionCount = exportRows.distinctBy { it.positionId }.size
                val card = ShareCard(
                    ShareCardKind.STATS, "Мой $chosen в KraPiva",
                    if (fullPeriod == null) "По доступным записям · $chosenZone" else "Календарный год · $chosenZone",
                    listOfNotNull(
                        CardLine("Уникальных позиций · $positionCount"),
                        export.styles.filter { it.first != "Неизвестный стиль" }.topLine("Любимые стили"),
                        export.breweries.topLine("Любимые пивоварни"),
                        export.average?.let { CardLine("Средняя оценка · ${String.format(Locale.forLanguageTag("ru"), "%.2f", it)} / 5") },
                        export.tags.topLine("Вкусовой профиль"),
                    ),
                )
                SharePreview(api, shareOwner, card, onClose = { share = false })
            }
        }
    }
}

private fun List<Pair<String, Int>>.topLine(label: String): CardLine? = take(3).takeIf { it.isNotEmpty() }
    ?.joinToString(", ") { it.first }?.let { CardLine("$label · $it") }


private suspend fun loadStatsPeriod(api: AccountApi, owner: String, year: Int, zone: ZoneId): List<PersonalCheckin> {
    val start = LocalDate.of(year, 1, 1).atStartOfDay(zone).toInstant()
    val end = LocalDate.of(year, 12, 31).plusDays(1).atStartOfDay(zone).toInstant().minusNanos(1000)
    val rows = mutableListOf<PersonalCheckin>()
    var cursor: String? = null
    do {
        val query = "v1/checkins?limit=50&from=$start&to=$end" + (cursor?.let { "&cursor=$it" } ?: "")
        val page = api.json(query)
        check(api.ownerId() == owner) { "Аккаунт изменился" }
        rows.addAll(page.getJSONArray("items").objects().mapNotNull { it.personalCheckin(owner) })
        val next = page.text("next")
        check(next == null || next != cursor) { "История недоступна" }
        cursor = next
    } while (cursor != null)
    return PersonalAnalytics.current(rows)
}
