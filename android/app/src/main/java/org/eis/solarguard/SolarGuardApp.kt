package org.eis.solarguard

import android.app.Application
import org.eis.solarguard.data.AppDb
import org.eis.solarguard.data.Net
import org.eis.solarguard.data.Session
import org.eis.solarguard.sync.SyncWorker

class SolarGuardApp : Application() {
    lateinit var session: Session
    val db by lazy { AppDb.get(this) }
    val api by lazy { Net.api(session) }

    override fun onCreate() {
        super.onCreate()
        session = Session(this)
        SyncWorker.schedulePeriodic(this)   // automatic background sync whenever internet is available
    }
}
