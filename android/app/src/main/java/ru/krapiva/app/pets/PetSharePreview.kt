package ru.krapiva.app.pets

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.compose.runtime.Composable
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Canvas
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.CanvasDrawScope
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import ru.krapiva.app.R
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.offline.*

@Composable
internal fun PetSharePreview(
    api: AccountApi,
    owner: String,
    petId: String,
    name: String,
    handle: String?,
    clothing: Map<String, JSONObject>,
    decor: Map<String, JSONObject>,
    offline: Boolean,
    onClose: () -> Unit,
) {
    val context = LocalContext.current
    val card = ShareCard(
        ShareCardKind.PET, name,
        lines = listOfNotNull(handle?.let { CardLine("@$it", CardDetail.IDENTITY) }),
    )
    SharePreview(api, owner, card, loadArtwork = { theme, _ ->
        // A separate rig keeps the export independent of animation matrices in the live room.
        val rig = PetRig.load(context.assets, petId, true)
        val fits = clothing.flatMap { (slot, item) ->
            item.wearSpecs(rig, slot).map { spec ->
                val image = checkNotNull(petArtwork(context, api, spec.hash, offline))
                PetFit(spec.anchor, image, spec.render, slot)
            }
        }
        val decorations = decor.mapValues { (_, item) ->
            checkNotNull(petArtwork(context, api, item.getString("assetHash"), offline)).asImageBitmap()
        }
        withContext(Dispatchers.Default) {
            val background = BitmapFactory.decodeResource(context.resources, R.drawable.kra_room).asImageBitmap()
            renderPetRoom(rig, fits, decorations, theme != ShareTheme.LIGHT, background)
        }
    }, onClose = onClose)
}

internal fun renderPetRoom(
    rig: PetRig,
    fits: List<PetFit>,
    decorations: Map<String, androidx.compose.ui.graphics.ImageBitmap>,
    dark: Boolean,
    background: androidx.compose.ui.graphics.ImageBitmap,
): Bitmap {
    val frame = Bitmap.createBitmap(900, 1050, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(frame.asImageBitmap())
    val size = Size(frame.width.toFloat(), frame.height.toFloat())
    CanvasDrawScope().draw(Density(1f), LayoutDirection.Ltr, canvas, size) {
        drawKraBar(background, dark, decorations)
        val native = canvas.nativeCanvas
        val drawPet = rig.renderer(fits, room = true)
        rig.drawGrounded(native, size.width, size.height) { drawPet(native, "idle", 0f) }
        drawKraBarForeground(decorations, null)
    }
    return frame
}
