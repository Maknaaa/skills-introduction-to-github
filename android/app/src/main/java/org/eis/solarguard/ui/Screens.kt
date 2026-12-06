package org.eis.solarguard.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import org.eis.solarguard.R
import org.eis.solarguard.SolarGuardApp
import org.eis.solarguard.data.*
import org.eis.solarguard.sync.SyncWorker
import java.time.Instant
import java.time.LocalDate
import java.util.UUID

private fun now() = Instant.now().toString()
private fun uuid() = UUID.randomUUID().toString()

@Composable
fun slaColor(s: SlaState) = when (s) { SlaState.ON_TIME, SlaState.MET -> Ok; SlaState.AT_RISK -> Warn; SlaState.BREACHED -> Bad }
@Composable
fun slaLabel(s: SlaState) = stringResource(when (s) { SlaState.ON_TIME, SlaState.MET -> R.string.sla_on_time; SlaState.AT_RISK -> R.string.sla_at_risk; SlaState.BREACHED -> R.string.sla_breached })

fun fmtRemaining(ms: Long): String {
    val a = kotlin.math.abs(ms) / 60000; val h = a / 60; val m = a % 60
    return (if (h >= 48) "${h / 24}d ${h % 24}h" else "${h}h ${m}m") + if (ms < 0) " overdue" else " left"
}

// ---------------- Login (online first time; biometric afterwards) ----------------
@Composable
fun LoginScreen(app: SolarGuardApp, onBiometric: () -> Unit, onLoggedIn: () -> Unit) {
    var email by remember { mutableStateOf("") }; var pass by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }; var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope(); val ctx = LocalContext.current
    Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center) {
        Text(stringResource(R.string.app_name), style = MaterialTheme.typography.titleLarge, color = Brand)
        Spacer(Modifier.height(24.dp))
        OutlinedTextField(email, { email = it }, label = { Text(stringResource(R.string.email)) }, modifier = Modifier.fillMaxWidth(), singleLine = true)
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(pass, { pass = it }, label = { Text(stringResource(R.string.password)) }, modifier = Modifier.fillMaxWidth(), singleLine = true, visualTransformation = PasswordVisualTransformation())
        error?.let { Text(it, color = Bad, modifier = Modifier.padding(top = 8.dp)) }
        Spacer(Modifier.height(16.dp))
        BigButton(stringResource(R.string.login), Modifier.fillMaxWidth(), enabled = !busy) {
            busy = true; error = null
            scope.launch {
                try {
                    val r = app.api.login(LoginReq(email.trim(), pass))
                    app.session.token = r.token; app.session.refreshToken = r.refreshToken
                    app.session.userId = r.user.id; app.session.userName = r.user.name; app.session.biometricEnabled = true
                    SyncWorker.syncSoon(ctx); onLoggedIn()
                } catch (e: Exception) { error = e.message ?: "Login failed (needs connection the first time)" } finally { busy = false }
            }
        }
        if (app.session.refreshToken != null) {
            Spacer(Modifier.height(12.dp))
            OutlinedButton(onBiometric, Modifier.fillMaxWidth().heightIn(min = 56.dp)) { Text(stringResource(R.string.biometric_login)) }
        }
    }
}

// ---------------- Dashboard: my open tickets, today's preventive tasks, critical alerts ----------------
@Composable
fun DashboardScreen(app: SolarGuardApp, onOpenTicket: (String) -> Unit, onLogout: () -> Unit) {
    val ctx = LocalContext.current
    var mine by remember { mutableStateOf(listOf<Ticket>()) }
    var all by remember { mutableStateOf(listOf<Ticket>()) }
    var today by remember { mutableStateOf(listOf<Checklist>()) }
    var pending by remember { mutableStateOf(0) }; var last by remember { mutableStateOf("–") }
    LaunchedEffect(Unit) {
        while (true) {   // cheap local refresh; all data comes from Room so it works offline
            val uid = app.session.userId ?: ""
            mine = app.db.tickets().open(uid, 1); all = app.db.tickets().open(uid, 0)
            today = app.db.field().dueOn(LocalDate.now().toString())
            pending = app.db.tickets().dirtyCount() + app.db.field().dirtyReadings().size + app.db.field().dirtyRequests().size + app.db.field().dirtyMedia().size
            last = app.db.state().get("lastSync") ?: "–"
            kotlinx.coroutines.delay(3000)
        }
    }
    val critical = all.filter { it.priority == "critical" || Sla.state(it) != SlaState.ON_TIME }
    LazyColumn(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            Card(colors = CardDefaults.cardColors(containerColor = BrandLight)) {
                Column(Modifier.padding(16.dp)) {
                    Text(app.session.userName ?: "", style = MaterialTheme.typography.titleLarge)
                    Text(if (pending > 0) stringResource(R.string.pending_changes, pending) else "✓")
                    Text(stringResource(R.string.last_sync, last.take(16).replace('T', ' ')))
                    Spacer(Modifier.height(8.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        BigButton(stringResource(R.string.sync_now)) { SyncWorker.syncSoon(ctx) }
                        OutlinedButton(onLogout, Modifier.heightIn(min = 56.dp)) { Text("⎋") }
                    }
                }
            }
        }
        item { Section(stringResource(R.string.critical_alerts)) }
        items(critical) { TicketCard(it, onOpenTicket) }
        item { Section(stringResource(R.string.todays_preventive)) }
        items(today) { Card(Modifier.fillMaxWidth()) { Text("${it.scheduledFor} · ${it.status}", Modifier.padding(16.dp)) } }
        item { Section(stringResource(R.string.my_open_tickets)) }
        items(mine) { TicketCard(it, onOpenTicket) }
    }
}

@Composable private fun Section(t: String) = Text(t, style = MaterialTheme.typography.titleLarge, color = Brand)

@Composable
fun TicketCard(t: Ticket, onOpen: (String) -> Unit) {
    val s = Sla.state(t)
    Card(Modifier.fillMaxWidth().clickable { onOpen(t.id) }) {
        Column(Modifier.padding(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(t.number ?: "NEW", style = MaterialTheme.typography.labelLarge); Spacer(Modifier.weight(1f))
                Text(t.priority.uppercase(), color = if (t.priority == "critical") Bad else Warn)
            }
            Text(t.title, style = MaterialTheme.typography.bodyLarge)
            Text("${slaLabel(s)} · ${if (t.status != "closed") fmtRemaining(Sla.remainingMs(t)) else ""}", color = slaColor(s))
            if (t.dirty == 1) Text("⏳ not synced", style = MaterialTheme.typography.labelMedium)
        }
    }
}

// ---------------- Tickets list (filter by status / priority / site) ----------------
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TicketListScreen(app: SolarGuardApp, onOpen: (String) -> Unit, onNew: () -> Unit) {
    var status by remember { mutableStateOf("") }; var prio by remember { mutableStateOf("") }; var site by remember { mutableStateOf("") }
    val sites by app.db.ref().sites().collectAsState(emptyList())
    val rows by app.db.tickets().filtered(status, prio, site).collectAsState(emptyList())
    Column(Modifier.padding(16.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChoice("Status", status, listOf("open", "assigned", "in_progress", "closed")) { status = it }
            FilterChoice(stringResource(R.string.priority), prio, listOf("critical", "high", "medium", "low")) { prio = it }
            FilterChoice("Site", site, sites.map { it.id }, labelOf = { id -> sites.firstOrNull { s -> s.id == id }?.name ?: id }) { site = it }
        }
        Spacer(Modifier.height(8.dp))
        BigButton("＋ " + stringResource(R.string.new_ticket), Modifier.fillMaxWidth(), onClick = onNew)
        Spacer(Modifier.height(8.dp))
        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) { items(rows) { TicketCard(it, onOpen) } }
    }
}

@Composable
fun FilterChoice(title: String, value: String, options: List<String>, emptyLabel: String = "$title ▾", labelOf: (String) -> String = { it }, onPick: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        OutlinedButton({ open = true }, Modifier.heightIn(min = 48.dp)) { Text(if (value.isEmpty()) emptyLabel else labelOf(value), maxLines = 1) }
        DropdownMenu(open, { open = false }) {
            DropdownMenuItem(text = { Text("All") }, onClick = { onPick(""); open = false })
            options.forEach { o -> DropdownMenuItem(text = { Text(labelOf(o)) }, onClick = { onPick(o); open = false }) }
        }
    }
}

// ---------------- Create corrective ticket (offline) ----------------
@Composable
fun NewTicketScreen(app: SolarGuardApp, onDone: () -> Unit) {
    val ctx = LocalContext.current; val scope = rememberCoroutineScope()
    val sites by app.db.ref().sites().collectAsState(emptyList())
    var siteId by remember { mutableStateOf("") }; var title by remember { mutableStateOf("") }
    var desc by remember { mutableStateOf("") }; var prio by remember { mutableStateOf("medium") }
    Column(Modifier.padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(stringResource(R.string.new_ticket), style = MaterialTheme.typography.titleLarge)
        FilterChoice("Site", siteId, sites.map { it.id }, emptyLabel = "Site ▾", labelOf = { id -> sites.firstOrNull { it.id == id }?.name ?: id }) { siteId = it }
        OutlinedTextField(title, { title = it }, label = { Text(stringResource(R.string.title)) }, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(desc, { desc = it }, label = { Text(stringResource(R.string.description)) }, modifier = Modifier.fillMaxWidth(), minLines = 3)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("critical", "high", "medium", "low").forEach { p ->
                FilterChip(prio == p, { prio = p }, label = { Text(p, fontSize = 15.sp) }, modifier = Modifier.heightIn(min = 48.dp))
            }
        }
        BigButton(stringResource(R.string.save), Modifier.fillMaxWidth(), enabled = siteId.isNotEmpty() && title.isNotBlank()) {
            scope.launch {
                val created = Instant.now()
                val t = Ticket(uuid(), siteId = siteId, title = title, description = desc, priority = prio, status = "open", createdAt = created.toString(),
                    dueAt = Sla.estimateDue(prio, created).toString(), clientUpdatedAt = created.toString(), dirty = 1)
                app.db.tickets().upsert(t)
                app.db.field().upsertEvents(TicketEvent(uuid(), t.id, "created", mapOf("priority" to prio), now(), dirty = 1))
                SyncWorker.syncSoon(ctx); onDone()
            }
        }
    }
}

// ---------------- Ticket detail: start, media, signature, close with RCA ----------------
@Composable
fun TicketDetailScreen(app: SolarGuardApp, id: String, onBack: () -> Unit) {
    val ctx = LocalContext.current; val scope = rememberCoroutineScope()
    var t by remember { mutableStateOf<Ticket?>(null) }
    var events by remember { mutableStateOf(listOf<TicketEvent>()) }
    var closing by remember { mutableStateOf(false) }
    var cat by remember { mutableStateOf("equipment_failure") }; var cause by remember { mutableStateOf("") }
    var action by remember { mutableStateOf("") }; var rec by remember { mutableStateOf("") }
    suspend fun reload() { t = app.db.tickets().byId(id); events = app.db.field().events(id) }
    LaunchedEffect(id) { reload() }
    val ticket = t ?: return
    suspend fun update(new: Ticket, ev: String, d: Map<String, String> = emptyMap()) {
        app.db.tickets().upsert(new.copy(dirty = 1, clientUpdatedAt = now()))
        app.db.field().upsertEvents(TicketEvent(uuid(), id, ev, d, now(), dirty = 1))
        SyncWorker.syncSoon(ctx); reload()
    }
    Column(Modifier.padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        TextButton(onBack) { Text("← ${stringResource(R.string.tickets)}") }
        TicketCard(ticket) {}
        if (!ticket.description.isNullOrBlank()) Text(ticket.description)
        if (ticket.status != "closed") {
            if (ticket.status != "in_progress") BigButton("Start", Modifier.fillMaxWidth()) {
                scope.launch { update(ticket.copy(status = "in_progress", firstResponseAt = ticket.firstResponseAt ?: now()), "started") }
            }
            // Photo/video with automatic geo-tag + timestamp, saved to app-private storage, synced later
            PhotoCapture(app, ticketId = id, checklistId = null)
            SignaturePad(app, ticketId = id)
            BigButton(stringResource(R.string.close_ticket), Modifier.fillMaxWidth()) { closing = !closing }
            if (closing) {
                FilterChoice("Root cause category", cat, listOf("equipment_failure", "wear", "environmental", "installation", "load_growth", "operator_error", "grid_generator", "unknown")) { if (it.isNotEmpty()) cat = it }
                Text(cat.replace('_', ' '))
                OutlinedTextField(cause, { cause = it }, label = { Text(stringResource(R.string.root_cause)) }, Modifier.fillMaxWidth())
                OutlinedTextField(action, { action = it }, label = { Text(stringResource(R.string.corrective_action)) }, Modifier.fillMaxWidth())
                OutlinedTextField(rec, { rec = it }, label = { Text("Recommendations") }, Modifier.fillMaxWidth())
                BigButton(stringResource(R.string.save), Modifier.fillMaxWidth(), enabled = cause.isNotBlank() && action.isNotBlank()) {
                    scope.launch { update(ticket.copy(status = "closed", closedAt = now(), rootCauseCategory = cat, rootCause = cause, correctiveAction = action, recommendations = rec), "closed", mapOf("root_cause_category" to cat)); closing = false }
                }
            }
        } else Text("${stringResource(R.string.root_cause)}: ${ticket.rootCause}\n${stringResource(R.string.corrective_action)}: ${ticket.correctiveAction}")
        Text("Audit trail", style = MaterialTheme.typography.titleMedium)
        events.forEach { Text("${it.createdAt.take(16).replace('T', ' ')} · ${it.action}", style = MaterialTheme.typography.bodyMedium) }
    }
}

// ---------------- Digital preventive maintenance checklist (dynamic form from template) ----------------
@Composable
fun ChecklistScreen(app: SolarGuardApp) {
    val ctx = LocalContext.current; val scope = rememberCoroutineScope()
    var list by remember { mutableStateOf(listOf<Checklist>()) }
    var open by remember { mutableStateOf<Checklist?>(null) }
    var items by remember { mutableStateOf(listOf<ChecklistItem>()) }
    var focal by remember { mutableStateOf("") }
    LaunchedEffect(open) {
        list = app.db.field().dueOn(LocalDate.now().toString())
        open?.let { items = app.db.field().items(it.id); focal = it.focalPointName ?: "" }
    }
    val c = open
    if (c == null) {
        LazyColumn(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            item { Text(stringResource(R.string.todays_preventive), style = MaterialTheme.typography.titleLarge, color = Brand) }
            items(list) { Card(Modifier.fillMaxWidth().clickable { open = it }) { Text("${it.scheduledFor} · ${it.status}", Modifier.padding(20.dp)) } }
        }
    } else {
        LazyColumn(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item { TextButton({ open = null }) { Text("←") } }
            items(items.size) { i ->
                val it = items[i]
                fun save(n: ChecklistItem) { items = items.toMutableList().also { l -> l[i] = n }; scope.launch { app.db.field().upsertItems(n.copy(dirty = 1, clientUpdatedAt = now())); SyncWorker.syncSoon(ctx) } }
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(12.dp)) {
                        Text(it.label)
                        when (it.kind) {
                            "check" -> Row(verticalAlignment = Alignment.CenterVertically) { Checkbox(it.passed == true, { v -> save(it.copy(passed = v)) }, Modifier.size(56.dp)); Text("OK") }
                            "number" -> OutlinedTextField(it.value ?: "", { v -> save(it.copy(value = v)) }, singleLine = true)
                            else -> OutlinedTextField(it.value ?: "", { v -> save(it.copy(value = v)) }, minLines = 2)
                        }
                    }
                }
            }
            item { PhotoCapture(app, ticketId = null, checklistId = c.id) }
            item { OutlinedTextField(focal, { focal = it }, label = { Text(stringResource(R.string.signature) + " – name") }, Modifier.fillMaxWidth()) }
            item { SignaturePad(app, ticketId = null, checklistId = c.id) }
            item {
                BigButton("✓ Complete", Modifier.fillMaxWidth(), enabled = focal.isNotBlank()) {
                    scope.launch {
                        app.db.field().upsertChecklists(c.copy(status = "completed", completedAt = now(), focalPointName = focal, technicianId = app.session.userId, dirty = 1, clientUpdatedAt = now()))
                        SyncWorker.syncSoon(ctx); open = null
                    }
                }
            }
        }
    }
}

// ---------------- Spare parts request + manual monitoring reading ----------------
@Composable
fun PartsScreen(app: SolarGuardApp) {
    val ctx = LocalContext.current; val scope = rememberCoroutineScope()
    val parts by app.db.ref().parts().collectAsState(emptyList())
    val sites by app.db.ref().sites().collectAsState(emptyList())
    var partId by remember { mutableStateOf("") }; var qty by remember { mutableStateOf("1") }; var why by remember { mutableStateOf("") }
    var siteId by remember { mutableStateOf("") }; var soc by remember { mutableStateOf("") }; var soh by remember { mutableStateOf("") }
    var kwh by remember { mutableStateOf("") }; var alarms by remember { mutableStateOf("") }
    var msg by remember { mutableStateOf("") }
    LazyColumn(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item { Text(stringResource(R.string.request_part), style = MaterialTheme.typography.titleLarge, color = Brand) }
        item { FilterChoice("Part", partId, parts.map { it.id }, emptyLabel = "Part ▾", labelOf = { id -> parts.firstOrNull { it.id == id }?.let { p -> "${p.name} (${p.qty.toInt()})" } ?: id }) { partId = it } }
        item { FilterChoice("Site", siteId, sites.map { it.id }, emptyLabel = "Site ▾", labelOf = { id -> sites.firstOrNull { it.id == id }?.name ?: id }) { siteId = it } }
        item { OutlinedTextField(qty, { qty = it }, label = { Text(stringResource(R.string.quantity)) }, singleLine = true) }
        item { OutlinedTextField(why, { why = it }, label = { Text(stringResource(R.string.justification)) }, Modifier.fillMaxWidth(), minLines = 2) }
        item {
            BigButton(stringResource(R.string.save), Modifier.fillMaxWidth(), enabled = partId.isNotEmpty() && why.isNotBlank() && (qty.toDoubleOrNull() ?: 0.0) > 0) {
                scope.launch {
                    app.db.field().upsertRequests(PartRequest(uuid(), partId, null, siteId.ifEmpty { null }, qty.toDouble(), why, "requested", now(), dirty = 1))
                    SyncWorker.syncSoon(ctx); why = ""; msg = "Request saved – will sync automatically"
                }
            }
        }
        item { Text(msg, color = Ok) }
        item { HorizontalDivider() }
        item { Text(stringResource(R.string.record_reading), style = MaterialTheme.typography.titleLarge, color = Brand) }
        item { Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(soc, { soc = it }, label = { Text("SoC %") }, Modifier.weight(1f), singleLine = true)
            OutlinedTextField(soh, { soh = it }, label = { Text("SoH %") }, Modifier.weight(1f), singleLine = true)
            OutlinedTextField(kwh, { kwh = it }, label = { Text("kWh") }, Modifier.weight(1f), singleLine = true) } }
        item { OutlinedTextField(alarms, { alarms = it }, label = { Text("Alarms (comma separated)") }, Modifier.fillMaxWidth()) }
        item {
            BigButton(stringResource(R.string.save), Modifier.fillMaxWidth(), enabled = siteId.isNotEmpty()) {
                scope.launch {
                    app.db.field().upsertReadings(Reading(uuid(), siteId, now(), kwh.toDoubleOrNull(), soc.toDoubleOrNull(), soh.toDoubleOrNull(),
                        alarms = alarms.split(',').map { it.trim() }.filter { it.isNotEmpty() }, dirty = 1))
                    SyncWorker.syncSoon(ctx); soc = ""; soh = ""; kwh = ""; alarms = ""; msg = "Reading saved"
                }
            }
        }
    }
}
