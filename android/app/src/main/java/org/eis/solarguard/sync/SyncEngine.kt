package org.eis.solarguard.sync

import android.content.Context
import com.google.gson.Gson
import com.google.gson.JsonObject
import org.eis.solarguard.data.*
import java.io.File
import java.time.Instant

/**
 * Offline sync (protocol in /docs/SYNC.md).
 *   1. PUSH outbox rows (dirty = 1) in one request
 *   2. PULL every row with seq > cursor (reference data + other people's changes)
 *   3. Mark pushed rows clean, upsert pulled rows, store the new cursor; loop while hasMore
 *   4. Upload pending media binaries separately (retry later if offline)
 */
class SyncEngine(private val ctx: Context, private val db: AppDb, private val api: ApiService) {
    private val gson = Gson()
    // local-only columns that must never be sent to the server
    private val localOnly = setOf("dirty", "localPath", "uploaded", "number", "seq")

    data class Result(val ok: Boolean, val pushed: Int, val rejected: Int, val error: String? = null)

    private fun clean(o: Any): JsonObject = gson.toJsonTree(o).asJsonObject.also { j ->
        localOnly.forEach { j.remove(it) }
        j.remove("number")
    }

    suspend fun run(): Result {
        var pushed = 0; var rejected = 0
        try {
            do {
                val f = db.field(); val t = db.tickets()
                val outbox = mapOf(
                    "tickets" to t.dirty(), "preventive_checklists" to f.dirtyChecklists(), "checklist_items" to f.dirtyItems(),
                    "spare_part_requests" to f.dirtyRequests(), "readings" to f.dirtyReadings(),
                    "ticket_events" to f.dirtyEvents(), "media_attachments" to f.dirtyMedia(),
                ).filterValues { it.isNotEmpty() }
                val changes = outbox.mapValues { (_, rows) -> rows.map { clean(it) } }
                val cursor = db.state().get("cursor") ?: "0"

                val res = api.sync(SyncReq(cursor, changes))
                pushed += outbox.values.sumOf { it.size }; rejected += res.rejected.size

                // Rejected rows lost last-writer-wins (or failed validation): drop local copy, server version is in this pull.
                // Everything else in the outbox was accepted -> clear dirty flag.
                markClean(outbox)
                applyPull(res.changes)
                db.state().put(SyncState("cursor", res.cursor))
                db.state().put(SyncState("lastSync", Instant.now().toString()))
                if (!res.hasMore) break
            } while (true)
            uploadMedia()
            return Result(true, pushed, rejected)
        } catch (e: Exception) {
            return Result(false, pushed, rejected, e.message)   // offline etc. – outbox untouched, WorkManager retries
        }
    }

    private suspend fun markClean(outbox: Map<String, List<Any>>) {
        val f = db.field()
        (outbox["tickets"] as? List<Ticket>)?.let { db.tickets().upsert(*it.map { r -> r.copy(dirty = 0) }.toTypedArray()) }
        (outbox["preventive_checklists"] as? List<Checklist>)?.let { f.upsertChecklists(*it.map { r -> r.copy(dirty = 0) }.toTypedArray()) }
        (outbox["checklist_items"] as? List<ChecklistItem>)?.let { f.upsertItems(*it.map { r -> r.copy(dirty = 0) }.toTypedArray()) }
        (outbox["spare_part_requests"] as? List<PartRequest>)?.let { f.upsertRequests(*it.map { r -> r.copy(dirty = 0) }.toTypedArray()) }
        (outbox["readings"] as? List<Reading>)?.let { f.upsertReadings(*it.map { r -> r.copy(dirty = 0) }.toTypedArray()) }
        (outbox["ticket_events"] as? List<TicketEvent>)?.let { f.upsertEvents(*it.map { r -> r.copy(dirty = 0) }.toTypedArray()) }
        (outbox["media_attachments"] as? List<Media>)?.let { f.upsertMedia(*it.map { r -> r.copy(dirty = 0) }.toTypedArray()) }
    }

    private suspend fun applyPull(ch: Map<String, List<JsonObject>>) {
        fun <T> parse(k: String, c: Class<T>) = ch[k].orEmpty().map { gson.fromJson(it, c) }
        val f = db.field()
        db.ref().upsertSites(parse("sites", Site::class.java))
        db.ref().upsertParts(parse("spare_parts", SparePart::class.java))
        parse("tickets", Ticket::class.java).forEach { s ->
            // never overwrite a newer un-pushed local edit
            val local = db.tickets().byId(s.id)
            if (local == null || local.dirty == 0) db.tickets().upsert(s.copy(dirty = 0))
        }
        parse("ticket_events", TicketEvent::class.java).forEach { f.upsertEvents(it.copy(dirty = 0)) }
        parse("preventive_checklists", Checklist::class.java).forEach { f.upsertChecklists(it.copy(dirty = 0)) }
        parse("checklist_items", ChecklistItem::class.java).forEach { f.upsertItems(it.copy(dirty = 0)) }
        parse("spare_part_requests", PartRequest::class.java).forEach { f.upsertRequests(it.copy(dirty = 0)) }
        parse("readings", Reading::class.java).forEach { f.upsertReadings(it.copy(dirty = 0)) }
        parse("media_attachments", Media::class.java).forEach { f.upsertMedia(it.copy(dirty = 0, uploaded = if (it.uploaded == 1) 1 else 0)) }
    }

    private suspend fun uploadMedia() {
        for (m in db.field().pendingUploads()) {
            val file = File(m.localPath ?: continue)
            if (!file.exists()) continue
            try {
                api.upload(m.id, Net.filePart(file, m.mime ?: "application/octet-stream"))
                db.field().upsertMedia(m.copy(uploaded = 1))
            } catch (_: Exception) { /* retry on next sync */ }
        }
    }
}
