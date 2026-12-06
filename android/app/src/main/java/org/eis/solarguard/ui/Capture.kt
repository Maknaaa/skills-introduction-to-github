package org.eis.solarguard.ui

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import org.eis.solarguard.R
import org.eis.solarguard.SolarGuardApp
import org.eis.solarguard.data.Media
import org.eis.solarguard.sync.SyncWorker
import java.io.File
import java.time.Instant
import java.util.UUID
import kotlin.coroutines.resume

/** Last known / current GPS fix – works offline (GPS needs no data connection). */
@SuppressLint("MissingPermission")
suspend fun currentLocation(ctx: Context): Pair<Double, Double>? = suspendCancellableCoroutine { c ->
    val client = LocationServices.getFusedLocationProviderClient(ctx)
    client.getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, null)
        .addOnSuccessListener { l -> c.resume(l?.let { it.latitude to it.longitude }) }
        .addOnFailureListener { c.resume(null) }
}

/**
 * Photo capture with automatic geo-tag + timestamp. The file is stored in app-private storage; the metadata row
 * (lat/lng/taken_at) syncs first and the binary uploads when connectivity returns.
 */
@Composable
fun PhotoCapture(app: SolarGuardApp, ticketId: String?, checklistId: String?) {
    val ctx = LocalContext.current; val scope = rememberCoroutineScope()
    var pending by remember { mutableStateOf<Pair<String, File>?>(null) }
    var count by remember { mutableStateOf(0) }
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok ->
        val (id, file) = pending ?: return@rememberLauncherForActivityResult
        if (!ok) { file.delete(); return@rememberLauncherForActivityResult }
        scope.launch {
            val loc = currentLocation(ctx)                       // geo-tag
            app.db.field().upsertMedia(Media(id, ticketId, checklistId, "photo", "image/jpeg", loc?.first, loc?.second,
                Instant.now().toString(), localPath = file.absolutePath, dirty = 1))   // timestamp
            count++; SyncWorker.syncSoon(ctx)
        }
    }
    val perms = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { r ->
        if (r[Manifest.permission.CAMERA] == true) launchCamera(ctx, camera) { pending = it }
    }
    OutlinedButton(
        onClick = { perms.launch(arrayOf(Manifest.permission.CAMERA, Manifest.permission.ACCESS_FINE_LOCATION)) },
        modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp),
    ) { Text("📷 ${stringResource(R.string.capture_photo)}${if (count > 0) " · $count" else ""}") }
}

private fun launchCamera(ctx: Context, launcher: androidx.activity.result.ActivityResultLauncher<Uri>, remember: (Pair<String, File>) -> Unit) {
    val id = UUID.randomUUID().toString()
    val dir = File(ctx.filesDir, "media").apply { mkdirs() }          // app-private
    val file = File(dir, "$id.jpg")
    remember(id to file)
    launcher.launch(FileProvider.getUriForFile(ctx, "${ctx.packageName}.files", file))
}

/** Finger-drawn signature of the facility focal point; stored as PNG and synced as a `signature` attachment. */
@Composable
fun SignaturePad(app: SolarGuardApp, ticketId: String? = null, checklistId: String? = null) {
    val ctx = LocalContext.current; val scope = rememberCoroutineScope()
    val strokes = remember { mutableStateListOf<List<Offset>>() }
    var current by remember { mutableStateOf(listOf<Offset>()) }
    var saved by remember { mutableStateOf(false) }
    var size by remember { mutableStateOf(androidx.compose.ui.unit.IntSize.Zero) }
    Column {
        Text(stringResource(R.string.signature))
        Canvas(
            Modifier.fillMaxWidth().height(160.dp).border(2.dp, Brand)
                .onSizeChanged { size = it }
                .pointerInput(Unit) {
                    detectDragGestures(
                        onDragStart = { current = listOf(it) },
                        onDrag = { ch, _ -> current = current + ch.position },
                        onDragEnd = { strokes.add(current); current = emptyList(); saved = false },
                    )
                },
        ) {
            (strokes + listOf(current)).forEach { s ->
                val p = Path(); s.forEachIndexed { i, o -> if (i == 0) p.moveTo(o.x, o.y) else p.lineTo(o.x, o.y) }
                drawPath(p, Color.Black, style = Stroke(5f))
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton({ strokes.clear(); saved = false }, Modifier.heightIn(min = 56.dp)) { Text(stringResource(R.string.clear)) }
            Button({
                scope.launch {
                    val id = UUID.randomUUID().toString()
                    val file = File(File(ctx.filesDir, "media").apply { mkdirs() }, "$id.png")
                    renderSignaturePng(strokes.toList(), size.width.coerceAtLeast(1), size.height.coerceAtLeast(1), file)
                    val loc = currentLocation(ctx)
                    app.db.field().upsertMedia(Media(id, ticketId, checklistId, "signature", "image/png", loc?.first, loc?.second,
                        Instant.now().toString(), localPath = file.absolutePath, dirty = 1))
                    saved = true; SyncWorker.syncSoon(ctx)
                }
            }, enabled = strokes.isNotEmpty() && !saved, modifier = Modifier.heightIn(min = 56.dp)) { Text(if (saved) "✓" else stringResource(R.string.save)) }
        }
    }
}

private fun renderSignaturePng(strokes: List<List<Offset>>, w: Int, h: Int, out: File) {
    val bmp = android.graphics.Bitmap.createBitmap(w, h, android.graphics.Bitmap.Config.ARGB_8888)
    val c = android.graphics.Canvas(bmp); c.drawColor(android.graphics.Color.WHITE)
    val paint = android.graphics.Paint().apply { color = android.graphics.Color.BLACK; strokeWidth = 5f; style = android.graphics.Paint.Style.STROKE; isAntiAlias = true }
    strokes.forEach { s -> val p = android.graphics.Path(); s.forEachIndexed { i, o -> if (i == 0) p.moveTo(o.x, o.y) else p.lineTo(o.x, o.y) }; c.drawPath(p, paint) }
    out.outputStream().use { bmp.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
}
