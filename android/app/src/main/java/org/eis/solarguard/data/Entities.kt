package org.eis.solarguard.data

import androidx.room.*
import com.google.gson.annotations.SerializedName

/*
 * Offline store (Room/SQLite). Every syncable row has:
 *  - client-generated UUID `id`
 *  - `dirty` = 1 while the row has local changes not yet pushed (the sync OUTBOX)
 *  - `clientUpdatedAt` (epoch ms) used for last-writer-wins on mutable rows
 * Field names are mapped to the API's snake_case JSON with @SerializedName so rows can be
 * pushed/pulled by the generic SyncEngine without per-table DTOs. See /docs/SYNC.md.
 */

@Entity(tableName = "tickets")
data class Ticket(
    @PrimaryKey val id: String,
    val number: String? = null,
    @SerializedName("site_id") val siteId: String,
    @SerializedName("equipment_id") val equipmentId: String? = null,
    val type: String = "corrective",
    val title: String,
    val description: String? = null,
    val priority: String,                       // critical | high | medium | low
    val status: String = "open",                // open | assigned | in_progress | closed
    @SerializedName("assigned_to") val assignedTo: String? = null,
    @SerializedName("created_at") val createdAt: String,   // ISO-8601 UTC
    @SerializedName("due_at") val dueAt: String? = null,   // server-owned; local estimate until first sync
    @SerializedName("first_response_at") val firstResponseAt: String? = null,
    @SerializedName("closed_at") val closedAt: String? = null,
    @SerializedName("root_cause_category") val rootCauseCategory: String? = null,
    @SerializedName("root_cause") val rootCause: String? = null,
    @SerializedName("corrective_action") val correctiveAction: String? = null,
    val recommendations: String? = null,
    val seq: Long = 0,
    @SerializedName("client_updated_at") val clientUpdatedAt: String? = null,
    val dirty: Int = 0,
)

@Entity(tableName = "sites")
data class Site(
    @PrimaryKey val id: String, val code: String, val name: String, val state: String,
    @SerializedName("system_size") val systemSize: String? = null,
    val lat: Double? = null, val lng: Double? = null, val criticality: String = "standard",
    @SerializedName("focal_point_name") val focalPointName: String? = null,
    val seq: Long = 0,
)

@Entity(tableName = "spare_parts")
data class SparePart(
    @PrimaryKey val id: String, val sku: String, val name: String, val category: String,
    val qty: Double, @SerializedName("min_qty") val minQty: Double, val seq: Long = 0,
)

@Entity(tableName = "spare_part_requests")
data class PartRequest(
    @PrimaryKey val id: String,
    @SerializedName("part_id") val partId: String,
    @SerializedName("ticket_id") val ticketId: String? = null,
    @SerializedName("site_id") val siteId: String? = null,
    val qty: Double, val justification: String,
    val status: String = "requested",           // server-owned workflow – device can only create
    @SerializedName("created_at") val createdAt: String,
    val seq: Long = 0, val dirty: Int = 0,
)

@Entity(tableName = "readings")
data class Reading(
    @PrimaryKey val id: String,
    @SerializedName("site_id") val siteId: String,
    @SerializedName("recorded_at") val recordedAt: String,
    @SerializedName("energy_kwh") val energyKwh: Double? = null,
    @SerializedName("soc_pct") val socPct: Double? = null,
    @SerializedName("soh_pct") val sohPct: Double? = null,
    @SerializedName("pv_power_kw") val pvPowerKw: Double? = null,
    @SerializedName("load_kw") val loadKw: Double? = null,
    val alarms: List<String> = emptyList(),
    val seq: Long = 0, val dirty: Int = 0,
)

@Entity(tableName = "preventive_checklists")
data class Checklist(
    @PrimaryKey val id: String,
    @SerializedName("site_id") val siteId: String,
    @SerializedName("template_id") val templateId: String? = null,
    @SerializedName("scheduled_for") val scheduledFor: String,   // yyyy-MM-dd
    @SerializedName("window_end") val windowEnd: String,
    val status: String = "scheduled",
    @SerializedName("technician_id") val technicianId: String? = null,
    @SerializedName("completed_at") val completedAt: String? = null,
    @SerializedName("focal_point_name") val focalPointName: String? = null,
    val notes: String? = null,
    val seq: Long = 0,
    @SerializedName("client_updated_at") val clientUpdatedAt: String? = null,
    val dirty: Int = 0,
)

@Entity(tableName = "checklist_items")
data class ChecklistItem(
    @PrimaryKey val id: String,
    @SerializedName("checklist_id") val checklistId: String,
    val position: Int, val label: String, val kind: String = "check",   // check | number | text
    val value: String? = null, val passed: Boolean? = null, val comment: String? = null,
    val seq: Long = 0,
    @SerializedName("client_updated_at") val clientUpdatedAt: String? = null,
    val dirty: Int = 0,
)

/** Photo / video / signature. Metadata syncs first; the binary uploads later (uploaded=0 -> 1). */
@Entity(tableName = "media_attachments")
data class Media(
    @PrimaryKey val id: String,
    @SerializedName("ticket_id") val ticketId: String? = null,
    @SerializedName("checklist_id") val checklistId: String? = null,
    val kind: String, val mime: String? = null,
    val lat: Double? = null, val lng: Double? = null,                        // geo-tag
    @SerializedName("taken_at") val takenAt: String,                          // timestamp
    val localPath: String? = null,                                 // app-private file
    val uploaded: Int = 0,
    val seq: Long = 0, val dirty: Int = 0,
)

@Entity(tableName = "ticket_events")
data class TicketEvent(
    @PrimaryKey val id: String,
    @SerializedName("ticket_id") val ticketId: String,
    val action: String, val details: Map<String, String> = emptyMap(),
    @SerializedName("created_at") val createdAt: String,
    val seq: Long = 0, val dirty: Int = 0,
)

@Entity(tableName = "sync_state")
data class SyncState(@PrimaryKey val key: String, val value: String)
