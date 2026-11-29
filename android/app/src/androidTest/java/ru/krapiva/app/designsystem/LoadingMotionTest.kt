package ru.krapiva.app.designsystem

import android.os.SystemClock
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import org.junit.Test
import ru.krapiva.app.welcome.ClubSplash

/** The host measures pixels while the activity runs on the real Android frame clock. */
class LoadingMotionTest {
    @Test fun hostDrivenTiltOnLoadingScreen() {
        val marker = requireNotNull(InstrumentationRegistry.getArguments().getString("captureMarker"))
        require(marker.matches(Regex("tilt-[0-9a-f]{32}")))
        val captured = File(InstrumentationRegistry.getInstrumentation().targetContext.filesDir, marker)
        ActivityScenario.launch(ComponentActivity::class.java).use { scenario ->
            scenario.onActivity { activity ->
                activity.setContent { KraPivaTheme { ClubSplash() } }
            }
            val deadline = SystemClock.elapsedRealtime() + 90_000
            while (!captured.exists() && SystemClock.elapsedRealtime() < deadline) {
                Thread.sleep(100)
            }
            check(captured.delete()) { "Host did not finish the tilt captures" }
        }
    }
}
