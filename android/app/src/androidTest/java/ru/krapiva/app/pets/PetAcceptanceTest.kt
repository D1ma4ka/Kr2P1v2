package ru.krapiva.app.pets

import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Build
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.util.Log
import android.view.WindowInsets
import android.view.WindowInsetsController
import androidx.activity.compose.setContent
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.core.graphics.ColorUtils
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.hapticfeedback.HapticFeedback
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.boundsInParent
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.toSize
import androidx.lifecycle.ViewModelProvider
import androidx.test.platform.app.InstrumentationRegistry
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.MultiFormatWriter
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import androidx.test.filters.SdkSuppress
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import ru.krapiva.app.MainActivity
import ru.krapiva.app.TestEvidence
import ru.krapiva.app.account.AccountViewModel
import ru.krapiva.app.catalog.BarcodeDecoder
import ru.krapiva.app.designsystem.KraPivaTheme
import java.time.Instant
import java.util.UUID

class PetAcceptanceTest {
    @get:Rule val compose = createAndroidComposeRule<MainActivity>()
    private val starters = listOf("Крапивка" to "starter_nettle", "Краник" to "starter_tap",
        "Крышечка" to "starter_cap", "Бутылочка" to "starter_bottle", "Хмель" to "starter_hop")

    private fun tag(value:String) = compose.onNodeWithTag(value)
    private fun text(value:String) = compose.onNodeWithText(value)
    private fun awaitTag(tag:String) = compose.waitUntil(75_000) { compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty() }
    private fun awaitText(text:String) = compose.waitUntil(75_000) { compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty() }
    private fun awaitPet(equipped: Int? = null, itemName: String? = null) = compose.waitUntil(75_000) {
        val pet = hasContentDescription("Питомец")
        val expected = if (equipped == null) pet else pet and SemanticsMatcher("Pet equipment") { node ->
            val description = node.config.getOrNull(SemanticsProperties.StateDescription).orEmpty()
            description.startsWith("Предметов надето: $equipped. ") &&
                (itemName == null || description.contains(itemName))
        }
        compose.onAllNodes(expected).fetchSemanticsNodes().isNotEmpty()
    }
    private fun clickText(value:String) { awaitText(value);reveal(text(value)).performClick() }

    private fun nextStep() {
        awaitTag("pet-next")
        reveal(tag("pet-next")).performClick()
    }

    private fun awaitPreview(id: String) = compose.waitUntil(15_000) {
        compose.onAllNodesWithTag("pet-preview-$id", useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
    }

    private fun reveal(target: SemanticsNodeInteraction): SemanticsNodeInteraction {
        // Compose 1.8.0 performScrollTo reads live layout coordinates on the instrumentation thread.
        repeat(4) {
            val node = target.fetchSemanticsNode()
            val scrolled = compose.runOnUiThread {
                val bounds = Rect(node.positionInRoot, node.size.toSize())
                for (parent in generateSequence(node.parent) { it.parent }) {
                    val action = parent.config.getOrNull(SemanticsActions.ScrollBy)?.action ?: continue
                    val coordinates = parent.layoutInfo.coordinates
                    val viewport = coordinates.boundsInParent().translate(
                        coordinates.parentLayoutCoordinates?.positionInRoot() ?: Offset.Zero
                    )
                    val x = parent.config.getOrNull(SemanticsProperties.HorizontalScrollAxisRange)
                    val y = parent.config.getOrNull(SemanticsProperties.VerticalScrollAxisRange)
                    val dx = if (x == null) 0f else scrollDelta(bounds.left, bounds.right, viewport.left, viewport.right)
                    val dy = if (y == null) 0f else scrollDelta(bounds.top, bounds.bottom, viewport.top, viewport.bottom)
                    if ((dx != 0f || dy != 0f) && action(dx, dy)) return@runOnUiThread true
                }
                false
            }
            if (!scrolled) return target
        }
        return target
    }

    private fun scrollDelta(start: Float, end: Float, visibleStart: Float, visibleEnd: Float): Float = when {
        start < visibleStart && end <= visibleEnd -> start - visibleStart
        end > visibleEnd && start >= visibleStart -> end - visibleEnd
        else -> 0f
    }

    @Test fun personalityReactingToTouchUsesDifferentPhrasesWithoutChangingWallet() {
        val device=InstrumentationRegistry.getInstrumentation()
        org.junit.Assume.assumeTrue(InstrumentationRegistry.getArguments().getString("petExpressionsAcceptance") == "true")
        val data=ParcelFileDescriptor.AutoCloseInputStream(device.uiAutomation.executeShellCommand("cat /data/local/tmp/p4-android.json"))
            .use { JSONObject(String(it.readBytes())) }
        lateinit var model:AccountViewModel
        compose.runOnIdle { model=ViewModelProvider(compose.activity)[AccountViewModel::class.java] }
        compose.waitUntil(20_000) { !model.state.value.busy }
        compose.runOnIdle { model.login(data.getString("email"),data.getString("password")) }
        compose.waitUntil(20_000) { !model.state.value.busy && model.state.value.profile!=null }
        val adopted = runBlocking {
            val state = model.api.json("v1/pets/state")
            if (state.optJSONObject("pet") != null) state else model.api.json("v1/pets/adopt","POST",
                JSONObject().put("definitionId","starter_nettle").put("name","Синтетическая Крапивка"))
        }
        val hapticEvents = mutableListOf<HapticFeedbackType>()
        val hapticRecorder = object : HapticFeedback {
            override fun performHapticFeedback(hapticFeedbackType: HapticFeedbackType) {
                hapticEvents.add(hapticFeedbackType)
            }
        }
        val owner = checkNotNull(model.api.ownerId())
        compose.runOnUiThread {
            compose.activity.setContent {
                KraPivaTheme {
                    CompositionLocalProvider(LocalHapticFeedback provides hapticRecorder) {
                        PetScreen(model.api, owner, expired = { error("Session expired") }) {}
                    }
                }
            }
        }
        awaitTag("pet-phrase")
        compose.runOnIdle { assertTrue(hapticEvents.isEmpty()) }
        clickText("Погладить питомца")
        awaitText("Любопытство")
        compose.runOnIdle { assertEquals(listOf(HapticFeedbackType.ContextClick), hapticEvents) }
        val first = tag("pet-phrase").fetchSemanticsNode().config[SemanticsProperties.Text].joinToString()
        clickText("Погладить питомца")
        compose.waitUntil(10_000) {
            tag("pet-phrase").fetchSemanticsNode().config[SemanticsProperties.Text].joinToString() != first
        }
        compose.runOnIdle { assertEquals(List(2) { HapticFeedbackType.ContextClick }, hapticEvents) }
        reveal(tag("pet-phrase"))
        TestEvidence.screenshot("p12-7-pet-personality.png")
        val after=runBlocking { model.api.json("v1/pets/state") }
        assertEquals(adopted.getInt("balance"),after.getInt("balance"))
        assertEquals(adopted.getJSONArray("inventory").length(),after.getJSONArray("inventory").length())
    }

    @Test fun allFiveExpressivePetsKeepWardrobeAndRoomDuringReactions() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val accounts = ParcelFileDescriptor.AutoCloseInputStream(
            instrumentation.uiAutomation.executeShellCommand("cat /data/local/tmp/p12-pets-fixture.json")
        ).use { org.json.JSONArray(String(it.readBytes())) }
        assertEquals(5, accounts.length())
        lateinit var model: AccountViewModel
        compose.runOnIdle { model = ViewModelProvider(compose.activity)[AccountViewModel::class.java] }
        compose.waitUntil(20_000) { !model.state.value.busy }

        for (index in 0 until accounts.length()) {
            val user = accounts.getJSONObject(index)
            val kind = user.getString("kind")
            compose.runOnIdle { model.login(user.getString("email"), user.getString("password")) }
            compose.waitUntil(30_000) { !model.state.value.busy && model.state.value.profile != null }
            val before = runBlocking {
                val wardrobe = mapOf(
                    "head" to "baseball_cap", "face" to "round_glasses", "wrist" to "field_watch",
                    "torso_base" to "crew_tee", "torso_outer" to if (index % 2 == 0) "linen_shirt" else "hoodie",
                    "legs" to "blue_jeans", "footwear" to "sneakers",
                )
                for ((slot, definition) in wardrobe + ("floor_left" to "green_fern")) {
                    val item = model.api.json("v1/pets/purchase", "POST",
                        JSONObject().put("definitionId", definition).put("requestId", UUID.randomUUID().toString()))
                    val route = if (slot == "floor_left") "decor" else "wear"
                    model.api.json("v1/pets/$route/$slot", "PUT", JSONObject().put("itemId", item.getString("itemId")))
                }
                model.api.json("v1/pets/state")
            }
            assertEquals(kind, before.getJSONObject("pet").getString("definitionId"))
            compose.runOnIdle { model.navigate(ru.krapiva.app.account.AccountScreen.PETS) }
            awaitPet(equipped = 7, itemName = if (index % 2 == 0) "Рубашка" else "Худи")
            reveal(tag("kra-room")).assertIsDisplayed()
            TestEvidence.screenshot("p12-7-$kind-neutral.png")
            clickText("Погладить питомца")
            val expectedMood = mapOf(
                "starter_hop" to "Игривость", "starter_bottle" to "Спокойствие",
                "starter_cap" to "Удивление", "starter_tap" to "Радость", "starter_nettle" to "Любопытство",
            ).getValue(kind)
            awaitText(expectedMood)
            awaitTag("pet-phrase")
            reveal(tag("kra-room")).assertIsDisplayed()
            TestEvidence.screenshot("p12-7-$kind-reaction.png")
            val after = runBlocking { model.api.json("v1/pets/state") }
            for (field in listOf("balance", "inventory", "equipped", "decor")) {
                assertEquals("$kind $field", before.get(field).toString(), after.get(field).toString())
            }
            compose.runOnIdle { model.logout() }
            compose.waitUntil(30_000) { !model.state.value.busy && model.state.value.profile == null }
        }
    }

    @Test fun realRoomCatalogWalletAndPartnerReward() {
        val device=InstrumentationRegistry.getInstrumentation()
        val data=ParcelFileDescriptor.AutoCloseInputStream(device.uiAutomation.executeShellCommand("cat /data/local/tmp/p10-fixture.json"))
            .use { JSONObject(String(it.readBytes())) }
        lateinit var model:AccountViewModel
        compose.runOnIdle { model=ViewModelProvider(compose.activity)[AccountViewModel::class.java] }
        compose.waitUntil(75_000) { !model.state.value.busy }
        compose.runOnIdle { model.login(data.getString("email"),data.getString("password")) }
        compose.waitUntil(75_000) { !model.state.value.busy && model.state.value.profile!=null }
        awaitTag("nav-HOME")
        val api=model.api
        fun state()=runBlocking { api.json("v1/pets/state") }
        if(InstrumentationRegistry.getArguments().getString("resume")=="true") {
            assertEquals(2,state().getInt("balance"))
            tag("nav-PETS").performClick()
        } else {
            assertFalse(state().has("pet") && !state().isNull("pet"))

            tag("nav-PETS").performClick()
            awaitText("Твой новый компаньон")
            nextStep()
            for((name,id) in starters) {
                reveal(text(name)).performClick()
                awaitPreview(id)
                TestEvidence.screenshot("p10-$id.png")
            }
            nextStep()
            reveal(tag("pet-name")).performTextInput("Финик")
            nextStep()
            awaitText("Знакомство с KrapiCoin")
            reveal(tag("pet-adopt")).performClick()
            awaitTag("kra-room")
            awaitText("Финик")
            assertEquals(0,state().getInt("balance"))
            TestEvidence.screenshot("p10-kra-room.png")

            val key=UUID.randomUUID().toString()
            val entry=JSONObject().put("positionId",data.getString("position")).put("ratingQuarters",JSONObject.NULL)
                .put("body","P10 local QA").put("occurredAt",Instant.now().toString()).put("visibility","private")
            runBlocking {
                val first=api.json("v1/checkins","POST",entry,requestId=key)
                assertEquals(first.getString("id"),api.json("v1/checkins","POST",entry,requestId=key).getString("id"))
            }
            tag("nav-HOME").performClick()
            tag("nav-PETS").performClick()
        }
        compose.waitUntil(75_000) { compose.onAllNodesWithText("2 KC",substring=true).fetchSemanticsNodes().isNotEmpty() }
        assertEquals(2,state().getInt("balance"))
        compose.onNodeWithContentDescription("Открыть информацию о KrapiCoin").performClick()
        awaitText("История KrapiCoin")
        awaitText("Публикация чекина · 2 KC")
        clickText("В комнату")
        clickText("Магазин")
        awaitTag("pet-item-burger")
        TestEvidence.screenshot("p10-kra-shop.png")
        reveal(tag("pet-item-burger")).performClick()
        val buy="Купить за 1 KC"
        awaitText(buy)
        reveal(text(buy))
        TestEvidence.screenshot("p10-purchase.png")
        reveal(tag("pet-buy")).performClick()
        awaitText("Куплено · 1")
        clickText("В комнату")
        awaitText("Комната")
        awaitTag("pet-gesture-purchase")
        assertEquals(1,state().getInt("balance"))
        reveal(compose.onNodeWithContentDescription("Лакомства")).performClick()
        awaitTag("pet-item-burger")
        TestEvidence.screenshot("p10-tasting-table.png")
        reveal(tag("pet-item-burger")).performClick()
        clickText("Угостить")
        awaitText("Комната")
        awaitTag("pet-gesture-eat")
        assertEquals(0,state().getJSONArray("inventory").length())

        reveal(compose.onNodeWithContentDescription("Открыть шкаф")).performClick()
        awaitText("Гардероб")
        TestEvidence.screenshot("p10-wardrobe.png")
        clickText("В комнату")
        val event=compose.onNodeWithTag("pet-page-EVENTS")
        reveal(event).performClick()
        awaitText("Код события")
        reveal(text("Код события")).performTextInput(data.getString("qr"))
        clickText("Получить награду")
        awaitText("Комната")
        awaitTag("pet-gesture-celebrate")
        val reward=state().getJSONArray("inventory").getJSONObject(0)
        assertEquals("partner_badge",reward.getString("definitionId"))
        val replay=runBlocking { api.json("v1/pets/redeem","POST",JSONObject().put("code",data.getString("qr"))) }
        assertEquals(reward.getString("id"),replay.getString("itemId"))
        assertEquals(1,state().getJSONArray("inventory").length())
        tag("pet-page-COLLECTION").performTouchInput { click(center) }
        awaitText("Коллекция")
        awaitText("Тестовый сувенир клуба")
        clickText("В комнату")
        reveal(event).performClick()
        awaitText("Код события")
        reveal(text("Код события")).performTextInput(data.getString("qr"))
        clickText("Получить награду")
        awaitText("Эта награда уже в коллекции")
        assertEquals(reward.getString("id"),state().getJSONArray("inventory").getJSONObject(0).getString("id"))
        compose.activityRule.scenario.recreate()
        awaitTag("nav-PETS")
        tag("nav-PETS").performClick()
        awaitTag("kra-room")
        awaitText("Финик")
        awaitPet()
        TestEvidence.screenshot("p10-room-light.png")
        compose.runOnIdle { model.navigate(ru.krapiva.app.account.AccountScreen.SETTINGS) }
        clickText("Тёмная")
        tag("nav-PETS").performClick()
        awaitTag("kra-room")
        awaitPet()
        TestEvidence.screenshot("p10-room-dark.png")
        compose.runOnIdle { model.navigate(ru.krapiva.app.account.AccountScreen.SETTINGS) }
        clickText("Светлая")
    }

    private fun shopFixture(matrix: Boolean = false): Pair<AccountViewModel, JSONObject> {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val fixture = ParcelFileDescriptor.AutoCloseInputStream(
            instrumentation.uiAutomation.executeShellCommand("cat /data/local/tmp/p10-fixture.json"),
        ).use { JSONObject(String(it.readBytes())) }
        lateinit var model: AccountViewModel
        compose.runOnIdle { model=ViewModelProvider(compose.activity)[AccountViewModel::class.java] }
        compose.waitUntil(75_000) { !model.state.value.busy }
        val account = if (matrix) fixture.getJSONObject("matrixAccount") else fixture
        compose.runOnIdle { model.login(account.getString("email"),account.getString("password")) }
        compose.waitUntil(75_000) { !model.state.value.busy && model.state.value.profile!=null }
        awaitTag("nav-PETS")
        return model to fixture
    }

    @Test fun p106ShopWardrobeAndCollectibles() {
        val (model, fixture) = shopFixture()
        fun state() = runBlocking { model.api.json("v1/pets/state") }
        fun enter(section: String) {
            awaitTag("pet-page-$section")
            reveal(tag("pet-page-$section")).performClick()
        }
        fun card(id: String) {
            awaitTag("pet-item-$id")
            reveal(tag("pet-item-$id")).performClick()
        }
        fun action(name: String) {
            compose.waitUntil(15_000) {
                compose.onAllNodes(hasTestTag(name) and isEnabled()).fetchSemanticsNodes().isNotEmpty()
            }
            reveal(tag(name)).assertIsDisplayed().assertIsEnabled().performSemanticsAction(SemanticsActions.OnClick)
        }
        fun redeem() {
            awaitTag("pet-reward-code")
            reveal(tag("pet-reward-code")).performTextReplacement(fixture.getString("qr"))
            action("pet-redeem")
        }
        tag("nav-PETS").performClick()
        awaitTag("kra-room")
        assertEquals(23,state().getInt("balance"))

        enter("SHOP")
        awaitTag("pet-item-burger")
        TestEvidence.screenshot("p106-shop-food.png")
        card("burger")
        action("pet-buy")
        awaitText("Куплено · 1")
        assertEquals(22,state().getInt("balance"))
        clickText("В комнату")
        enter("FOOD")
        awaitTag("pet-shop-tab")
        tag("pet-shop-tab").performClick()
        awaitTag("pet-item-fries")
        tag("pet-item-crew_tee").assertDoesNotExist()
        clickText("Мои лакомства")
        card("burger")
        clickText("Угостить")
        awaitTag("kra-room")
        assertEquals(0,state().getJSONArray("inventory").length())

        enter("WARDROBE")
        awaitText("Мои вещи")
        tag("pet-shop-tab").performClick()
        awaitTag("pet-item-crew_tee")
        tag("pet-item-burger").assertDoesNotExist()
        card("crew_tee")
        reveal(tag("pet-buy"))
        TestEvidence.screenshot("p106-shop-fitting.png")
        action("pet-buy")
        awaitText("Куплено")
        clickText("Мои вещи")
        card("crew_tee")
        action("pet-equip")
        awaitText("Надето")
        reveal(text("Снять"))
        TestEvidence.screenshot("p106-wardrobe-equipped.png")
        val shirt = state().getJSONObject("equipped").getString("torso_base")
        clickText("В комнату")
        awaitPet(equipped=1,itemName="Футболка")
        reveal(tag("kra-room")).assertIsDisplayed()
        TestEvidence.screenshot("p106-room-equipped.png")
        compose.activityRule.scenario.recreate()
        awaitTag("nav-PETS")
        tag("nav-PETS").performClick()
        awaitPet(equipped=1,itemName="Футболка")
        assertEquals(shirt,state().getJSONObject("equipped").getString("torso_base"))
        enter("WARDROBE")
        card("crew_tee")
        clickText("Снять")
        compose.waitUntil(75_000) {
            compose.onAllNodesWithText("Снять").fetchSemanticsNodes().isEmpty()
        }
        assertEquals(0,state().getJSONObject("equipped").length())
        tag("pet-shop-tab").performClick()
        card("hoodie")
        awaitText("Недостаточно монет")
        tag("pet-buy").assertIsNotEnabled()

        clickText("В комнату")
        enter("DECOR")
        tag("pet-shop-tab").performClick()
        awaitTag("pet-item-green_fern")
        tag("pet-item-burger").assertDoesNotExist()
        card("green_fern")
        action("pet-buy")
        awaitText("Куплено")
        clickText("Мой декор")
        card("green_fern")
        action("pet-place")
        awaitText("Размещено")
        assertTrue(state().getJSONObject("decor").has("floor_left"))

        clickText("В комнату")
        awaitTag("kra-room")
        compose.waitUntil(15_000) {
            val room = tag("kra-room").fetchSemanticsNode()
            room.config.getOrNull(SemanticsProperties.StateDescription)?.startsWith("Интерьер: ") == true
        }
        reveal(tag("kra-room")).assertIsDisplayed()
        TestEvidence.screenshot("p106-room-decorated.png")
        enter("EVENTS")
        redeem()
        compose.waitUntil(15_000) {
            compose.onAllNodesWithTag("kra-room").fetchSemanticsNodes().isNotEmpty() ||
                compose.onAllNodesWithTag("pet-error").fetchSemanticsNodes().isNotEmpty()
        }
        tag("pet-error").assertDoesNotExist()
        awaitTag("kra-room")
        enter("COLLECTION")
        card("partner_badge")
        action("pet-place")
        compose.waitUntil(15_000) {
            compose.onAllNodesWithText("На полке").fetchSemanticsNodes().isNotEmpty() ||
                compose.onAllNodesWithTag("pet-error").fetchSemanticsNodes().isNotEmpty()
        }
        tag("pet-error").assertDoesNotExist()
        awaitText("На полке")
        reveal(text("Снять"))
        TestEvidence.screenshot("p106-collection.png")
        val reward = state().getJSONObject("decor").getString("shelf_slot_01")
        clickText("В комнату")
        enter("EVENTS")
        redeem()
        awaitText("Эта награда уже в коллекции")
        assertEquals(reward,state().getJSONObject("decor").getString("shelf_slot_01"))
        assertEquals(1,state().getJSONArray("inventory").objects().count { it.getString("source")=="partner" })
    }

    @Test fun renderP106WardrobeMatrixOnAndroidCanvas() {
        val (model, _) = shopFixture(matrix=true)
        val assets = InstrumentationRegistry.getInstrumentation().targetContext.assets
        val indexed = runBlocking { model.api.json("v1/pets/catalog").getJSONArray("items").objects() }
            .associateBy { it.getString("id") }
        val tee="crew_tee"
        val hoodie="hoodie"
        val shirt="linen_shirt"
        val jeans="blue_jeans"
        val hat="baseball_cap"
        val glasses="round_glasses"
        val watch="field_watch"
        val shoes="sneakers"
        val rows = listOf(
            "Без одежды" to emptyList(),
            "Футболка" to listOf(tee),
            "Худи" to listOf(hoodie),
            "Рубашка" to listOf(shirt),
            "Джинсы" to listOf(jeans),
            "Кепка" to listOf(hat),
            "Очки" to listOf(glasses),
            "Часы" to listOf(watch),
            "Кроссовки" to listOf(shoes),
            "Комплект с худи" to listOf(tee,hoodie,jeans,hat,glasses,watch,shoes),
            "Комплект с рубашкой" to listOf(tee,shirt,jeans,hat,glasses,watch,shoes),
        )
        val cell = 198
        val side = 190
        val top = 105
        val bitmap = Bitmap.createBitmap(side+starters.size*cell+12,top+rows.size*cell+12,Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val paint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG)
        val cache = mutableMapOf<String,Bitmap>()
        fun label(value: String, x: Float, y: Float, size: Float) {
            paint.color = 0xff282a24.toInt()
            paint.textSize = size
            canvas.drawText(value,x,y,paint)
        }
        try {
            bitmap.eraseColor(0xffeee8d9.toInt())
            label("KraPiva · P10.6", 18f, 37f, 30f)
            label("Посадка базовых предметов гардероба", 18f, 68f, 20f)
            for ((column, starter) in starters.withIndex()) {
                val rig = runBlocking { PetRig.load(assets,starter.second,full=true) }
                val left = side+column*cell
                label(starter.first,left+9f,96f,20f)
                for ((row, entry) in rows.withIndex()) {
                    val y=top+row*cell
                    if (column==0) label(entry.first,18f,y+cell/2f,16f)
                    paint.color = if (row % 2 == 0) 0xfffaf6e8.toInt() else 0xffe3e8d6.toInt()
                    canvas.drawRoundRect(left+2f,y+2f,left+cell-2f,y+cell-2f,13f,13f,paint)
                    val fits = entry.second.flatMap { id ->
                        val item = indexed.getValue(id)
                        val specs = item.wearSpecs(rig,item.strings("slots").single())
                        assertTrue("$id must display on ${rig.id}",specs.isNotEmpty())
                        specs.map { spec ->
                            val part = cache.getOrPut(spec.hash) {
                                val bytes=runBlocking { model.api.bytes("v1/pets/art/${spec.hash}") }
                                checkNotNull(android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.size))
                            }
                            PetFit(spec.anchor,part,spec.render)
                        }
                    }
                    val scale = (cell-14f) / rig.width
                    canvas.save()
                    canvas.translate(left+7f,y+7f)
                    canvas.scale(scale,scale)
                    rig.renderer(fits)(canvas,"",0f)
                    canvas.restore()
                }
            }
            TestEvidence.saveBitmap("p106-wardrobe-matrix.png",bitmap)
        } finally {
            cache.values.forEach { it.recycle() }
            bitmap.recycle()
        }
    }

    @Test fun eachApprovedStarterCanBeAdopted() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val fixture = ParcelFileDescriptor.AutoCloseInputStream(
            instrumentation.uiAutomation.executeShellCommand("cat /data/local/tmp/p10-fixture.json")
        ).use { JSONObject(String(it.readBytes())) }
        val accounts = fixture.getJSONArray("starterAccounts")
        assertEquals(starters.size, accounts.length())
        lateinit var model: AccountViewModel
        compose.runOnIdle { model = ViewModelProvider(compose.activity)[AccountViewModel::class.java] }
        compose.waitUntil(75_000) { !model.state.value.busy }
        for ((index, starter) in starters.withIndex()) {
            val (label, id) = starter
            val account = accounts.getJSONObject(index)
            val name = "Питомец QA ${index + 1}"
            compose.runOnIdle { model.login(account.getString("email"), account.getString("password")) }
            compose.waitUntil(75_000) { !model.state.value.busy && model.state.value.profile != null }
            awaitTag("nav-HOME")
            tag("kra-room").assertDoesNotExist()
            tag("nav-PETS").performClick()
            awaitText("Твой новый компаньон")
            nextStep()
            clickText(label)
            awaitPreview(id)
            nextStep()
            reveal(tag("pet-name")).performTextInput(name)
            nextStep()
            awaitText("Знакомство с KrapiCoin")
            reveal(tag("pet-adopt")).performClick()
            awaitTag("kra-room")
            awaitText(name)
            awaitPet()
            val pet = runBlocking { model.api.json("v1/pets/state").getJSONObject("pet") }
            assertEquals(id, pet.getString("definitionId"))
            assertEquals(name, pet.getString("name"))
            if (index == 0) {
                val path = "v1/me/wishlist/" + fixture.getString("position")
                runBlocking {
                    repeat(2) { model.api.json(path, "PUT") }
                    assertEquals(2, model.api.json("v1/pets/state").getInt("balance"))
                }
                tag("nav-HOME").performClick()
                awaitTag("home-settings")
                tag("home-settings").performClick()
                clickText("Знакомство с питомцем")
                awaitText("Твой новый компаньон")
                nextStep()
                clickText("Крышечка")
                nextStep()
                reveal(tag("pet-name")).performTextReplacement("Другое имя")
                nextStep()
                reveal(tag("pet-adopt")).performClick()
                awaitTag("kra-room")
                awaitText(name)
                val restored = runBlocking { model.api.json("v1/pets/state") }
                assertEquals(pet.getString("id"), restored.getJSONObject("pet").getString("id"))
                assertEquals(2, restored.getInt("balance"))
            }
            TestEvidence.screenshot("p10-adopted-$id.png")
            compose.runOnIdle { model.logout() }
            compose.waitUntil(75_000) { !model.state.value.busy && model.state.value.profile == null }
        }
    }

    @Test fun reinstalledClientRestoresConfirmedPetAndWallet() {
        val device = InstrumentationRegistry.getInstrumentation()
        val fixture = ParcelFileDescriptor.AutoCloseInputStream(
            device.uiAutomation.executeShellCommand("cat /data/local/tmp/p10-fixture.json")
        ).use { JSONObject(String(it.readBytes())) }
        val account = fixture.getJSONArray("starterAccounts").getJSONObject(0)
        val model = compose.runOnIdle { ViewModelProvider(compose.activity)[AccountViewModel::class.java] }
        compose.waitUntil(30_000) { !model.state.value.busy }
        assertNull(model.state.value.profile)
        compose.runOnIdle { model.login(account.getString("email"), account.getString("password")) }
        awaitTag("nav-PETS")
        tag("nav-PETS").performClick()
        awaitTag("kra-room")
        awaitText("Питомец QA 1")
        compose.onNodeWithTag("pet-balance", useUnmergedTree = true).assertTextContains("2 KC", substring = true)
        text("Твой новый компаньон").assertDoesNotExist()
    }

    @Test fun redesignedRoomsShowAllFivePetsInBothThemes() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val accounts = ParcelFileDescriptor.AutoCloseInputStream(
            instrumentation.uiAutomation.executeShellCommand("cat /data/local/tmp/p10-fixture.json")
        ).use { JSONObject(String(it.readBytes())).getJSONArray("starterAccounts") }
        val model = compose.runOnIdle { ViewModelProvider(compose.activity)[AccountViewModel::class.java] }
        compose.waitUntil(75_000) { !model.state.value.busy }
        val config = compose.runOnIdle { compose.activity.resources.configuration }
        assertTrue("Expected the wider portrait viewport", config.screenWidthDp >= 400 && config.screenHeightDp > config.screenWidthDp)

        for ((index, starter) in starters.withIndex()) {
            val (_, id) = starter
            val account = accounts.getJSONObject(index)
            compose.runOnIdle { model.login(account.getString("email"), account.getString("password")) }
            compose.waitUntil(75_000) { !model.state.value.busy && model.state.value.profile != null }
            val pet = runBlocking {
                val existing = model.api.json("v1/pets/state").optJSONObject("pet")
                if (existing != null) {
                    existing
                } else {
                    val payload = JSONObject().put("definitionId", id).put("name", "Питомец QA ${index + 1}")
                    model.api.json("v1/pets/adopt", "POST", payload)
                    model.api.json("v1/pets/state").getJSONObject("pet")
                }
            }
            assertEquals(id, pet.getString("definitionId"))

            for ((theme, suffix) in listOf("Светлая" to "light", "Тёмная" to "dark")) {
                compose.runOnIdle { model.navigate(ru.krapiva.app.account.AccountScreen.SETTINGS) }
                clickText(theme)
                awaitTag("nav-PETS")
                tag("nav-PETS").performClick()
                awaitTag("kra-room")
                awaitText(pet.getString("name"))
                awaitPet()
                assertRoomTargets()
                TestEvidence.screenshot("p105-$id-$suffix.png")
            }

            if (index == 0) {
                val petTarget = compose.onNodeWithContentDescription("Питомец")
                petTarget.performTouchInput { click(center) }
                awaitTag("pet-gesture-react")
                petTarget.performTouchInput { click(center) }
                awaitTag("pet-gesture-alternate")
                sampleRoomPerformance()
            }
            compose.runOnIdle { model.logout() }
            compose.waitUntil(75_000) { !model.state.value.busy && model.state.value.profile == null }
        }
    }

    @Test fun redesignedRoomTargetsWorkInLandscape() {
        compose.activityRule.scenario.onActivity {
            it.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
        }
        compose.waitUntil(20_000) {
            compose.activity.resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE
        }
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val account = ParcelFileDescriptor.AutoCloseInputStream(
            instrumentation.uiAutomation.executeShellCommand("cat /data/local/tmp/p10-fixture.json")
        ).use { JSONObject(String(it.readBytes())).getJSONArray("starterAccounts").getJSONObject(0) }
        val model = compose.runOnIdle { ViewModelProvider(compose.activity)[AccountViewModel::class.java] }
        compose.waitUntil(75_000) { !model.state.value.busy }
        compose.runOnIdle { model.login(account.getString("email"), account.getString("password")) }
        compose.waitUntil(75_000) { !model.state.value.busy && model.state.value.profile != null }
        val config = compose.runOnIdle { compose.activity.resources.configuration }
        assertTrue("Expected a landscape viewport", config.screenWidthDp > config.screenHeightDp)
        awaitTag("nav-PETS")
        tag("nav-PETS").performClick()
        awaitTag("kra-room")
        awaitPet()
        TestEvidence.screenshot("p105-landscape.png")
        assertRoomTargets()

        val sections = listOf("WARDROBE" to "Гардероб", "FOOD" to "Лакомства",
            "COLLECTION" to "Коллекция", "DECOR" to "Интерьер", "WALLET" to "История KrapiCoin")
        for ((target, title) in sections) {
            reveal(tag("pet-page-$target")).performTouchInput { click(center) }
            awaitText(title)
            clickText("В комнату")
            awaitTag("kra-room")
        }
    }

    private fun assertRoomTargets() {
        val scene = tag("kra-room").fetchSemanticsNode()
        val sceneBounds = compose.runOnUiThread { Rect(scene.positionInRoot, scene.size.toSize()) }
        val visible = compose.runOnUiThread { scene.boundsInRoot }
        assertTrue("The scene must fit the visible viewport (scene $sceneBounds, visible $visible)",
            visible.width >= sceneBounds.width - 1f && visible.height >= sceneBounds.height - 1f)
        assertTrue("Room keeps the art aspect ratio",
            kotlin.math.abs(scene.size.width / scene.size.height.toFloat() - RoomWidth / RoomHeight) < .01f)
        val minTarget = with(compose.density) { 48.dp.roundToPx() }
        val targets = listOf("WARDROBE" to "Открыть шкаф", "FOOD" to "Лакомства",
            "COLLECTION" to "Коллекция наград", "DECOR" to "Настроить интерьер")
        for ((route, label) in targets) {
            val node = tag("pet-page-$route").assertHasClickAction().assertContentDescriptionEquals(label).fetchSemanticsNode()
            val bounds = compose.runOnUiThread { node.boundsInRoot }
            assertTrue("$route must fit inside the artwork", bounds.left >= sceneBounds.left &&
                bounds.top >= sceneBounds.top && bounds.right <= sceneBounds.right && bounds.bottom <= sceneBounds.bottom &&
                bounds.width >= node.size.width - 1f && bounds.height >= node.size.height - 1f)
            assertTrue("$route must have a 48 dp touch area", node.size.width >= minTarget && node.size.height >= minTarget)
        }
        tag("pet-page-WALLET").assertHasClickAction().assertContentDescriptionEquals("Открыть информацию о KrapiCoin")
    }

    private fun sampleRoomPerformance() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val app = instrumentation.targetContext.packageName
        fun shell(command: String) = ParcelFileDescriptor.AutoCloseInputStream(
            instrumentation.uiAutomation.executeShellCommand(command)
        ).use { String(it.readBytes()) }
        compose.mainClock.autoAdvance = false
        val sampledFor = try {
            shell("dumpsys gfxinfo $app reset")
            val start = SystemClock.elapsedRealtime()
            repeat(180) {
                compose.mainClock.advanceTimeByFrame()
                SystemClock.sleep(16)
            }
            SystemClock.elapsedRealtime() - start
        } finally {
            compose.mainClock.autoAdvance = true
        }
        val frameLabels = listOf("Total frames rendered", "Janky frames", "50th percentile", "95th percentile")
        val timings = shell("dumpsys gfxinfo $app").lineSequence()
            .map(String::trim).filter { line -> frameLabels.any { line.startsWith(it) } }.joinToString(" | ")
        assertTrue("Animation must submit frames", timings.contains(Regex("Total frames rendered: [1-9]")))
        val pss = shell("dumpsys meminfo $app").lineSequence().map(String::trim)
            .firstOrNull { it.startsWith("TOTAL PSS:") }
        Log.i("KraPetPerf", "P10.5 room ${sampledFor} ms | $timings | ${pss.orEmpty()}")
    }

    @Test fun fittedRoomsShowRealWardrobeAndDecorInBothThemes() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val fixture = ParcelFileDescriptor.AutoCloseInputStream(
            instrumentation.uiAutomation.executeShellCommand("cat /data/local/tmp/p10-fixture.json")
        ).use { JSONObject(String(it.readBytes())) }
        val accounts = fixture.getJSONArray("starterAccounts")
        val light = mapOf(
            "head" to "baseball_cap", "face" to "round_glasses", "wrist" to "field_watch",
            "torso_base" to "crew_tee", "torso_outer" to "linen_shirt",
            "legs" to "blue_jeans", "footwear" to "sneakers",
        )
        val dark = light + ("torso_outer" to "hoodie")
        val decor = mapOf(
            "shelf_slot_01" to "vinyl_player", "wall_right" to "neon_leaf",
            "wall_left" to "leaf_poster", "floor_left" to "green_fern",
        )
        lateinit var model: AccountViewModel
        compose.runOnIdle { model = ViewModelProvider(compose.activity)[AccountViewModel::class.java] }
        compose.waitUntil(75_000) { !model.state.value.busy }

        fun theme(label: String) {
            compose.runOnIdle { model.navigate(ru.krapiva.app.account.AccountScreen.SETTINGS) }
            clickText(label)
            tag("nav-PETS").performClick()
        }
        fun arrange(kind: String, items: Map<String, String>) = runBlocking {
            val owned = model.api.json("v1/pets/state").getJSONArray("inventory").objects()
                .associateBy { it.getString("definitionId") }
            for ((slot, item) in items) {
                val purchased = owned[item] ?: model.api.json(
                    "v1/pets/purchase", "POST",
                    JSONObject().put("definitionId", item).put("requestId", UUID.randomUUID().toString()),
                )
                model.api.json(
                    "v1/pets/$kind/$slot", "PUT", JSONObject().put("itemId", purchased.getString("itemId")),
                )
            }
        }
        fun roomReady(itemName: String) {
            awaitPet(equipped = light.size, itemName = itemName)
            compose.waitUntil(15_000) {
                tag("kra-room").fetchSemanticsNode().config.getOrNull(SemanticsProperties.StateDescription)
                    ?.removePrefix("Интерьер: ")?.split(", ")?.size == decor.size
            }
        }

        for ((index, starter) in starters.withIndex()) {
            val id = starter.second
            val account = accounts.getJSONObject(index)
            compose.runOnIdle { model.login(account.getString("email"), account.getString("password")) }
            compose.waitUntil(75_000) { !model.state.value.busy && model.state.value.profile != null }
            awaitTag("nav-HOME")
            val pet = runBlocking { model.api.json("v1/pets/state").getJSONObject("pet") }
            assertEquals(id, pet.getString("definitionId"))
            arrange("wear", light)
            if (id == "starter_hop") {
                val badge = runBlocking {
                    model.api.json("v1/pets/redeem", "POST", JSONObject().put("code", fixture.getString("qr")))
                }
                runBlocking {
                    model.api.json("v1/pets/decor/shelf_slot_03", "PUT", JSONObject().put("itemId", badge.getString("itemId")))
                }
            }
            arrange("decor", if (id == "starter_hop") decor - "wall_left" else decor)
            theme("Светлая")
            roomReady("Рубашка")
            TestEvidence.screenshot("p10-bar-$id-light.png")

            tag("nav-HOME").performClick()
            arrange("wear", dark)
            theme("Тёмная")
            roomReady("Худи")
            TestEvidence.screenshot("p10-bar-$id-dark.png")

            if (id == "starter_hop") {
                compose.onNodeWithContentDescription("Открыть шкаф").performClick()
                awaitText("Гардероб")
                awaitTag("pet-showcase")
                TestEvidence.screenshot("p10-bar-wardrobe.png")
                reveal(tag("pet-item-hoodie")).assertIsDisplayed()
                TestEvidence.screenshot("p10-bar-wardrobe-items.png")
                reveal(tag("pet-shop-tab")).performClick()
                awaitTag("pet-item-linen_shirt")
                TestEvidence.screenshot("p10-bar-shop.png")
                reveal(tag("pet-item-linen_shirt")).performClick()
                awaitText("Куплено")
                TestEvidence.screenshot("p10-bar-shop-fitting.png")
                theme("Светлая")
            }
            compose.runOnIdle { model.logout() }
            compose.waitUntil(75_000) { !model.state.value.busy && model.state.value.profile == null }
        }
    }

    @Test fun renderKraPetFramesOnAndroidCanvas() {
        val assets = InstrumentationRegistry.getInstrumentation().targetContext.assets
        for ((_, id) in starters) {
            val start = System.nanoTime()
            val rig = runBlocking { PetRig.load(assets, id, full = true) }
            val loadMillis = (System.nanoTime() - start) / 1_000_000
            val draw = rig.renderer(emptyList())
            val bitmap = Bitmap.createBitmap(184, 208, Bitmap.Config.ARGB_8888)
            try {
                val canvas = Canvas(bitmap)
                val scale = bitmap.width * .89f / rig.width
                canvas.translate((bitmap.width - rig.width * scale) / 2, (bitmap.height - rig.height * scale) / 2)
                canvas.scale(scale, scale)
                fun frame(elapsed: Float, clip: String = "eat") {
                    bitmap.eraseColor(android.graphics.Color.TRANSPARENT)
                    draw(canvas, clip, elapsed)
                }
                fun pixels() = IntArray(bitmap.width * bitmap.height).also {
                    bitmap.getPixels(it, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height)
                }
                frame(0f)
                val first = pixels()
                assertTrue(first.any { it ushr 24 != 0 })
                frame(rig.transitionDuration("sit"), "sit")
                assertTrue("Meal starts in the settled seat for $id", first.contentEquals(pixels()))
                frame(950f, "sit")
                assertFalse("Seated blink must change the rendered frame for $id", first.contentEquals(pixels()))
                frame(1600f)
                assertFalse(first.contentEquals(pixels()))
                frame(0f, "gift")
                val beforeGift = pixels()
                frame(590f, "gift")
                assertFalse("Gift animation must change the rendered frame for $id", beforeGift.contentEquals(pixels()))
                repeat(20) { frame(it * 93f) }
                val samples = LongArray(120) { index ->
                    val before = System.nanoTime()
                    frame(index * 43f % rig.duration("eat"))
                    (System.nanoTime() - before) / 1_000
                }.sortedArray()
                Log.i("KraPetPerf", "$id load_ms=$loadMillis canvas_median_us=${samples[59]} canvas_p95_us=${samples[113]}")

                // The shipped catalogue has no effect item. Exercise the reserved anchor on Android Canvas.
                val marker = Bitmap.createBitmap(24, 24, Bitmap.Config.ARGB_8888)
                try {
                    marker.eraseColor(android.graphics.Color.MAGENTA)
                    bitmap.eraseColor(android.graphics.Color.TRANSPARENT)
                    rig.renderer(listOf(PetFit("effect", marker, JSONObject().put("displayWidth", 80))))(canvas, "greet", 180f)
                    assertTrue("Effect layer missing on $id", pixels().contains(android.graphics.Color.MAGENTA))
                } finally {
                    marker.recycle()
                }
            } finally {
                bitmap.recycle()
            }
        }
    }

    @Test fun partnerScannerRedeemsDecodedQrOnlyOnce() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val fixture = ParcelFileDescriptor.AutoCloseInputStream(
            instrumentation.uiAutomation.executeShellCommand("cat /data/local/tmp/p10-fixture.json")
        ).use { JSONObject(String(it.readBytes())) }
        val account = fixture.getJSONArray("starterAccounts").getJSONObject(0)
        val rewardCode = fixture.getString("qr")
        lateinit var model: AccountViewModel
        compose.runOnIdle { model = ViewModelProvider(compose.activity)[AccountViewModel::class.java] }
        compose.waitUntil(75_000) { !model.state.value.busy }
        compose.runOnIdle { model.login(account.getString("email"), account.getString("password")) }
        compose.waitUntil(75_000) { !model.state.value.busy && model.state.value.profile != null }
        awaitTag("nav-PETS")
        val owner = requireNotNull(model.state.value.profile).getString("userId")
        val decoder = BarcodeDecoder()
        fun decode(content: String, format: BarcodeFormat): Pair<String, String> {
            val image = MultiFormatWriter().encode(content, format, 480, 240, mapOf(EncodeHintType.MARGIN to 20))
            val luma = ByteArray(image.width * image.height) { index ->
                if (image[index % image.width, index / image.width]) 0 else 255.toByte()
            }
            val decoded = requireNotNull(decoder.decode(luma, image.width, image.height))
            return decoded.code to decoded.kind
        }
        val retail = decode("4006381333931", BarcodeFormat.EAN_13)
        val rewardScan = decode(rewardCode, BarcodeFormat.QR_CODE)
        val activity = compose.activity
        compose.runOnUiThread {
            activity.setContent {
                KraPivaTheme {
                    PetScreen(model.api, owner, model::sessionExpired, rewardCamera = { result, _, accept ->
                        LaunchedEffect(Unit) {
                            assertFalse("Product codes must be ignored in the partner scanner", accept(retail.first, retail.second))
                            assertTrue("The generated reward QR must be accepted", accept(rewardScan.first, rewardScan.second))
                            result(rewardScan.first, rewardScan.second)
                        }
                    }) { }
                }
            }
        }
        awaitTag("kra-room")
        fun scan() {
            reveal(tag("pet-page-EVENTS")).performClick()
            clickText("Сканировать QR")
            compose.waitUntil(75_000) {
                // Avoid logging the redemption code even if the frame cannot be decoded.
                compose.onAllNodes(hasSetTextAction(), useUnmergedTree = true).fetchSemanticsNodes().any {
                    it.config.getOrNull(SemanticsProperties.EditableText)?.text == rewardCode
                }
            }
            clickText("Получить награду")
            awaitTag("kra-room")
        }
        fun inventory() = runBlocking { model.api.json("v1/pets/state").getJSONArray("inventory") }

        assertEquals(0, inventory().length())
        scan()
        val reward = inventory().getJSONObject(0)
        assertEquals("partner_badge", reward.getString("definitionId"))
        scan()
        awaitText("Эта награда уже в коллекции")
        assertEquals(1, inventory().length())
        assertEquals(reward.getString("id"), inventory().getJSONObject(0).getString("id"))
        TestEvidence.screenshot("p10-scanner-replay.png")
    }

    @Test fun coldStartWithNoBackendRestoresPetAndBalance() {
        awaitTag("nav-PETS")
        tag("nav-PETS").performClick()
        awaitTag("kra-room")
        awaitText("Сохранённые данные · офлайн")
        awaitText("Финик")
        awaitPet()
        compose.onNodeWithTag("pet-balance", useUnmergedTree = true).assertTextContains("1 KC", substring = true)
        TestEvidence.screenshot("p10-cold-offline.png")
    }

    @SdkSuppress(minSdkVersion = 35)
    @Test fun systemStatusBarMatchesRoomThemeAcrossRecreation() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val navigation = InstrumentationRegistry.getArguments().getString("p132SystemNav")
        val fixture = ParcelFileDescriptor.AutoCloseInputStream(
            instrumentation.uiAutomation.executeShellCommand("cat /data/local/tmp/p10-fixture.json")
        ).use { JSONObject(String(it.readBytes())) }
        lateinit var model: AccountViewModel
        compose.runOnIdle { model = ViewModelProvider(compose.activity)[AccountViewModel::class.java] }
        compose.waitUntil(75_000) { !model.state.value.busy }
        compose.runOnIdle { model.login(fixture.getString("email"), fixture.getString("password")) }
        compose.waitUntil(75_000) { !model.state.value.busy && model.state.value.profile != null }

        val mismatches = mutableListOf<String>()
        fun sample(stage: String, dark: Boolean) {
            compose.waitForIdle()
            val activity = compose.activity
            val (inset, lightAppearance) = compose.runOnUiThread {
                val window = activity.window
                val height = requireNotNull(window.decorView.rootWindowInsets)
                    .getInsets(WindowInsets.Type.statusBars()).top
                val appearance = requireNotNull(window.insetsController).systemBarsAppearance
                height to (appearance and WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS != 0)
            }
            assertTrue("Status bar should be visible", inset > 0)
            val screenshot = requireNotNull(instrumentation.uiAutomation.takeScreenshot())
            val luminance = try {
                ColorUtils.calculateLuminance(screenshot.getPixel(screenshot.width / 2, inset / 2))
            } finally {
                screenshot.recycle()
            }
            if (lightAppearance == dark || (if (dark) luminance > 0.12 else luminance < 0.65)) {
                mismatches += "$stage, lightAppearance=$lightAppearance, luminance=$luminance"
            }
            val name = if (navigation == null) "p10-status-$stage" else "p132-system-$navigation-$stage"
            TestEvidence.screenshot("$name.png")
        }

        fun openRoom() {
            awaitTag("nav-PETS")
            tag("nav-PETS").performClick()
            awaitTag("kra-room")
            awaitPet()
        }
        fun switchTheme(label: String) {
            compose.runOnIdle { model.navigate(ru.krapiva.app.account.AccountScreen.SETTINGS) }
            clickText(label)
            openRoom()
        }
        openRoom()
        sample("launch", dark = false)
        switchTheme("Тёмная")
        sample("dark-switch", dark = true)
        compose.activityRule.scenario.recreate()
        openRoom()
        sample("dark-recreated", dark = true)
        switchTheme("Светлая")
        sample("light-switch", dark = false)
        compose.activityRule.scenario.recreate()
        openRoom()
        sample("light-recreated", dark = false)
        assertTrue(mismatches.joinToString("\n"), mismatches.isEmpty())
    }

    @Test fun equippedRoomRendersAllFiveItems() {
        val device=InstrumentationRegistry.getInstrumentation()
        val data=ParcelFileDescriptor.AutoCloseInputStream(device.uiAutomation.executeShellCommand("cat /data/local/tmp/p10-equipment.json"))
            .use { JSONObject(String(it.readBytes())) }
        lateinit var model:AccountViewModel
        compose.runOnIdle { model=ViewModelProvider(compose.activity)[AccountViewModel::class.java] }
        compose.waitUntil(75_000) { !model.state.value.busy }
        compose.runOnIdle { model.login(data.getString("email"),data.getString("password")) }
        compose.waitUntil(75_000) { !model.state.value.busy && model.state.value.profile!=null }
        val equipped=runBlocking { model.api.json("v1/pets/state").getJSONObject("equipped") }
        assertEquals(setOf("torso_base","torso_outer","face","head","wrist"),equipped.keys().asSequence().toSet())
        awaitTag("nav-PETS")
        tag("nav-PETS").performClick()
        awaitTag("kra-room")
        awaitText("Солод")
        awaitPet(equipped=5)
        TestEvidence.screenshot("p10-dressed.png")
    }

}
