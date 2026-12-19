package ru.krapiva.app.social

import android.graphics.Bitmap
import android.os.ParcelFileDescriptor
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.unit.dp
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import ru.krapiva.app.TestEvidence
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.account.AccountStore
import ru.krapiva.app.account.ProfileQrLinks
import ru.krapiva.app.designsystem.KraPivaTheme
import ru.krapiva.app.diary.CheckinTagNotifications
import java.net.HttpURLConnection
import java.net.URL
import java.io.ByteArrayOutputStream
import java.util.UUID

@RunWith(AndroidJUnit4::class)
class SocialIntegrationTest {
    @get:Rule val compose = createComposeRule()
    @get:Rule val progress = ru.krapiva.app.ProgressTrace()
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    private fun shell(command: String): String = ParcelFileDescriptor.AutoCloseInputStream(instrumentation.uiAutomation.executeShellCommand(command)).use { String(it.readBytes()) }
    private fun request(path: String,token: String? = null,method: String = "GET",body: JSONObject? = null): JSONObject {
        val c = URL("http://10.0.2.2:53000/$path").openConnection() as HttpURLConnection
        try {
            c.requestMethod = method;c.connectTimeout = 10_000;c.readTimeout = 15_000
            token?.let { c.setRequestProperty("Authorization","Bearer $it") }
            c.setRequestProperty("Idempotency-Key",UUID.randomUUID().toString())
            c.setRequestProperty("X-KraPiva-Version-Code",ru.krapiva.app.BuildConfig.VERSION_CODE.toString())
            val payload = body ?: if(method in setOf("PUT","DELETE"))JSONObject()else null
            payload?.let { c.doOutput = true;c.setRequestProperty("Content-Type","application/json");c.outputStream.use { stream -> stream.write(it.toString().toByteArray()) } }
            val status = c.responseCode
            assertTrue("HTTP $status $path",status in 200..299)
            val text = c.inputStream.use { String(it.readBytes()) };return if(text.isBlank())JSONObject()else JSONObject(text)
        }finally{ c.disconnect() }
    }
    private fun register(name: String): JSONObject {
        val email = "p6-${UUID.randomUUID()}@example.invalid";val password = "P6-${UUID.randomUUID()}!"
        request("v1/auth/register",method = "POST",body = JSONObject().put("email",email).put("password",password).put("displayName",name).put("adultConfirmed",true))
        val messages = JSONObject(URL("http://10.0.2.2:58025/api/v1/search?query=to:$email").readText()).getJSONArray("messages")
        val mail = JSONObject(URL("http://10.0.2.2:58025/api/v1/message/${messages.getJSONObject(0).getString("ID")}").readText())
        val code = Regex("Код подтверждения: ([0-9]{6})").find(mail.getString("Text"))!!.groupValues[1]
        request("v1/auth/verify-code",method = "POST",body = JSONObject().put("email",email).put("code",code))
        return request("v1/auth/login",method = "POST",body = JSONObject().put("email",email).put("password",password))
    }
    private fun privacy(token: String,value: String) {
        val old = request("v1/me",token)
        val fields = JSONObject().put("version",old.getInt("version")).put("profileVisibility",value).put("genderVisibility","private")
        for(key in listOf("firstName","lastName","country","city","bio","gender")) fields.put(key,JSONObject.NULL)
        request("v1/me/profile",token,"PATCH",fields)
    }
    private fun ready(model: SocialViewModel) { compose.waitUntil(20_000) { !model.state.value.busy };compose.waitForIdle();assertNull(model.state.value.error) }
    private fun scrollTo(text: String) {
        compose.onNodeWithTag("social-content").performScrollToNode(hasText(text))
    }
    private fun click(text: String) {
        scrollTo(text)
        compose.onNodeWithText(text).performScrollTo().assertIsEnabled().performClick()
    }
    @Test fun tasteComparisonRespectsSharingAndOpensDetails() {
        val feature = request("v1/client-settings").optBoolean("tasteCompatibility")
        val runRequired = InstrumentationRegistry.getArguments().getString("tasteAcceptance") == "true"
        if (runRequired) assertTrue("Taste comparison is enabled on the isolated CI server", feature)
        org.junit.Assume.assumeTrue(feature)
        val fixture = JSONObject(shell("cat /data/local/tmp/p4-android.json"))
        val a = register("Синтетический пользователь")
        val b = register("Синтетический друг")
        val ta = a.getString("accessToken")
        val tb = b.getString("accessToken")
        val target = b.getString("userId")
        privacy(ta, "public")
        privacy(tb, "public")
        val invite = "v1/friend-requests/${UUID.randomUUID()}"
        request(invite, ta, "PUT", JSONObject().put("userId", target))
        request("$invite/decision", tb, "PUT", JSONObject().put("status", "accepted"))
        val sharing = "v1/me/taste-visibility"
        request(sharing, tb, "PUT", JSONObject().put("visibility", "friends"))
        for ((index, field) in listOf("positionId", "secondPositionId", "thirdPositionId").withIndex()) {
            for ((token, offset) in listOf(ta to 0, tb to 4)) {
                request("v1/checkins", token, "POST", JSONObject()
                    .put("positionId", fixture.getString(field))
                    .put("ratingQuarters", 8 + index * 4 + offset)
                    .put("body", "Синтетический чекин")
                    .put("occurredAt", "2026-11-07T12:00:00Z")
                    .put("visibility", "friends"))
            }
        }
        val store = AccountStore(instrumentation.targetContext)
        store.clear()
        val api = AccountApi(store)
        runBlocking { api.accept(a) }
        val model = SocialViewModel(api) { error("Expired synthetic session") }
        val settings = mutableStateOf(true)
        val theme = mutableStateOf(ru.krapiva.app.designsystem.ThemeMode.LIGHT)
        try {
            compose.setContent {
                KraPivaTheme(mode = theme.value) {
                    if (settings.value) Column(Modifier.padding(16.dp)) {
                        TasteVisibilitySetting(api) { error("Expired synthetic session") }
                    } else {
                        SocialApp(api, a.getString("userId"), {}, {}, {}, {},
                            initialTarget = target, providedModel = model, initialPage = SocialPage.PROFILE)
                    }
                }
            }
            compose.waitUntil(20_000) { compose.onAllNodesWithText("Друзьям").fetchSemanticsNodes().isNotEmpty() }
            compose.onNodeWithText("Никому").assertIsSelected()
            compose.onNodeWithText("Друзьям").performClick()
            compose.waitUntil(20_000) {
                compose.onAllNodes(hasText("Друзьям") and isSelected()).fetchSemanticsNodes().isNotEmpty()
            }
            TestEvidence.screenshot("p12-7-taste-privacy.png")
            compose.runOnIdle { settings.value = false }
            compose.waitUntil(20_000) { !model.state.value.busy && model.state.value.taste?.optString("status") == "ready" }
            scrollTo("Наши вкусы")
            compose.onNodeWithText("100%").assertIsDisplayed()
            TestEvidence.screenshot("p12-7-taste-profile-light.png")
            compose.runOnIdle { theme.value = ru.krapiva.app.designsystem.ThemeMode.DARK }
            click("Сравнить подробнее")
            ready(model)
            scrollTo("Общие оценённые позиции · 3")
            compose.onNodeWithText("Средняя разница оценок · 1,0 из 5").assertExists()
            TestEvidence.screenshot("p12-7-taste-details-dark.png")
            request(sharing, tb, "PUT", JSONObject().put("visibility", "nobody"))
            // The details screen returns to the profile, which reloads sharing on entry.
            click("К профилю друга")
            ready(model)
            assertEquals(SocialPage.PROFILE, model.state.value.page)
            assertEquals("unavailable", model.state.value.taste?.optString("status"))
            scrollTo("Сравнение доступно, когда оба друга делятся вкусовым профилем.")
            compose.onNodeWithText("100%").assertDoesNotExist()
        } finally {
            runBlocking { api.clear() }
        }
    }

    @Test fun trainingOffersPreferencesAfterConfirmationAndRemembersCompletion() {
        val feature = request("v1/client-settings").optBoolean("experienceTraining")
        if (InstrumentationRegistry.getArguments().getString("tasteAcceptance") == "true") {
            assertTrue("Training is enabled on the isolated CI server", feature)
        }
        org.junit.Assume.assumeTrue(feature)
        val context = instrumentation.targetContext
        AccountStore(context).clear()
        val model = ru.krapiva.app.account.AccountViewModel(context.applicationContext as android.app.Application)
        val theme = mutableStateOf(ru.krapiva.app.designsystem.ThemeMode.LIGHT)
        try {
            compose.setContent {
                KraPivaTheme(mode = theme.value) { ru.krapiva.app.account.AccountApp(model) }
            }
            fun waitFor(label: String) = compose.waitUntil(20_000) {
                compose.onAllNodesWithText(label).fetchSemanticsNodes().isNotEmpty()
            }
            fun choose(label: String) {
                waitFor(label)
                compose.onNodeWithText(label).performClick()
            }
            fun confirmNewAccount(): String {
                val suffix = UUID.randomUUID().toString().replace("-", "").take(12)
                val email = "training-$suffix@example.invalid"
                compose.runOnIdle { model.register(email, "Training Synthetic!", "guide_$suffix", true) }
                compose.waitUntil(20_000) { !model.state.value.busy && model.state.value.screen.name == "VERIFY" }
                val results = JSONObject(URL("http://10.0.2.2:58025/api/v1/search?query=to:$email").readText())
                val messageId = results.getJSONArray("messages").getJSONObject(0).getString("ID")
                val mail = JSONObject(URL("http://10.0.2.2:58025/api/v1/message/$messageId").readText())
                val code = Regex("Код подтверждения: ([0-9]{6})").find(mail.getString("Text"))!!.groupValues[1]
                compose.runOnIdle { model.verifyCode(email, code) }
                waitFor("Знакомство с KraPiva")
                return email
            }
            compose.waitUntil(20_000) { !model.state.value.busy }
            confirmNewAccount()
            TestEvidence.screenshot("p12-7-training-welcome.png")
            choose("Далее")
            val style = "Synthetic Android Stout"
            waitFor(style)
            // More styles can push the option below the scrollable dialog viewport.
            compose.onNodeWithText(style).performScrollTo().assertIsDisplayed().assertIsEnabled().performClick()
            compose.onNodeWithText(style).assertIsSelected()
            choose("Далее")
            waitFor("Заведения рядом")
            compose.onNodeWithText("Найти город").performTextInput("Москва")
            compose.waitUntil(20_000) {
                compose.onAllNodesWithText("Москва", substring = true).fetchSemanticsNodes().size >= 2
            }
            compose.onNodeWithText("Москва · регион 48").performScrollTo().performClick()
            compose.runOnIdle { theme.value = ru.krapiva.app.designsystem.ThemeMode.DARK }
            TestEvidence.screenshot("p12-7-training-city-dark.png")
            choose("Далее")
            choose("Далее")
            choose("Готово")
            compose.waitUntil(20_000) {
                compose.onAllNodesWithText("Знакомство с KraPiva").fetchSemanticsNodes().isEmpty() &&
                    compose.onAllNodesWithText("Готово").fetchSemanticsNodes().isEmpty()
            }
            val saved = runBlocking { model.api.json("v1/me/experience") }
            assertFalse(saved.getBoolean("offerIntro"))
            assertEquals("Москва", saved.getJSONObject("city").getString("city"))
            assertEquals(1, saved.getJSONArray("styles").length())
            assertEquals(style, saved.getJSONArray("styles").getJSONObject(0).getString("name"))
            compose.runOnIdle { model.navigate(ru.krapiva.app.account.AccountScreen.CATALOG) }
            waitFor("Synthetic Android Stout")
            TestEvidence.screenshot("p12-7-training-catalog.png")
            compose.runOnIdle { model.logout() }
            compose.waitUntil(20_000) { !model.state.value.busy && model.state.value.profile == null }

            val skippedEmail = confirmNewAccount()
            choose("Пропустить")
            compose.waitUntil(20_000) { compose.onAllNodesWithText("Знакомство с KraPiva").fetchSemanticsNodes().isEmpty() }
            assertFalse(runBlocking { model.api.json("v1/me/experience") }.getBoolean("offerIntro"))
            compose.runOnIdle { model.logout() }
            compose.waitUntil(20_000) { !model.state.value.busy && model.state.value.profile == null }
            compose.runOnIdle { model.login(skippedEmail, "Training Synthetic!") }
            compose.waitUntil(20_000) { !model.state.value.busy && model.state.value.profile != null }
            compose.onNodeWithText("Знакомство с KraPiva").assertDoesNotExist()
        } finally {
            runBlocking { model.api.clear() }
        }
    }

    @Test fun contextualHintsSupportBothThemesDismissalAndReplay() {
        org.junit.Assume.assumeTrue(request("v1/client-settings").optBoolean("experienceTraining"))
        val fixture = JSONObject(shell("cat /data/local/tmp/p4-android.json"))
        val context = instrumentation.targetContext
        AccountStore(context).use { it.clear() }
        context.getSharedPreferences("places_intro", 0).edit().putBoolean("seen", true).apply()
        val model = ru.krapiva.app.account.AccountViewModel(context.applicationContext as android.app.Application)
        val theme = mutableStateOf(ru.krapiva.app.designsystem.ThemeMode.LIGHT)
        compose.setContent { KraPivaTheme(mode = theme.value) { ru.krapiva.app.account.AccountApp(model) } }

        fun waitFor(label: String) = compose.waitUntil(20_000) {
            compose.onAllNodesWithText(label).fetchSemanticsNodes().isNotEmpty()
        }
        fun tap(label: String) {
            waitFor(label)
            val target = compose.onNodeWithText(label)
            if (!target.isDisplayed()) target.performScrollTo()
            target.assertIsEnabled().performClick()
        }
        fun settings() = model.navigate(ru.krapiva.app.account.AccountScreen.SETTINGS)
        fun screenshotHint(id: String, dark: Boolean) {
            val palette = if (dark) ru.krapiva.app.designsystem.Dark else ru.krapiva.app.designsystem.Light
            val wanted = palette.secondaryContainer.toArgb()
            val suffix = if (dark) "dark" else "light"
            TestEvidence.screenshot("p12-7-hint-$id-$suffix.png") { frame ->
                (frame.height / 10 until frame.height * 9 / 10 step 4).any { row ->
                    frame.getPixel(frame.width / 2, row) == wanted
                }
            }
        }
        fun checkHint(id: String, hint: String, control: String, open: () -> Unit) {
            compose.runOnIdle { theme.value = ru.krapiva.app.designsystem.ThemeMode.LIGHT; open() }
            if (id == "profile") compose.onAllNodes(hasScrollAction())[0].performScrollToNode(hasText(hint))
            waitFor(hint)
            val card = compose.onNodeWithText(hint)
            if (!card.isDisplayed()) card.performScrollTo()
            card.assertIsDisplayed()
            screenshotHint(id, dark = false)
            compose.runOnIdle { theme.value = ru.krapiva.app.designsystem.ThemeMode.DARK }
            card.assertIsDisplayed()
            screenshotHint(id, dark = true)
            if (id == "profile") compose.onAllNodes(hasScrollAction())[0].performScrollToNode(hasText("Понятно"))
            tap("Понятно")
            compose.waitUntil(10_000) { compose.onAllNodesWithText(hint).fetchSemanticsNodes().isEmpty() }
            if (id == "profile") compose.onAllNodes(hasScrollAction())[0].performScrollToNode(hasText(control))
            waitFor(control)
            val target = compose.onNodeWithText(control)
            if (!target.isDisplayed()) target.performScrollTo()
            target.assertIsDisplayed()
            if (id == "scanner") tap("Назад")
            compose.runOnIdle { model.navigate(ru.krapiva.app.account.AccountScreen.HOME) }
        }

        try {
            compose.waitUntil(20_000) { !model.state.value.busy }
            compose.runOnIdle { model.login(fixture.getString("email"), fixture.getString("password")) }
            compose.waitUntil(20_000) { !model.state.value.busy && model.state.value.profile != null }
            if (runBlocking { model.api.json("v1/me/experience").getBoolean("offerIntro") }) {
                waitFor("Знакомство с KraPiva")
                tap("Пропустить")
                compose.waitUntil(20_000) { !model.state.value.busy &&
                    compose.onAllNodesWithText("Знакомство с KraPiva").fetchSemanticsNodes().isEmpty() }
            }
            compose.runOnIdle(::settings)
            tap("Перезапустить подсказки")
            waitFor("Подсказки снова включены.")

            checkHint("privacy", "Настрой видимость профиля и отдельно выбери, кто видит новые записи дневника.",
                "Видимость профиля и фото", ::settings)
            checkHint("catalog", "Ищи по названию или открой фильтры по стилю и пивоварне.", "Фильтры") {
                model.navigate(ru.krapiva.app.account.AccountScreen.CATALOG)
            }
            instrumentation.uiAutomation.grantRuntimePermission(context.packageName, android.Manifest.permission.CAMERA)
            checkHint("scanner", "Без камеры введи цифры штрихкода в поле ниже.", "Сканер штрихкода", model::openScanner)
            val editorPosition = runBlocking { model.api.json("v1/positions/${fixture.getString("positionId")}") }
            checkHint("editor", "Оценка необязательна. Для незаконченной записи доступна кнопка «Сохранить черновик на устройстве».",
                "Оценка 0,25–5 · пусто = без оценки") { model.openDiary("new", editorPosition) }
            checkHint("collections", "Дай подборке имя, затем добавляй в неё позиции из каталога.",
                "Добавить позиции из каталога") { model.openDiary("COLLECTIONS") }
            checkHint("places", "Выбери город или нажми «Моя геопозиция», чтобы посмотреть ближайшие заведения.", "Фильтры") {
                model.navigate(ru.krapiva.app.account.AccountScreen.VENUES)
            }
            checkHint("profile", "В профиле доступны личная статистика и дневник. Имя и аватар меняются в настройках.", "Редактировать профиль") {
                model.navigate(ru.krapiva.app.account.AccountScreen.PROFILE)
            }
            checkHint("feed", "Фильтры над лентой показывают записи друзей, публикации подписок или оба вида.", "Подписки") {
                model.navigate(ru.krapiva.app.account.AccountScreen.SOCIAL)
            }

            runBlocking {
                if (model.api.json("v1/pets/state").optJSONObject("pet") == null) {
                    model.api.json("v1/pets/adopt", "POST",
                        JSONObject().put("definitionId", "starter_nettle").put("name", "KraPet QA"))
                }
            }
            checkHint("pet-room", "Нажми на питомца в комнате. Одежду можно поменять через гардероб.", "Магазин") {
                model.navigate(ru.krapiva.app.account.AccountScreen.PETS)
            }
            compose.runOnIdle { model.navigate(ru.krapiva.app.account.AccountScreen.PETS) }
            tap("Магазин")
            checkHint("pet-shop", "Выбери категорию магазина. Стоимость и доступность показаны в карточке предмета.", "Лакомства") {}

            val catalogHint = "Ищи по названию или открой фильтры по стилю и пивоварне."
            fun catalog() = model.navigate(ru.krapiva.app.account.AccountScreen.CATALOG)
            compose.runOnIdle(::catalog)
            waitFor("Фильтры")
            compose.onNodeWithText(catalogHint).assertDoesNotExist()
            compose.runOnIdle(::settings)
            tap("Перезапустить подсказки")
            waitFor("Подсказки снова включены.")
            compose.runOnIdle(::catalog)
            waitFor(catalogHint)
            compose.runOnIdle(::settings)
            tap("Пропустить подсказки")
            waitFor("Подсказки скрыты.")
            compose.runOnIdle(::catalog)
            waitFor("Фильтры")
            compose.onNodeWithText(catalogHint).assertDoesNotExist()
        } finally {
            runBlocking { model.api.clear() }
        }
    }

    @Test fun brewerySubscriptionPersistsAndCanBeManaged() {
        fun mark(step: String) = progress.mark("sub_$step")
        val phase = InstrumentationRegistry.getArguments().getString("p1332Subscription")
        val fixture = JSONObject(shell("cat /data/local/tmp/p4-android.json"))
        val store = AccountStore(instrumentation.targetContext)
        val api = AccountApi(store)
        if (phase == "restore") {
            mark("restore")
            assertTrue(runBlocking { api.restore() })
        } else {
            mark("register")
            val account = register("P10.9 Подписки")
            store.clear()
            runBlocking { api.accept(account) }
        }
        mark("position")
        val brewery = runBlocking {
            api.json("v1/positions/${fixture.getString("positionId")}").getString("breweryId")
        }
        val path = "v1/organizations/brewery/$brewery/subscription"
        fun verify(expected: Boolean, updates: Boolean = false) {
            mark("read")
            val response = runBlocking { api.json(path) }
            assertEquals(expected, response.getBoolean("following"))
            if (expected) {
                val prefs = response.getJSONObject("preferences")
                assertTrue(prefs.getBoolean("news"))
                assertTrue(prefs.getBoolean("events"))
                assertEquals(updates, prefs.getBoolean("updates"))
            } else assertTrue(response.isNull("preferences"))
            mark(if (expected) "confirmed" else "removed")
        }
        if (phase == "restore") verify(true)
        var preserveSession = false
        val subscriptions = mutableStateOf(false)
        try {
            compose.setContent {
                KraPivaTheme(mode = if (subscriptions.value) ru.krapiva.app.designsystem.ThemeMode.DARK
                    else ru.krapiva.app.designsystem.ThemeMode.LIGHT) {
                    if (subscriptions.value) ru.krapiva.app.organizations.SubscriptionsScreen(api, {}, {}, {}, {})
                    else Column(Modifier.padding(16.dp)) {
                        ru.krapiva.app.organizations.FollowOrganization(api, ru.krapiva.app.organizations.OrganizationKind.BREWERY, brewery)
                    }
                }
            }
            fun waitFor(text: String) = compose.waitUntil(15_000) {
                compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()
            }
            if (phase == "restore") {
                waitFor("Вы подписаны")
            } else {
                waitFor("Подписаться")
                mark("follow")
                compose.onNodeWithText("Подписаться").performClick()
                waitFor("Вы подписаны")
                verify(true, updates = true)
                mark("dialog")
                TestEvidence.screenshot("p109-brewery-subscription.png")
                compose.onNodeWithText("Настройки уведомлений").performClick()
                compose.onNodeWithContentDescription("Новые позиции").performClick()
                TestEvidence.screenshot("p109-subscription-notifications.png")
                mark("preferences")
                compose.onNodeWithText("Сохранить").performClick()
                compose.waitUntil(15_000) { compose.onAllNodesWithText("Сохранить").fetchSemanticsNodes().isEmpty() }
                verify(true)
                if (phase == "seed") {
                    preserveSession = true
                    return
                }
            }
            mark("list")
            compose.runOnIdle { subscriptions.value = true }
            waitFor("Пивоварни")
            compose.onNodeWithText("Пивоварни").performClick()
            waitFor("Управлять подпиской")
            TestEvidence.screenshot("p109-my-subscriptions-dark.png")
            compose.onNodeWithText("Управлять подпиской").performScrollTo().performClick()
            waitFor("Вы подписаны")
            compose.onNodeWithText("Вы подписаны").performScrollTo().performClick()
            mark("delete")
            compose.onNodeWithText("Отписаться").performClick()
            waitFor("В этой категории пока нет подписок.")
            verify(false)
        } finally {
            if (!preserveSession) runBlocking { api.clear() }
        }
    }
    @Test fun invitationSurvivesRegistrationAndRequiresAnExplicitFriendRequest() {
        val inviter = register("P10.9 Приглашающий")
        val inviterId = inviter.getString("userId")
        val inviterToken = inviter.getString("accessToken")
        privacy(inviterToken, "public")
        val context = instrumentation.targetContext
        val store = AccountStore(context)
        store.clear()
        val links = ProfileQrLinks("")
        val outgoing = links.link(inviterId)
        val chooser = ru.krapiva.app.account.friendInvitationIntent(outgoing)
        @Suppress("DEPRECATION")
        val send = chooser.getParcelableExtra<android.content.Intent>(android.content.Intent.EXTRA_INTENT)!!
        assertEquals(android.content.Intent.ACTION_SEND, send.action)
        assertEquals("text/plain", send.type)
        assertTrue(send.getStringExtra(android.content.Intent.EXTRA_TEXT)!!.endsWith(outgoing))
        val target = mutableStateOf(links.target(outgoing))
        val model = ru.krapiva.app.account.AccountViewModel(context.applicationContext as android.app.Application)
        val email = "p109-${UUID.randomUUID()}@example.invalid"
        val handle = "invite_" + UUID.randomUUID().toString().replace("-", "").take(12)
        try {
            compose.setContent {
                KraPivaTheme {
                    ru.krapiva.app.account.AccountApp(model, profileLink = target.value, consumeProfileLink = { target.value = null })
                }
            }
            // The restored ViewModel can reach WELCOME before AccountContent has
            // observed the pending link. Enter registration through the rendered UI.
            compose.waitUntil(20_000) {
                compose.onAllNodesWithText("Создать аккаунт").fetchSemanticsNodes().isNotEmpty()
            }
            compose.onNodeWithText("Создать аккаунт").performScrollTo().performClick()
            compose.onNodeWithText("E-mail").performTextReplacement(email)
            compose.onNodeWithText("Никнейм").performTextReplacement(handle)
            compose.onNodeWithText("Пароль — от 8 символов").performTextReplacement("P10.9 Synthetic!")
            compose.onNodeWithText("Повторите пароль").performTextReplacement("P10.9 Synthetic!")
            compose.onNode(isToggleable()).performScrollTo().performClick()
            compose.onNodeWithText("Зарегистрироваться").performScrollTo().assertIsEnabled()
                .performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnClick) { assertTrue(it()) }
            compose.waitUntil(25_000) { model.state.value.screen == ru.krapiva.app.account.AccountScreen.VERIFY && !model.state.value.busy }
            val messages = JSONObject(URL("http://10.0.2.2:58025/api/v1/search?query=to:$email").readText()).getJSONArray("messages")
            val mail = JSONObject(URL("http://10.0.2.2:58025/api/v1/message/${messages.getJSONObject(0).getString("ID")}").readText())
            val code = Regex("Код подтверждения: ([0-9]{6})").find(mail.getString("Text"))!!.groupValues[1]
            compose.onNodeWithText("Код из 6 цифр").performTextReplacement(code)
            compose.onNodeWithText("Подтвердить").performScrollTo().assertIsEnabled()
                .performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnClick) { assertTrue(it()) }
            val invitation = compose.onAllNodesWithText("Открыть профиль")
            compose.waitUntil(30_000) {
                !model.state.value.busy && (model.state.value.error != null || target.value == null ||
                    invitation.fetchSemanticsNodes().isNotEmpty() ||
                    compose.onAllNodesWithText("Профиль недоступен.").fetchSemanticsNodes().isNotEmpty())
            }
            assertNull(model.state.value.error)
            assertNotNull("The invitation must wait for an explicit choice", target.value)
            compose.onNodeWithText("Открыть профиль").assertIsDisplayed()
            TestEvidence.screenshot("p109-invitation-after-registration.png")
            assertEquals(0, request("v1/friend-requests", inviterToken).getJSONArray("items").length())
            compose.onNodeWithText("Открыть профиль").performClick()
            compose.waitUntil(20_000) { compose.onAllNodesWithText("Добавить в друзья").fetchSemanticsNodes().isNotEmpty() }
            assertEquals(0, request("v1/friend-requests", inviterToken).getJSONArray("items").length())
        } finally {
            runBlocking { model.api.clear() }
        }
    }
    @Test fun returningFromDiscussionRevalidatesTheSecondFeedPageAndRestoresItsPosition() {
        val fixture = JSONObject(shell("cat /data/local/tmp/p4-android.json"))
        val viewer = register("Синтетический читатель ленты")
        val author = register("Синтетический автор ленты")
        val viewerToken = viewer.getString("accessToken")
        val authorToken = author.getString("accessToken")
        privacy(authorToken, "public")
        val invitation = "v1/friend-requests/${UUID.randomUUID()}"
        request(invitation, viewerToken, "PUT", JSONObject().put("userId", author.getString("userId")))
        request("$invitation/decision", authorToken, "PUT", JSONObject().put("status", "accepted"))
        val records = (1..22).map { number ->
            request("v1/checkins", authorToken, "POST", JSONObject()
                .put("positionId", fixture.getString("positionId"))
                .put("ratingQuarters", JSONObject.NULL)
                .put("body", "Синтетическая запись ленты $number")
                .put("occurredAt", "2026-11-07T12:00:00Z")
                .put("visibility", "friends"))
        }
        val oldest = records.first().getString("id")
        request("v1/social/checkins/$oldest/comments/${UUID.randomUUID()}", viewerToken, "PUT",
            JSONObject().put("body", "Синтетическое обсуждение второй страницы"))

        val store = AccountStore(instrumentation.targetContext)
        store.clear()
        val api = AccountApi(store)
        val model = SocialViewModel(api) { error("Expired session") }
        try {
            runBlocking { api.accept(viewer) }
            compose.setContent {
                KraPivaTheme { SocialApp(api, viewer.getString("userId"), {}, {}, {}, {}, providedModel = model) }
            }
            compose.waitUntil(20_000) { model.state.value.items.size == 20 }
            assertTrue(model.state.value.items.none { it.getString("id") == oldest })
            click("Следующая страница")
            ready(model)
            assertEquals(22, model.state.value.items.size)
            val label = "Обсуждение · 1"
            scrollTo(label)
            val discussion = compose.onNodeWithText(label).performScrollTo().assertIsDisplayed()
            val top = discussion.fetchSemanticsNode().boundsInRoot.top
            discussion.performClick()
            ready(model)
            assertEquals(oldest, model.state.value.data?.getString("id"))
            // UiAutomator's return value depends on a window accessibility event. The
            // destination and restored scroll position verify the in-app Back action.
            androidx.test.uiautomator.UiDevice.getInstance(instrumentation).pressBack()
            compose.waitUntil(20_000) { model.state.value.page == SocialPage.FEED && !model.state.value.busy }
            ready(model)
            assertEquals(22, model.state.value.items.size)
            assertEquals(top, discussion.assertIsDisplayed().fetchSemanticsNode().boundsInRoot.top, 2f)
            TestEvidence.screenshot("p132-feed-second-page-return.png")

            discussion.performClick()
            ready(model)
            val removed = records[1]
            request("v1/checkins/${removed.getString("id")}", authorToken, "DELETE",
                JSONObject().put("version", removed.getInt("version")))
            compose.onNodeWithText("Назад").performClick()
            ready(model)
            assertEquals(21, model.state.value.items.size)
            assertTrue(model.state.value.items.none { it.getString("id") == removed.getString("id") })
        } finally {
            compose.runOnIdle { model.hide() }
            runBlocking { api.clear() }
            store.close()
        }
    }

    @Test fun twoRegisteredAccountsFriendshipFeedPhotosReactionsCommentsPrivacyAndOffline() {
        val fixture = JSONObject(shell("cat /data/local/tmp/p4-android.json"))
        val a = register("P6 Android A");val b = register("P6 Android B")
        val ta = a.getString("accessToken");val tb = b.getString("accessToken")
        privacy(ta,"public");privacy(tb,"public")
        val store = AccountStore(instrumentation.targetContext);store.clear()
        val api = AccountApi(store);runBlocking { api.accept(a) }
        val model = SocialViewModel(api,{ error("Expired session") })
        try {
            var keyboard: androidx.compose.ui.platform.SoftwareKeyboardController? = null
            val tags = mutableStateOf(false)
            compose.setContent {
                keyboard = androidx.compose.ui.platform.LocalSoftwareKeyboardController.current
                KraPivaTheme {
                    if (tags.value) Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        CheckinTagNotifications(api) { }
                    } else SocialApp(api,a.getString("userId"),{},{},{},{},providedModel = model)
                }
            }
            ready(model);compose.onNodeWithText("Лента KraPiva").assertExists()
            compose.onNodeWithTag("social-filters").assertDoesNotExist()
            compose.runOnIdle { model.open(SocialPage.FRIENDS) };ready(model)
            compose.onNodeWithText("Поиск").performScrollTo().performClick();ready(model)
            val field = compose.onNodeWithTag("friend-query")
            field.performTextInput("P")
            ready(model)
            assertTrue(model.state.value.items.isEmpty())
            val started = android.os.SystemClock.elapsedRealtime()
            field.assertIsEnabled().performTextInput("6 Android B")
            val result = hasText("P6 Android B") and hasAnyAncestor(hasTestTag("social-content"))
            compose.waitUntil(20_000) { compose.onAllNodes(result).fetchSemanticsNodes().size == 1 }
            compose.onNode(result).assertIsDisplayed()
            android.util.Log.i("P1332", "Friend result ms=" + (android.os.SystemClock.elapsedRealtime() - started))
            compose.runOnIdle { keyboard?.hide() }
            compose.onNode(result).performScrollTo().assertIsEnabled().performClick()
            ready(model)
            assertEquals(b.getString("userId"), model.state.value.data?.getString("userId"))
            val links = ProfileQrLinks("")
            val target = requireNotNull(links.target(links.link(b.getString("userId"))))
            compose.runOnIdle { model.entry(1, target, SocialPage.PROFILE) }
            ready(model)
            assertEquals(target, model.state.value.data?.getString("userId"))
            assertEquals(0, request("v1/friend-requests", tb).getJSONArray("items").length())
            click("Добавить в друзья");ready(model)
            val pending = request("v1/friend-requests",tb).getJSONArray("items").getJSONObject(0)
            request("v1/friend-requests/${pending.getString("id")}/decision",tb,"PUT",JSONObject().put("status","accepted"))
            compose.onNodeWithContentDescription("Обновить").performClick();ready(model);compose.onNodeWithText("Удалить из друзей").assertExists()
            TestEvidence.screenshot("p6-friend-profile.png")
            val bytes = ByteArrayOutputStream().also { out -> Bitmap.createBitmap(32,24,Bitmap.Config.ARGB_8888).apply { eraseColor(android.graphics.Color.rgb(245,166,35));compress(Bitmap.CompressFormat.PNG,100,out);recycle() } }.toByteArray()
            val c = URL("http://10.0.2.2:53000/v1/media").openConnection() as HttpURLConnection
            val photo = try { c.requestMethod = "POST";c.doOutput = true;c.setRequestProperty("Authorization","Bearer $tb");c.setRequestProperty("Content-Type","image/png");c.outputStream.use { it.write(bytes) };assertEquals(201,c.responseCode);JSONObject(c.inputStream.use { String(it.readBytes()) }).getString("id") }finally{ c.disconnect() }
            val body = JSONObject().put("positionId",fixture.getString("positionId")).put("ratingQuarters",17).put("body","P6 real shared checkin").put("occurredAt","2026-11-07T12:00:00Z").put("visibility","friends").put("mediaIds",JSONArray().put(photo))
            body.put("companionIds", JSONArray().put(a.getString("userId")))
            val checkin = request("v1/checkins",tb,"POST",body)
            body.remove("companionIds")
            compose.runOnIdle { tags.value = true }
            compose.waitUntil(15_000) { compose.onAllNodesWithText("Подтвердить").fetchSemanticsNodes().isNotEmpty() }
            TestEvidence.screenshot("p108-companion-invitation.png")
            compose.onNodeWithText("Подтвердить").performClick()
            compose.waitUntil(15_000) { compose.onAllNodesWithText("Удалить отметку").fetchSemanticsNodes().isNotEmpty() }
            TestEvidence.screenshot("p108-companion-accepted.png")
            compose.runOnIdle { tags.value = false }
            ready(model)
            compose.runOnIdle { model.open(SocialPage.FEED) };ready(model)
            compose.onNodeWithText("P6 real shared checkin").assertExists()
            val slowPhoto = InstrumentationRegistry.getArguments().getString("p132SlowPhoto") == "true"
            val placeholder = if (slowPhoto) {
                val loading = compose.onNodeWithText("Загрузка фото").assertIsDisplayed()
                loading.fetchSemanticsNode().boundsInRoot.also { TestEvidence.screenshot("p132-feed-photo-loading.png") }
            } else null
            val feedPhoto = compose.onNodeWithContentDescription("Фото в ленте")
            compose.waitUntil(15_000) { compose.onAllNodesWithContentDescription("Фото в ленте").fetchSemanticsNodes().isNotEmpty() }
            if (placeholder != null) {
                val loaded = feedPhoto.assertIsDisplayed().fetchSemanticsNode().boundsInRoot
                assertEquals(placeholder.top, loaded.top, 1f)
                assertEquals(placeholder.bottom, loaded.bottom, 1f)
                assertEquals(placeholder.width, loaded.width, 1f)
                TestEvidence.screenshot("p132-feed-photo-loaded.png") { frame ->
                    val pixel = frame.getPixel(loaded.center.x.toInt(), loaded.center.y.toInt())
                    val c = android.graphics.Color.valueOf(pixel)
                    c.red() > 0.88f && c.green() in 0.51f..0.78f && c.blue() < 0.25f
                }
            }
            TestEvidence.screenshot("p6-feed-photo.png")
            val refreshNote = "Synthetic publication from another account"
            val newer = request("v1/checkins", tb, "POST", JSONObject()
                .put("positionId", fixture.getString("positionId"))
                .put("ratingQuarters", JSONObject.NULL)
                .put("body", refreshNote)
                .put("occurredAt", java.time.Instant.now().toString())
                .put("visibility", "friends"))
            compose.onNodeWithText(refreshNote).assertDoesNotExist()
            val feed = compose.onNodeWithTag("social-content")
            feed.performScrollToIndex(0)
            feed.performTouchInput { swipeDown() }
            compose.waitUntil(20_000) {
                model.state.value.items.any { it.getString("id") == newer.getString("id") }
            }
            compose.onNodeWithText(refreshNote).assertIsDisplayed()
            request("v1/checkins/${newer.getString("id")}", tb, "DELETE",
                JSONObject().put("version", newer.getInt("version")))
            feed.performTouchInput { swipeDown() }
            compose.waitUntil(20_000) {
                model.state.value.items.none { it.getString("id") == newer.getString("id") }
            }
            compose.onNodeWithText(refreshNote).assertDoesNotExist()
            val discussion = compose.onNodeWithText("Обсуждение · 0")
            scrollTo("Обсуждение · 0")
            discussion.performScrollTo().assertIsDisplayed().performClick()
            ready(model)
            compose.onNodeWithText("Назад").performClick()
            ready(model)
            assertEquals(SocialPage.FEED, model.state.value.page)
            TestEvidence.screenshot("p132-feed-discussion-return.png")
            discussion.assertIsDisplayed().performClick()
            ready(model)
            shell("svc wifi disable"); shell("svc data disable")
            try {
                compose.waitUntil(20_000) { runCatching { request("health/ready"); false }.getOrDefault(true) }
                click("🍻 Тост")
                compose.waitUntil(20_000) { !model.state.value.busy && model.state.value.error != null }
                assertTrue(model.state.value.error.orEmpty().startsWith("Нет связи"))
                assertNull(model.state.value.data)
            } finally {
                shell("svc data enable"); shell("svc wifi enable")
            }
            awaitConnection()
            compose.onNodeWithContentDescription("Обновить").performClick();ready(model)
            assertTrue(checkNotNull(model.state.value.data).isNull("ownReaction"))
            click("🍻 Тост");ready(model)
            val retried = request("v1/social/checkins/${checkin.getString("id")}", ta)
            assertEquals("toast", retried.getString("ownReaction"))
            assertEquals(1, retried.getInt("reactionCount"))
            click("Выбрать реакцию")
            TestEvidence.screenshot("p109-reaction-picker.png")
            compose.onNodeWithText("🔥 Огонь").performClick();ready(model)
            assertEquals("fire",request("v1/social/checkins/${checkin.getString("id")}",ta).getString("ownReaction"))
            click("Реакции · 1 🔥")
            compose.waitUntil(15_000) { compose.onAllNodesWithText("Реакции на чекин").fetchSemanticsNodes().isNotEmpty() }
            TestEvidence.screenshot("p109-reaction-list.png")
            compose.onNodeWithText("Закрыть").performClick()
            assertEquals(1,request("v1/social/checkins/${checkin.getString("id")}",tb).getInt("likeCount"))
            scrollTo("Ваш комментарий")
            compose.onNodeWithText("Ваш комментарий").performScrollTo().performTextInput("P6 Android comment")
            compose.runOnIdle { keyboard?.hide() }
            click("Отправить комментарий");ready(model)
            assertEquals("P6 Android comment",request("v1/social/checkins/${checkin.getString("id")}/comments",tb).getJSONArray("items").getJSONObject(0).getString("body"))
            scrollTo("P6 Android comment");compose.onNodeWithText("P6 Android comment").assertExists();TestEvidence.screenshot("p6-comments.png")
            click("Удалить комментарий");compose.onNodeWithText("Удалить",useUnmergedTree = true).performClick();ready(model)
            assertEquals(0,request("v1/social/checkins/${checkin.getString("id")}/comments",tb).getJSONArray("items").length())
            click("Выбрать реакцию")
            compose.onNodeWithText("Убрать реакцию").performClick();ready(model)
            assertEquals(0,request("v1/social/checkins/${checkin.getString("id")}",tb).getInt("reactionCount"))
            // Direct privacy change from second account invalidates loaded detail on refresh.
            body.remove("positionId");body.put("version",1).put("visibility","private")
            request("v1/checkins/${checkin.getString("id")}",tb,"PATCH",body)
            compose.onNodeWithContentDescription("Обновить").performClick();compose.waitUntil(20_000) { !model.state.value.busy };assertNotNull(model.state.value.error);assertNull(model.state.value.data);assertTrue(model.state.value.items.isEmpty())
            compose.onNodeWithText("P6 real shared checkin").assertDoesNotExist();TestEvidence.screenshot("p6-private-unavailable.png")
            compose.runOnIdle { model.open(SocialPage.FEED) };ready(model);assertTrue(model.state.value.items.isEmpty())
            // No persistent social or photo cache can reveal the revoked payload.
            assertNull(store.cachedCatalog(a.getString("userId"),"v1/feed?limit=20"));assertNull(store.photo(a.getString("userId"),photo))
            // Incoming accept is also an actual Android action.
            request("v1/friends/${a.getString("userId")}",tb,"DELETE")
            request("v1/friend-requests/${UUID.randomUUID()}",tb,"PUT",JSONObject().put("userId",a.getString("userId")))
            compose.runOnIdle { model.open(SocialPage.FRIENDS) };ready(model)
            compose.onNodeWithText("Заявки").performScrollTo().performClick();ready(model);TestEvidence.screenshot("p6-incoming-request.png")
            click("Принять");ready(model)
            assertTrue(request("v1/users/${a.getString("userId")}/relationship",tb).getBoolean("friends"))
            compose.onNodeWithText("Друзья").performClick();ready(model);click("Удалить из друзей");compose.onNodeWithText("Удалить",useUnmergedTree = true).performClick();ready(model)
            assertFalse(request("v1/users/${a.getString("userId")}/relationship",tb).getBoolean("friends"))
            compose.runOnIdle { model.open(SocialPage.PROFILE,b.getString("userId")) }
            ready(model)
            click("Заблокировать пользователя")
            compose.onNodeWithText("Заблокировать",useUnmergedTree = true).performClick()
            ready(model)
            assertEquals(SocialPage.BLOCKS,model.state.value.page)
            assertEquals(b.getString("userId"),model.state.value.items.single().getString("userId"))
            assertEquals(0,request("v1/users?q=P6%20Android%20A",tb).getJSONArray("items").length())
            click("Разблокировать")
            ready(model)
            assertTrue(model.state.value.items.isEmpty())
            assertEquals(a.getString("userId"),request("v1/users/${a.getString("userId")}",tb).getString("userId"))
            shell("svc wifi disable");shell("svc data disable")
            compose.waitUntil(15_000) { runCatching { request("health/ready");false }.getOrDefault(true) }
            compose.runOnIdle { model.refresh() };compose.waitUntil(25_000) { !model.state.value.busy };assertNotNull(model.state.value.error);assertTrue(model.state.value.items.isEmpty());TestEvidence.screenshot("p6-offline.png")
            shell("svc wifi enable"); shell("svc data enable")
            awaitConnection()
            compose.onNodeWithContentDescription("Обновить").performClick()
            ready(model)
            compose.onNodeWithText("Вы никого не заблокировали").assertExists()
            TestEvidence.screenshot("p132-social-reconnected.png")
        } finally {
            shell("svc wifi enable"); shell("svc data enable")
            try {
                awaitConnection()
            } finally {
                compose.runOnIdle { model.hide() }; runBlocking { api.clear() }; store.close()
            }
        }
    }

    private fun awaitConnection() = compose.waitUntil(30_000) {
        runCatching { request("health/ready"); true }.getOrDefault(false)
    }
}
