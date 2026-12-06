package org.eis.solarguard.sync

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import androidx.core.app.NotificationCompat
import androidx.work.*
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import org.eis.solarguard.R
import org.eis.solarguard.data.*
import java.time.Instant
import java.util.concurrent.TimeUnit

/** Background sync: periodic (15 min) + one-shot after every local write + "Sync now" button. */
class SyncWorker(ctx: Context, p: WorkerParameters) : CoroutineWorker(ctx, p) {
    override suspend fun doWork(): Result {
        val session = Session(applicationContext)
        if (session.token == null) return Result.success()
        val api = Net.api(session)
        val res = SyncEngine(applicationContext, AppDb.get(applicationContext), api).run()
        SlaAlerts.check(applicationContext)
        return if (res.ok) Result.success() else Result.retry()   // exponential back-off while offline
    }

    companion object {
        private val online = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
        fun schedulePeriodic(ctx: Context) = WorkManager.getInstance(ctx).enqueueUniquePeriodicWork(
            "sync-periodic", ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES).setConstraints(online).build())
        /** Call after any local write, and from the Sync now button. */
        fun syncSoon(ctx: Context) = WorkManager.getInstance(ctx).enqueueUniqueWork(
            "sync-now", ExistingWorkPolicy.REPLACE,
            OneTimeWorkRequestBuilder<SyncWorker>().setConstraints(online)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS).build())
    }
}

/** Local SLA warnings – computed from due_at on the device so they fire with no connectivity. */
object SlaAlerts {
    private const val CH = "sla"
    suspend fun check(ctx: Context) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH, ctx.getString(R.string.notif_sla), NotificationManager.IMPORTANCE_HIGH))
        val s = Session(ctx)
        AppDb.get(ctx).tickets().open(s.userId ?: "", 1).forEach { t ->
            val st = Sla.state(t)
            if (st == SlaState.AT_RISK || st == SlaState.BREACHED) {
                nm.notify(t.id.hashCode(), NotificationCompat.Builder(ctx, CH).setSmallIcon(android.R.drawable.ic_dialog_alert)
                    .setContentTitle("${ctx.getString(R.string.notif_sla)}: ${t.number ?: t.title}")
                    .setContentText("${t.title} – ${st.name}").setOnlyAlertOnce(true).build())
            }
        }
    }
}

/** FCM: a push for a new critical ticket triggers an immediate sync and a heads-up notification. */
class PushService : FirebaseMessagingService() {
    override fun onMessageReceived(m: RemoteMessage) {
        SyncWorker.syncSoon(applicationContext)
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel("critical", getString(R.string.notif_critical), NotificationManager.IMPORTANCE_HIGH))
        nm.notify(Instant.now().hashCode(), NotificationCompat.Builder(this, "critical").setSmallIcon(android.R.drawable.ic_dialog_alert)
            .setContentTitle(m.notification?.title ?: getString(R.string.notif_critical)).setContentText(m.notification?.body).build())
    }
}
