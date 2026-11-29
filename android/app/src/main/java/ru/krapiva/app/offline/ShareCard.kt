package ru.krapiva.app.offline

internal enum class ShareFormat(val label: String, val height: Int) {
    STORY("История · 9:16", 1920),
    PORTRAIT("Публикация · 4:5", 1350),
    SQUARE("Квадрат · 1:1", 1080),
}

internal enum class ShareTheme(val label: String) {
    GREEN("Зелёный"), DARK("Тёмный"), LIGHT("Светлый"),
}

internal enum class CardDetail(val label: String) {
    IDENTITY("Никнейм"), COMMENT("Комментарий"), DATE("Дата"),
    VENUE("Заведение"), PHOTO("Фотография"),
}

internal enum class ShareCardKind(val label: String) {
    CHECKIN("Чекин"), ACHIEVEMENT("Достижение"), STATS("Дневник"), PET("Питомец"),
}

internal data class CardLine(val text: String, val detail: CardDetail? = null)

/** The renderer gets only text explicitly selected for this export. */
internal data class ShareCard(
    val kind: ShareCardKind,
    val title: String,
    val subtitle: String? = null,
    val lines: List<CardLine> = emptyList(),
) {
    fun visibleLines(selected: Set<CardDetail>): List<CardLine> =
        lines.filter { it.detail == null || it.detail in selected }
}
