package ru.krapiva.app.offline

import androidx.compose.ui.graphics.asImageBitmap
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.core.content.FileProvider
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import org.junit.Rule
import java.io.File
import java.util.UUID
import ru.krapiva.app.TestEvidence
import ru.krapiva.app.pets.PetRig
import ru.krapiva.app.pets.renderPetRoom
import kotlinx.coroutines.runBlocking
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.account.AccountStore
import ru.krapiva.app.designsystem.KraPivaTheme
import ru.krapiva.app.designsystem.ThemeMode

class ShareImageTest {
    @get:Rule val compose = createComposeRule()

    @Test fun previewFormatAndThemePickerRenderOnDevice() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val api = AccountApi(AccountStore(context))
        val appTheme = mutableStateOf(ThemeMode.DARK)
        compose.setContent {
            KraPivaTheme(mode = appTheme.value) {
                SharePreview(api, "sample", ShareCard(
                    ShareCardKind.CHECKIN, "Вечерний портер", "Лесная пивоварня · Портер",
                    listOf(CardLine("Моя оценка · 4,25 / 5"), CardLine("Шоколадные ноты", CardDetail.COMMENT)),
                ), onClose = {})
            }
        }
        fun awaitImage() = compose.waitUntil(15_000) {
            compose.onAllNodesWithContentDescription("Изображение для экспорта").fetchSemanticsNodes().isNotEmpty()
        }
        awaitImage()
        TestEvidence.screenshot("p108-preview-green.png")
        compose.onNodeWithText("Формат · История · 9:16").performScrollTo().performClick()
        compose.onNodeWithText("Квадрат · 1:1").performClick()
        compose.onNodeWithText("Оформление · Зелёный").performScrollTo().performClick()
        compose.onNodeWithText("Светлый").performClick()
        awaitImage()
        compose.runOnIdle { appTheme.value = ThemeMode.LIGHT }
        compose.onNodeWithContentDescription("Изображение для экспорта").performScrollTo()
        TestEvidence.screenshot("p108-preview-light.png")
        compose.onNodeWithText("Формат · Квадрат · 1:1").assertExists()
        compose.onNodeWithText("Сохранить").assertExists()
        compose.onNodeWithText("Поделиться").assertExists()
    }

    @Test fun realPngLongTitlesAndContentUriWithoutExternalStorage() {
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val bitmap = ShareImages.render(context, ShareCard(
            ShareCardKind.CHECKIN, "Очень длинное название ".repeat(40),
            lines = listOf(CardLine("Читаемый комментарий", CardDetail.COMMENT)),
        ), ShareFormat.STORY, ShareTheme.DARK)
        val directory=File(context.cacheDir,"shares").apply{mkdirs()}
        val file=File(directory,"test-${UUID.randomUUID()}.png")
        try {
            assertEquals(1080,bitmap.width);assertEquals(1920,bitmap.height)
            file.outputStream().use{assertTrue(bitmap.compress(Bitmap.CompressFormat.PNG,100,it))}
            val uri=FileProvider.getUriForFile(context,"${context.packageName}.shares",file)
            assertEquals("content",uri.scheme)
            val bytes=context.contentResolver.openInputStream(uri)!!.use{it.readBytes()}
            assertEquals(listOf(137,80,78,71,13,10,26,10),bytes.take(8).map{it.toInt() and 255})
            val decoded=BitmapFactory.decodeByteArray(bytes,0,bytes.size)
            assertEquals(1080,decoded.width);decoded.recycle()
        } finally {file.delete();bitmap.recycle()}
        val isolated=File(context.cacheDir,"cleanup-test-${UUID.randomUUID()}").apply{mkdirs()}
        try {
            val old=File(isolated,"old.png").apply{writeText("old");setLastModified(1)}
            val fresh=File(isolated,"new.png").apply{writeText("new")}
            ShareImages.cleanup(isolated)
            assertFalse(old.exists());assertTrue(fresh.exists())
        } finally {isolated.deleteRecursively()}
    }

    @Test fun allCardFormatsAndThemesUseExactDimensions() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val rig = runBlocking { PetRig.load(context.assets, "starter_hop", true) }
        val background = android.graphics.BitmapFactory.decodeResource(context.resources, ru.krapiva.app.R.drawable.kra_room)
        val room = renderPetRoom(rig, emptyList(), emptyMap(), true, background.asImageBitmap())
        val samples = listOf(
            ShareCard(ShareCardKind.CHECKIN, "Вечерний портер", "Лесная пивоварня · Портер",
                listOf(CardLine("Моя оценка · 4,25 / 5"), CardLine("Шоколадные ноты", CardDetail.COMMENT))),
            ShareCard(ShareCardKind.ACHIEVEMENT, "Хранитель вкуса", lines =
                listOf(CardLine("Вы заполнили первые заметки в дневнике"))),
            ShareCard(ShareCardKind.STATS, "Мой год в KraPiva", "По доступным записям · 2026", listOf(
                CardLine("Уникальных позиций · 12"), CardLine("Любимые стили · Стаут, портер"),
                CardLine("Любимые пивоварни · Лесная"), CardLine("Средняя оценка · 4,00 / 5"),
                CardLine("Вкусовой профиль · Кофе, какао"),
            )),
            ShareCard(ShareCardKind.PET, "Морошка"),
        )
        try {
            for (card in samples) for (format in ShareFormat.entries) for (theme in ShareTheme.entries) {
                val bitmap = ShareImages.render(context, card, format, theme, if (card.kind == ShareCardKind.PET) room else null)
                try {
                    assertEquals(1080, bitmap.width)
                    assertEquals(format.height, bitmap.height)
                    if (format == ShareFormat.PORTRAIT && theme == ShareTheme.GREEN) {
                        TestEvidence.saveBitmap("p108-export-${card.kind.name.lowercase()}.png", bitmap)
                    }
                } finally {
                    bitmap.recycle()
                }
            }
        } finally {
            room.recycle()
        }
    }

    @Test fun privateFieldsChangePixelsOnlyWhenIncludedAndChooserIsGrantedReadAccess() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val original = ShareCard(ShareCardKind.CHECKIN, "Портер", lines = listOf(
            CardLine("4 / 5"), CardLine("Скрытый комментарий", CardDetail.COMMENT),
            CardLine("Скрытое заведение", CardDetail.VENUE), CardLine("Скрытая дата", CardDetail.DATE),
            CardLine("@hidden", CardDetail.IDENTITY),
        ))
        assertEquals(listOf(CardLine("4 / 5")), original.visibleLines(emptySet()))
        val hidden = ShareImages.render(context, original.copy(lines = original.visibleLines(emptySet())), ShareFormat.SQUARE, ShareTheme.LIGHT)
        val shown = ShareImages.render(context, original, ShareFormat.SQUARE, ShareTheme.LIGHT)
        val testOwner = UUID.randomUUID().toString()
        try {
            assertFalse(hidden.sameAs(shown))
            val chooser = ShareImages.shareIntent(context, testOwner, hidden)
            @Suppress("DEPRECATION")
            val send = requireNotNull(chooser.getParcelableExtra<Intent>(Intent.EXTRA_INTENT))
            assertEquals(Intent.ACTION_SEND, send.action)
            assertEquals("image/png", send.type)
            assertEquals(Intent.FLAG_GRANT_READ_URI_PERMISSION, send.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION)
            val uri = send.clipData!!.getItemAt(0).uri
            assertEquals("content", uri.scheme)
            val decoded = requireNotNull(context.contentResolver.openInputStream(uri)?.use(BitmapFactory::decodeStream))
            try {
                assertTrue(hidden.sameAs(decoded))
            } finally {
                decoded.recycle()
            }
        } finally {
            ShareImages.removeOwnerCopies(context, testOwner)
            hidden.recycle()
            shown.recycle()
        }
    }
}
