package org.eis.solarguard.ui

import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

// Outdoor readability: high-contrast palette, large type and >= 56dp touch targets.
val Brand = Color(0xFF1B4F72)
val BrandLight = Color(0xFFE8F0F6)
val Ok = Color(0xFF1B7F3B); val Warn = Color(0xFFB45F06); val Bad = Color(0xFFC0211F)

private val scheme = lightColorScheme(
    primary = Brand, onPrimary = Color.White, secondary = Color(0xFF2E86C1), background = Color(0xFFF7F9FB),
    surface = Color.White, onSurface = Color(0xFF0B1620), error = Bad,
)
private val type = Typography(
    bodyLarge = Typography().bodyLarge.copy(fontSize = 18.sp), bodyMedium = Typography().bodyMedium.copy(fontSize = 16.sp),
    titleLarge = Typography().titleLarge.copy(fontSize = 24.sp),
)

@Composable
fun SolarGuardTheme(content: @Composable () -> Unit) = MaterialTheme(colorScheme = scheme, typography = type, content = content)

/** Large touch-target button for gloved hands. */
@Composable
fun BigButton(text: String, modifier: Modifier = Modifier, enabled: Boolean = true, onClick: () -> Unit) =
    Button(onClick = onClick, enabled = enabled, modifier = modifier.heightIn(min = 56.dp).defaultMinSize(minWidth = 56.dp)) { Text(text, fontSize = 18.sp) }
