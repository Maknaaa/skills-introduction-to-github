// SLA engine – ToR corrective maintenance turnaround times.
// Critical 6h · High 24h · Medium 2 working days · Low 3 working days.
// Sudan weekend = Friday (5) + Saturday (6).

export const SLA_HOURS = { critical: 6, high: 24 };
export const SLA_WORKDAYS = { medium: 2, low: 3 };
const AT_RISK_RATIO = 0.75;

const isWeekend = (d) => d.getUTCDay() === 5 || d.getUTCDay() === 6;

export function addWorkingDays(from, days) {
  const d = new Date(from);
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (!isWeekend(d)) left--;
  }
  return d;
}

export function computeDueAt(priority, createdAt = new Date()) {
  const start = new Date(createdAt);
  if (priority in SLA_HOURS) return new Date(start.getTime() + SLA_HOURS[priority] * 3600e3);
  if (priority in SLA_WORKDAYS) return addWorkingDays(start, SLA_WORKDAYS[priority]);
  throw new Error(`Unknown priority ${priority}`);
}

/** Derived SLA state for a ticket row. */
export function slaStatus(t, now = new Date()) {
  const created = new Date(t.created_at).getTime();
  const due = new Date(t.due_at).getTime();
  if (t.status === 'closed') {
    const closed = new Date(t.closed_at).getTime();
    return { state: closed <= due ? 'met' : 'breached', remaining_ms: null, pct_used: 100 };
  }
  const n = now.getTime();
  const pct = Math.min(999, Math.round(((n - created) / Math.max(1, due - created)) * 100));
  const state = n > due ? 'breached' : pct >= AT_RISK_RATIO * 100 ? 'at_risk' : 'on_time';
  return { state, remaining_ms: due - n, pct_used: pct };
}

export const withSla = (t) => ({ ...t, sla: slaStatus(t) });
