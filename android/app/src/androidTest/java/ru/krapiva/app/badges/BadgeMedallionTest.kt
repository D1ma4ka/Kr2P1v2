package ru.krapiva.app.badges

import android.animation.ValueAnimator
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertHeightIsEqualTo
import androidx.compose.ui.test.assertWidthIsEqualTo
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.dp
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import ru.krapiva.app.designsystem.KraPivaColors
import ru.krapiva.app.designsystem.KraPivaTheme

class BadgeMedallionTest {
    @get:Rule val compose = createComposeRule()

    @Test fun earnedMedallionRevealsAndSettlesWhileLockedAndPinnedSizesStayStable() {
        assertTrue("The animation fixture needs the normal Android animator duration scale", ValueAnimator.areAnimatorsEnabled())
        val showEarned = mutableStateOf(false)
        compose.setContent {
            KraPivaTheme {
                Row {
                    Box(Modifier.background(KraPivaColors.Surface).testTag("locked")) {
                        BadgeMedallion(earned = false)
                    }
                    Box(Modifier.background(KraPivaColors.Surface).testTag("pinned")) {
                        BadgeMedallion(earned = true, pinned = true)
                    }
                    if (showEarned.value) Box(Modifier.background(KraPivaColors.Surface).testTag("earned")) {
                        BadgeMedallion(earned = true)
                    }
                }
            }
        }
        val locked = compose.onNodeWithTag("locked").assertWidthIsEqualTo(60.dp).assertHeightIsEqualTo(60.dp)
        val pinned = compose.onNodeWithTag("pinned").assertWidthIsEqualTo(40.dp).assertHeightIsEqualTo(40.dp)
        val lockedInitial = locked.captureToImage().asAndroidBitmap()
        compose.mainClock.autoAdvance = false
        try {
            compose.runOnIdle { showEarned.value = true }
            compose.mainClock.advanceTimeByFrame()
            val earned = compose.onNodeWithTag("earned").assertWidthIsEqualTo(60.dp).assertHeightIsEqualTo(60.dp)
            val start = earned.captureToImage().asAndroidBitmap()
            compose.mainClock.advanceTimeBy(112)
            val middle = earned.captureToImage().asAndroidBitmap()
            compose.mainClock.advanceTimeBy(320)
            val settled = earned.captureToImage().asAndroidBitmap()
            compose.mainClock.advanceTimeBy(320)
            assertFalse("The earned badge must change during the reveal", start.sameAs(middle))
            assertFalse("The reveal must reach a distinct final frame", middle.sameAs(settled))
            assertTrue("The earned badge must settle", settled.sameAs(earned.captureToImage().asAndroidBitmap()))
            assertTrue("The locked badge must stay static", lockedInitial.sameAs(locked.captureToImage().asAndroidBitmap()))
            pinned.assertWidthIsEqualTo(40.dp)
        } finally {
            compose.mainClock.autoAdvance = true
        }
    }
}
