package org.eis.solarguard.data

import java.time.DayOfWeek
import java.time.Instant
import java.time.ZoneOffset

/**
 * Client-side mirror of the server SLA engine so countdowns and "at risk"/"breached" badges work offline.
 * The server remains authoritative: `due_at` is recomputed on first sync and pulled back.
 *   Critical 6h · High 24h · Medium 2 working days · Low 3 working days (Sudan weekend: Fri + Sat)
 */
enum class SlaState { ON_TIME, AT_RISK, BREACHED, MET }

object Sla {
    private const val AT_RISK_RATIO = 0.75

    fun estimateDue(priority: String, created: Instant): Instant = when (priority) {
        "critical" -> created.plusSeconds(6 * 3600)
        "high" -> created.plusSeconds(24 * 3600)
        "medium" -> addWorkingDays(created, 2)
        else -> addWorkingDays(created, 3)
    }

    private fun addWorkingDays(from: Instant, days: Int): Instant {
        var t = from; var left = days
        while (left > 0) {
            t = t.plusSeconds(86400)
            val dow = t.atZone(ZoneOffset.UTC).dayOfWeek
            if (dow != DayOfWeek.FRIDAY && dow != DayOfWeek.SATURDAY) left--
        }
        return t
    }

    fun state(t: Ticket, now: Instant = Instant.now()): SlaState {
        val created = Instant.parse(t.createdAt)
        val due = Instant.parse(t.dueAt ?: estimateDue(t.priority, created).toString())
        if (t.status == "closed") return if (t.closedAt != null && Instant.parse(t.closedAt) <= due) SlaState.MET else SlaState.BREACHED
        if (now.isAfter(due)) return SlaState.BREACHED
        val used = (now.toEpochMilli() - created.toEpochMilli()).toDouble() / (due.toEpochMilli() - created.toEpochMilli()).coerceAtLeast(1)
        return if (used >= AT_RISK_RATIO) SlaState.AT_RISK else SlaState.ON_TIME
    }

    fun remainingMs(t: Ticket, now: Instant = Instant.now()): Long =
        Instant.parse(t.dueAt ?: estimateDue(t.priority, Instant.parse(t.createdAt)).toString()).toEpochMilli() - now.toEpochMilli()
}
