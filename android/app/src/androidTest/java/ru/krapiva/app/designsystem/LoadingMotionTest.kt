package ru.krapiva.app.designsystem

import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.test.core.app.ActivityScenario
import org.junit.Test
import ru.krapiva.app.welcome.ClubSplash

/** The host measures pixels while the activity runs on the real Android frame clock. */
class LoadingMotionTest {
    @Test fun hostDrivenTiltOnLoadingScreen() {
        ActivityScenario.launch(ComponentActivity::class.java).use { scenario ->
            scenario.onActivity { activity ->
                activity.setContent { KraPivaTheme { ClubSplash() } }
            }
            // The host waits for the glass in the accessibility tree before injecting tilt.
            Thread.sleep(40_000)
        }
    }
}
