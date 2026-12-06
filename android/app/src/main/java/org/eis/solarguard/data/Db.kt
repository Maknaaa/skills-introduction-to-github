package org.eis.solarguard.data

import android.content.Context
import androidx.room.*

class Converters {
    private val g = com.google.gson.Gson()
    @TypeConverter fun listToJson(v: List<String>?): String = g.toJson(v ?: emptyList<String>())
    @TypeConverter fun jsonToList(v: String?): List<String> = g.fromJson(v, Array<String>::class.java)?.toList() ?: emptyList()
    @TypeConverter fun mapToJson(v: Map<String, String>?): String = g.toJson(v ?: emptyMap<String, String>())
    @TypeConverter @Suppress("UNCHECKED_CAST")
    fun jsonToMap(v: String?): Map<String, String> = (g.fromJson(v, Map::class.java) as? Map<String, String>) ?: emptyMap()
}

@Dao
interface TicketDao {
    @Query("SELECT * FROM tickets WHERE status != 'closed' AND (:mine = 0 OR assignedTo = :userId) ORDER BY dueAt")
    suspend fun open(userId: String, mine: Int): List<Ticket>
    @Query("SELECT * FROM tickets WHERE (:status = '' OR status = :status) AND (:priority = '' OR priority = :priority) AND (:siteId = '' OR siteId = :siteId) ORDER BY (status = 'closed'), dueAt")
    fun filtered(status: String, priority: String, siteId: String): kotlinx.coroutines.flow.Flow<List<Ticket>>
    @Query("SELECT * FROM tickets WHERE id = :id") suspend fun byId(id: String): Ticket?
    @Query("SELECT * FROM tickets WHERE dirty = 1") suspend fun dirty(): List<Ticket>
    @Query("SELECT count(*) FROM tickets WHERE dirty = 1") suspend fun dirtyCount(): Int
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun upsert(vararg t: Ticket)
}

@Dao
interface RefDao {
    @Query("SELECT * FROM sites ORDER BY name") fun sites(): kotlinx.coroutines.flow.Flow<List<Site>>
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun upsertSites(s: List<Site>)
    @Query("SELECT * FROM spare_parts ORDER BY category, name") fun parts(): kotlinx.coroutines.flow.Flow<List<SparePart>>
    @Query("SELECT * FROM spare_parts WHERE qty <= minQty") suspend fun lowStock(): List<SparePart>
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun upsertParts(p: List<SparePart>)
}

@Dao
interface FieldDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun upsertRequests(vararg r: PartRequest)
    @Query("SELECT * FROM spare_part_requests WHERE dirty = 1") suspend fun dirtyRequests(): List<PartRequest>
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun upsertReadings(vararg r: Reading)
    @Query("SELECT * FROM readings WHERE dirty = 1") suspend fun dirtyReadings(): List<Reading>
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun upsertChecklists(vararg c: Checklist)
    @Query("SELECT * FROM preventive_checklists WHERE scheduledFor = :day AND status != 'completed'") suspend fun dueOn(day: String): List<Checklist>
    @Query("SELECT * FROM preventive_checklists WHERE dirty = 1") suspend fun dirtyChecklists(): List<Checklist>
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun upsertItems(vararg i: ChecklistItem)
    @Query("SELECT * FROM checklist_items WHERE checklistId = :id ORDER BY position") suspend fun items(id: String): List<ChecklistItem>
    @Query("SELECT * FROM checklist_items WHERE dirty = 1") suspend fun dirtyItems(): List<ChecklistItem>
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun upsertMedia(vararg m: Media)
    @Query("SELECT * FROM media_attachments WHERE dirty = 1") suspend fun dirtyMedia(): List<Media>
    @Query("SELECT * FROM media_attachments WHERE uploaded = 0 AND localPath IS NOT NULL AND dirty = 0") suspend fun pendingUploads(): List<Media>
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun upsertEvents(vararg e: TicketEvent)
    @Query("SELECT * FROM ticket_events WHERE dirty = 1") suspend fun dirtyEvents(): List<TicketEvent>
    @Query("SELECT * FROM ticket_events WHERE ticketId = :id ORDER BY createdAt") suspend fun events(id: String): List<TicketEvent>
}

@Dao
interface StateDao {
    @Query("SELECT value FROM sync_state WHERE `key` = :k") suspend fun get(k: String): String?
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun put(s: SyncState)
}

@Database(
    entities = [Ticket::class, Site::class, SparePart::class, PartRequest::class, Reading::class, Checklist::class,
        ChecklistItem::class, Media::class, TicketEvent::class, SyncState::class],
    version = 1, exportSchema = false,
)
@TypeConverters(Converters::class)
abstract class AppDb : RoomDatabase() {
    abstract fun tickets(): TicketDao
    abstract fun ref(): RefDao
    abstract fun field(): FieldDao
    abstract fun state(): StateDao

    companion object {
        @Volatile private var inst: AppDb? = null
        // Room file lives in app-private storage. For full at-rest encryption plug SQLCipher via
        // openHelperFactory(SupportOpenHelperFactory(passphrase)) – passphrase from Android Keystore.
        fun get(c: Context) = inst ?: synchronized(this) {
            inst ?: Room.databaseBuilder(c.applicationContext, AppDb::class.java, "solarguard.db").build().also { inst = it }
        }
    }
}
