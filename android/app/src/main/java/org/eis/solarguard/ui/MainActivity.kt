package org.eis.solarguard.ui

import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.navigation.compose.*
import org.eis.solarguard.R
import org.eis.solarguard.SolarGuardApp

class MainActivity : FragmentActivity() {
    private val app get() = application as SolarGuardApp

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            SolarGuardTheme {
                var loggedIn by remember { mutableStateOf(app.session.token != null && !app.session.biometricEnabled) }
                if (!loggedIn) {
                    LoginScreen(app, onBiometric = { promptBiometric { loggedIn = true } }, onLoggedIn = { loggedIn = true })
                } else {
                    Shell(app, onLogout = { app.session.clear(); loggedIn = false })
                }
            }
        }
    }

    /** Biometric unlock: refresh token is released from the Keystore-backed store only after a successful prompt. */
    private fun promptBiometric(onOk: () -> Unit) {
        val prompt = BiometricPrompt(this, ContextCompat.getMainExecutor(this), object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(r: BiometricPrompt.AuthenticationResult) = onOk()
        })
        prompt.authenticate(BiometricPrompt.PromptInfo.Builder().setTitle(getString(R.string.biometric_login))
            .setNegativeButtonText(getString(android.R.string.cancel)).build())
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Shell(app: SolarGuardApp, onLogout: () -> Unit) {
    val nav = rememberNavController()
    val back by nav.currentBackStackEntryAsState()
    val route = back?.destination?.route
    Scaffold(
        topBar = { TopAppBar(title = { Text(stringResource(R.string.app_name)) }, colors = TopAppBarDefaults.topAppBarColors(containerColor = Brand, titleContentColor = androidx.compose.ui.graphics.Color.White)) },
        bottomBar = {
            NavigationBar {
                listOf(
                    Triple("dashboard", R.string.dashboard, Icons.Default.Dashboard), Triple("tickets", R.string.tickets, Icons.Default.Build),
                    Triple("checklists", R.string.checklists, Icons.Default.Checklist), Triple("parts", R.string.parts, Icons.Default.Inventory2),
                ).forEach { (r, label, icon) ->
                    NavigationBarItem(selected = route?.startsWith(r) == true, onClick = { nav.navigate(r) { launchSingleTop = true } },
                        icon = { Icon(icon, null) }, label = { Text(stringResource(label)) })
                }
            }
        },
    ) { pad ->
        NavHost(nav, startDestination = "dashboard", modifier = Modifier.padding(pad)) {
            composable("dashboard") { DashboardScreen(app, onOpenTicket = { nav.navigate("ticket/$it") }, onLogout = onLogout) }
            composable("tickets") { TicketListScreen(app, onOpen = { nav.navigate("ticket/$it") }, onNew = { nav.navigate("ticket/new") }) }
            composable("ticket/new") { NewTicketScreen(app, onDone = { nav.popBackStack() }) }
            composable("ticket/{id}") { TicketDetailScreen(app, it.arguments?.getString("id")!!, onBack = { nav.popBackStack() }) }
            composable("checklists") { ChecklistScreen(app) }
            composable("parts") { PartsScreen(app) }
        }
    }
}
