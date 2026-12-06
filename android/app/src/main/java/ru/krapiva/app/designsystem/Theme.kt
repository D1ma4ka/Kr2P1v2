package ru.krapiva.app.designsystem

import android.content.Context
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

enum class ThemeMode {
    SYSTEM, LIGHT, DARK;

    fun isDark(systemDark: Boolean): Boolean = when (this) {
        SYSTEM -> systemDark
        LIGHT -> false
        DARK -> true
    }

    companion object {
        fun fromPreference(value: String?): ThemeMode = entries.firstOrNull { it.name == value } ?: SYSTEM
    }
}

/** Device preference only; never contains account data or credentials. */
class ThemePreference(context: Context) {
    private val preferences = context.getSharedPreferences("appearance", Context.MODE_PRIVATE)
    var mode by mutableStateOf(ThemeMode.fromPreference(preferences.getString("theme", null)))
        private set
    fun select(value: ThemeMode) { mode = value; preferences.edit().putString("theme", value.name).apply() }
}
val LocalThemeMode = staticCompositionLocalOf { ThemeMode.SYSTEM }
internal val LocalDarkPalette = staticCompositionLocalOf { true }
val LocalThemeSelection = staticCompositionLocalOf<(ThemeMode) -> Unit> { {} }

/** Legacy names retained so all P0–P6 screens follow the selected palette. */
object KraPivaColors {
    val Ink: Color @Composable get() = MaterialTheme.colorScheme.background
    val Surface: Color @Composable get() = MaterialTheme.colorScheme.surface
    val Amber: Color @Composable get() = MaterialTheme.colorScheme.primary
    val Cream: Color @Composable get() = MaterialTheme.colorScheme.onBackground
    val Muted: Color @Composable get() = MaterialTheme.colorScheme.onSurfaceVariant
    val Border: Color @Composable get() = MaterialTheme.colorScheme.outlineVariant
    val Error: Color @Composable get() = MaterialTheme.colorScheme.error
    val Hop = Color(0xFF78B936)
    val HopLight: Color @Composable get() = if (LocalDarkPalette.current) Color(0xFF9ACD45) else Color(0xFF456A16)
}
object ClubTokens {
    val Amber = Color(0xFFF3AF45)
    val OnAmber = Color(0xFF171B1C)
    val CardShape = RoundedCornerShape(16.dp)
    val ControlShape = RoundedCornerShape(12.dp)
}
object KraPivaSpacing {
    val Small = 8.dp
    val Medium = 16.dp
    val Large = 24.dp
    val Section = 32.dp
}
internal val Dark = darkColorScheme(
    primary = ClubTokens.Amber, onPrimary = ClubTokens.OnAmber,
    primaryContainer = Color(0xFF49351C), onPrimaryContainer = Color(0xFFFFDBA5),
    inversePrimary = Color(0xFF855000),
    secondary = Color(0xFFC1D1C4), onSecondary = Color(0xFF27362C),
    secondaryContainer = Color(0xFF39493E), onSecondaryContainer = Color(0xFFDCEADE),
    tertiary = Color(0xFFB8CD94), onTertiary = Color(0xFF263410),
    tertiaryContainer = Color(0xFF3B4B24), onTertiaryContainer = Color(0xFFDFEDC5),
    background = Color(0xFF222925), onBackground = Color(0xFFF4EEE4),
    surface = Color(0xFF2C342F), onSurface = Color(0xFFF4EEE4),
    surfaceVariant = Color(0xFF39433C), onSurfaceVariant = Color(0xFFC5CDC3),
    surfaceDim = Color(0xFF1E2520), surfaceBright = Color(0xFF3E4A41),
    surfaceContainerLowest = Color(0xFF1D231F), surfaceContainerLow = Color(0xFF272F29),
    surfaceContainer = Color(0xFF2C342F), surfaceContainerHigh = Color(0xFF343E36),
    surfaceContainerHighest = Color(0xFF3C4840), surfaceTint = Color(0xFF91A896),
    inverseSurface = Color(0xFFE7EDE6), inverseOnSurface = Color(0xFF2B362E),
    outline = Color(0xFF96A599), outlineVariant = Color(0xFF4A584D),
    error = Color(0xFFFFB4AB), onError = Color(0xFF601410),
    errorContainer = Color(0xFF742C25), onErrorContainer = Color(0xFFFFDAD4),
)
internal val Light = lightColorScheme(
    primary = Color(0xFF855000), onPrimary = Color.White,
    primaryContainer = Color(0xFFFFE1AF), onPrimaryContainer = Color(0xFF392300),
    inversePrimary = ClubTokens.Amber,
    secondary = Color(0xFF486052), onSecondary = Color.White,
    secondaryContainer = Color(0xFFDCEADF), onSecondaryContainer = Color(0xFF24392E),
    tertiary = Color(0xFF4F642C), onTertiary = Color.White,
    tertiaryContainer = Color(0xFFE0EBCB), onTertiaryContainer = Color(0xFF2C3B16),
    background = Color(0xFFF7F5F0), onBackground = Color(0xFF202322),
    surface = Color.White, onSurface = Color(0xFF202322),
    surfaceVariant = Color(0xFFF0EDE6), onSurfaceVariant = Color(0xFF62665F),
    surfaceDim = Color(0xFFDDDCD2), surfaceBright = Color(0xFFFFFDF8),
    surfaceContainerLowest = Color.White, surfaceContainerLow = Color(0xFFFAF8F3),
    surfaceContainer = Color(0xFFF1EFE8), surfaceContainerHigh = Color(0xFFEBE9E0),
    surfaceContainerHighest = Color(0xFFE5E4DB), surfaceTint = Color(0xFF687D6D),
    inverseSurface = Color(0xFF2D3630), inverseOnSurface = Color(0xFFF2F2E9),
    outline = Color(0xFF737D73), outlineVariant = Color(0xFFDADDD3),
    error = Color(0xFFB3261E), onError = Color.White,
    errorContainer = Color(0xFFFFDAD4), onErrorContainer = Color(0xFF410002),
)
private val Type = Typography(
    displaySmall = TextStyle(fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.Bold, fontSize = 32.sp, lineHeight = 38.sp),
    headlineMedium = TextStyle(fontWeight = FontWeight.Bold, fontSize = 26.sp, lineHeight = 32.sp),
    headlineSmall = TextStyle(fontWeight = FontWeight.Bold, fontSize = 23.sp, lineHeight = 29.sp),
    titleLarge = TextStyle(fontWeight = FontWeight.SemiBold, fontSize = 20.sp, lineHeight = 26.sp),
    titleMedium = TextStyle(fontWeight = FontWeight.SemiBold, fontSize = 17.sp, lineHeight = 23.sp),
    titleSmall = TextStyle(fontWeight = FontWeight.SemiBold, fontSize = 14.sp, lineHeight = 20.sp),
    bodyLarge = TextStyle(fontSize = 16.sp, lineHeight = 23.sp),
    bodyMedium = TextStyle(fontSize = 14.sp, lineHeight = 20.sp),
    bodySmall = TextStyle(fontSize = 12.sp, lineHeight = 17.sp),
    labelLarge = TextStyle(fontWeight = FontWeight.SemiBold, fontSize = 14.sp, lineHeight = 20.sp),
    labelMedium = TextStyle(fontWeight = FontWeight.Medium, fontSize = 12.sp, lineHeight = 16.sp),
    labelSmall = TextStyle(fontWeight = FontWeight.Medium, fontSize = 11.sp, lineHeight = 16.sp),
)
@Composable
fun KraPivaTheme(mode: ThemeMode = ThemeMode.SYSTEM, onThemeChange: (ThemeMode) -> Unit = {}, content: @Composable () -> Unit) {
    val dark = mode.isDark(isSystemInDarkTheme())
    CompositionLocalProvider(
        LocalThemeMode provides mode,
        LocalDarkPalette provides dark,
        LocalThemeSelection provides onThemeChange,
    ) {
        MaterialTheme(colorScheme = if (dark) Dark else Light, typography = Type,
            shapes = Shapes(small = ClubTokens.ControlShape, medium = ClubTokens.CardShape, large = RoundedCornerShape(24.dp)), content = content)
    }
}
