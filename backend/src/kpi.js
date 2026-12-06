import { q } from './db.js';

const pct = (num, den) => (den > 0 ? Math.round((num / den) * 1000) / 10 : null);

export const KPI_TARGETS = {
  availability: 98, preventive_completion: 100, response_compliance: 98,
  resolution_compliance: 98, spare_parts_fill_rate: 98, reporting_timeliness: 100,
};

/** KPI values for [from, to) – formulas documented in docs/ARCHITECTURE.md §5 */
export async function computeKpis(from, to) {
  const p = [from, to];
  const [down, pm, resp, reso, fill, rep] = await Promise.all([
    q(`SELECT (SELECT count(*) FROM sites WHERE active)::int AS sites,
        COALESCE(sum(EXTRACT(EPOCH FROM (LEAST(COALESCE(closed_at, now()), $2) - GREATEST(created_at, $1)))/3600),0) AS hours
       FROM tickets WHERE priority='critical' AND type='corrective' AND created_at < $2 AND COALESCE(closed_at, now()) > $1`, p),
    q(`SELECT count(*)::int AS total, count(*) FILTER (WHERE status='completed' AND completed_at::date <= window_end)::int AS ok
       FROM preventive_checklists WHERE scheduled_for >= $1::date AND scheduled_for < $2::date AND window_end < now()::date + 1`, p),
    q(`SELECT count(*)::int AS total, count(*) FILTER (WHERE first_response_at IS NOT NULL AND first_response_at <= due_at)::int AS ok
       FROM tickets WHERE type='corrective' AND created_at >= $1 AND created_at < $2 AND (first_response_at IS NOT NULL OR due_at < now())`, p),
    q(`SELECT count(*)::int AS total, count(*) FILTER (WHERE closed_at <= due_at)::int AS ok
       FROM tickets WHERE type='corrective' AND status='closed' AND created_at >= $1 AND created_at < $2`, p),
    q(`SELECT count(*)::int AS total, count(*) FILTER (WHERE stock_ok)::int AS ok
       FROM spare_part_requests WHERE created_at >= $1 AND created_at < $2 AND status <> 'rejected'`, p),
    q(`SELECT count(*)::int AS total, count(*) FILTER (WHERE generated_at <= due_at)::int AS ok
       FROM reports WHERE due_at IS NOT NULL AND due_at >= $1 AND due_at < $2`, p),
  ]);
  const hours = (new Date(to) - new Date(from)) / 3600e3;
  const d = down.rows[0];
  const availability = d.sites > 0 ? Math.max(0, Math.round((1 - d.hours / (hours * d.sites)) * 10000) / 100) : null;
  return {
    from, to,
    availability,
    preventive_completion: pct(pm.rows[0].ok, pm.rows[0].total),
    response_compliance: pct(resp.rows[0].ok, resp.rows[0].total),
    resolution_compliance: pct(reso.rows[0].ok, reso.rows[0].total),
    spare_parts_fill_rate: pct(fill.rows[0].ok, fill.rows[0].total),
    reporting_timeliness: pct(rep.rows[0].ok, rep.rows[0].total),
    counts: { preventive: pm.rows[0], response: resp.rows[0], resolution: reso.rows[0], fill: fill.rows[0], reporting: rep.rows[0] },
    targets: KPI_TARGETS,
  };
}

export function monthRange(month) {
  const [y, m] = (month || new Date().toISOString().slice(0, 7)).split('-').map(Number);
  return [new Date(Date.UTC(y, m - 1, 1)).toISOString(), new Date(Date.UTC(y, m, 1)).toISOString()];
}
