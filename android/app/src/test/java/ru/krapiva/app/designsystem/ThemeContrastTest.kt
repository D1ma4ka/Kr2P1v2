package ru.krapiva.app.designsystem

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.luminance
import org.junit.Assert.*
import org.junit.Test
import kotlin.math.max
import kotlin.math.min

class ThemeContrastTest {
    private fun contrast(a: Color, b: Color): Float =
        (max(a.luminance(), b.luminance()) + .05f) / (min(a.luminance(), b.luminance()) + .05f)

    @Test fun bothPalettesKeepBodyLabelsAndActionsReadable() {
        assertEquals(Color(0xFF222925), Dark.background)
        assertEquals(Color(0xFFF7F5F0), Light.background)
        for (scheme in listOf(Dark, Light)) {
            val surfaces = listOf(
                scheme.background, scheme.surface, scheme.surfaceVariant,
                scheme.surfaceContainer, scheme.surfaceContainerHigh, scheme.surfaceContainerHighest,
            )
            for (background in surfaces) {
                assertTrue(contrast(scheme.onSurface, background) >= 4.5f)
                assertTrue(contrast(scheme.onSurfaceVariant, background) >= 4.5f)
                assertTrue(contrast(scheme.outline, background) >= 3f)
            }
            val roles = mapOf(
                "background" to (scheme.onBackground to scheme.background),
                "primary" to (scheme.onPrimary to scheme.primary),
                "primary container" to (scheme.onPrimaryContainer to scheme.primaryContainer),
                "secondary" to (scheme.onSecondary to scheme.secondary),
                "secondary container" to (scheme.onSecondaryContainer to scheme.secondaryContainer),
                "tertiary" to (scheme.onTertiary to scheme.tertiary),
                "tertiary container" to (scheme.onTertiaryContainer to scheme.tertiaryContainer),
                "error" to (scheme.onError to scheme.error),
                "error container" to (scheme.onErrorContainer to scheme.errorContainer),
                "inverse surface" to (scheme.inverseOnSurface to scheme.inverseSurface),
                "inverse action" to (scheme.inversePrimary to scheme.inverseSurface),
            )
            for ((role, colors) in roles) {
                assertTrue(role, contrast(colors.first, colors.second) >= 4.5f)
            }
            for (authPattern in listOf(false, true)) {
                val backdrop = nettleInk(scheme === Dark, authPattern).compositeOver(scheme.background)
                assertTrue(contrast(scheme.onBackground, backdrop) >= 4.5f)
                assertTrue(contrast(scheme.onSurfaceVariant, backdrop) >= 4.5f)
            }
        }
        assertTrue(contrast(ClubTokens.OnAmber, ClubTokens.Amber) >= 4.5f)
    }
}
