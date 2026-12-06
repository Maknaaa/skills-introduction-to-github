// Offline sync endpoint – see docs/SYNC.md
import { Router } from 'express';
import { tx } from '../db.js';
import { authenticate, wrap } from '../auth.js';
import { computeDueAt } from '../sla.js';

export const sync = Router();
sync.use(authenticate);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = 500;

// Tables the device may push. 'lww' = last-writer-wins on client_updated_at, 'append' = insert-if-absent.
// `update` lists the only columns a device may change on an existing row (server owns the rest).
const PUSH = {
  tickets: {
    mode: 'lww', roles: ['technician', 'manager'],
    insert: ['site_id', 'equipment_id', 'type', 'title', 'description', 'priority', 'status', 'reported_by', 'assigned_to', 'created_at', 'due_at',
      'first_response_at', 'closed_at', 'root_cause_category', 'root_cause', 'corrective_action', 'recommendations'],
    update: ['status', 'first_response_at', 'closed_at', 'root_cause_category', 'root_cause', 'corrective_action', 'recommendations', 'description'],
    owner: '(t.assigned_to=$USER OR t.reported_by=$USER)',
  },
  preventive_checklists: { mode: 'lww', roles: ['technician', 'manager'], insert: ['site_id', 'template_id', 'scheduled_for', 'window_end', 'status', 'technician_id', 'completed_at', 'focal_point_name', 'notes'],
    update: ['status', 'completed_at', 'focal_point_name', 'notes'], owner: '(t.technician_id=$USER OR t.technician_id IS NULL)' },
  checklist_items: { mode: 'lww', roles: ['technician', 'manager'], insert: ['checklist_id', 'position', 'label', 'kind', 'value', 'passed', 'comment'], update: ['value', 'passed', 'comment'] },
  spare_part_requests: { mode: 'append', roles: ['technician', 'manager'], insert: ['part_id', 'ticket_id', 'site_id', 'requested_by', 'qty', 'justification', 'created_at'] },
  readings: { mode: 'append', roles: ['technician', 'manager'], insert: ['site_id', 'equipment_id', 'recorded_at', 'energy_kwh', 'soc_pct', 'soh_pct', 'pv_power_kw', 'load_kw', 'alarms', 'user_id'] },
  ticket_events: { mode: 'append', roles: ['technician', 'manager'], insert: ['ticket_id', 'user_id', 'action', 'details', 'created_at'] },
  media_attachments: { mode: 'append', roles: ['technician', 'manager'], insert: ['ticket_id', 'checklist_id', 'kind', 'mime', 'lat', 'lng', 'taken_at', 'user_id'] },
};
// Pull-only reference data
const REFERENCE = ['sites', 'equipment', 'checklist_templates', 'spare_parts'];
const PULL_ORDER = [...REFERENCE, 'tickets', 'ticket_events', 'preventive_checklists', 'checklist_items', 'spare_part_requests', 'readings', 'media_attachments'];
const PULL_COLS = { media_attachments: 'id,ticket_id,checklist_id,kind,mime,lat,lng,taken_at,user_id,(storage_key IS NOT NULL) AS uploaded,seq' };

async function pushRow(c, table, cfg, row, user) {
  if (!UUID.test(row.id || '')) return { id: row.id, reason: 'bad id' };
  const r = { ...row };
  const now = new Date();
  // clamp device clock skew
  let cua = r.client_updated_at ? new Date(r.client_updated_at) : now;
  if (isNaN(cua) || cua.getTime() > now.getTime() + 5 * 60e3) cua = now;

  // server-owned / forced fields
  if (table === 'tickets') {
    r.reported_by = user.id;
    r.created_at = r.created_at ? new Date(Math.min(new Date(r.created_at), now)) : now;
    if (!['critical', 'high', 'medium', 'low'].includes(r.priority)) return { id: r.id, reason: 'bad priority' };
    r.due_at = computeDueAt(r.priority, r.created_at); // device cannot set its own SLA
    if (r.status === 'closed' && !(r.root_cause_category && r.root_cause && r.corrective_action)) return { id: r.id, reason: 'root cause required to close' };
    if (r.status === 'closed' && !r.closed_at) r.closed_at = cua;
  }
  if (['readings', 'ticket_events', 'media_attachments', 'spare_part_requests'].includes(table)) r.user_id = user.id;
  if (table === 'spare_part_requests') { r.requested_by = user.id; delete r.user_id; }
  if (table === 'preventive_checklists' && r.status === 'completed' && !r.completed_at) r.completed_at = cua;

  const cols = cfg.insert.filter((k) => r[k] !== undefined && !(table === 'spare_part_requests' && k === 'user_id'));
  const vals = cols.map((k) => (r[k] !== null && typeof r[k] === 'object' && !Array.isArray(r[k]) && !(r[k] instanceof Date) ? JSON.stringify(r[k]) : r[k]));
  const ph = cols.map((_, i) => `$${i + 3}`);
  let sql = `INSERT INTO ${table} AS t (id${cfg.mode === 'lww' ? ',client_updated_at' : ''}${cols.length ? ',' + cols.join(',') : ''}) VALUES ($1${cfg.mode === 'lww' ? ',$2' : ''}`;
  const params = [r.id];
  if (cfg.mode === 'lww') params.push(cua);
  // placeholders re-based because id/(cua) come first
  const base = params.length;
  sql += cols.map((_, i) => `,$${base + i + 1}`).join('') + ')';
  params.push(...vals);
  if (cfg.mode === 'append') {
    if (table === 'spare_part_requests') {
      // stock_ok computed server side at insert time
      sql = sql.replace(') VALUES', ',stock_ok) VALUES').replace(/\)$/, `,(SELECT qty >= $${base + cols.indexOf('qty') + 1} FROM spare_parts WHERE id=$${base + cols.indexOf('part_id') + 1}))`);
    }
    sql += ' ON CONFLICT (id) DO NOTHING RETURNING id';
  } else {
    const upd = cfg.update.filter((k) => cols.includes(k));
    const set = [...upd.map((k) => `${k}=EXCLUDED.${k}`), 'client_updated_at=EXCLUDED.client_updated_at'].join(',');
    const own = user.role === 'manager' || !cfg.owner ? '' : ` AND ${cfg.owner.replaceAll('$USER', `'${user.id}'`)}`;
    // closed tickets are final: a stale device cannot reopen them
    const frozen = table === 'tickets' ? " AND t.status<>'closed'" : '';
    sql += ` ON CONFLICT (id) DO UPDATE SET ${set} WHERE t.client_updated_at < EXCLUDED.client_updated_at${own}${frozen} RETURNING id`;
  }
  await c.query('SAVEPOINT row');
  try {
    const res = await c.query(sql, params);
    await c.query('RELEASE SAVEPOINT row');
    if (!res.rows[0]) return cfg.mode === 'append' ? null /* duplicate = already applied, fine */ : { id: r.id, reason: 'server version is newer or not owner' };
    return null;
  } catch (e) {
    await c.query('ROLLBACK TO SAVEPOINT row');
    return { id: r.id, reason: e.code === '23503' ? 'unknown reference' : e.message.slice(0, 120) };
  }
}

sync.post('/', wrap(async (req, res) => {
  const { cursor = '0', changes = {} } = req.body || {};
  if (!/^\d+$/.test(String(cursor))) return res.status(400).json({ error: 'bad cursor' });
  const rejected = []; const applied = {};

  await tx(async (c) => {
    for (const [table, rows] of Object.entries(changes)) {
      const cfg = PUSH[table];
      if (!cfg) { rejected.push({ table, reason: 'table not writable' }); continue; }
      if (req.user.role !== 'admin' && !cfg.roles.includes(req.user.role)) { rejected.push({ table, reason: 'role not allowed' }); continue; }
      applied[table] = 0;
      for (const row of rows) {
        const rej = await pushRow(c, table, cfg, row, req.user);
        if (rej) rejected.push({ table, ...rej }); else applied[table]++;
      }
    }
  });

  // Pull. Server state is returned after the push, so winners/losers converge in one round-trip.
  const out = {}; let max = BigInt(cursor); let hasMore = false;
  const { pool } = await import('../db.js');
  for (const table of PULL_ORDER) {
    const { rows } = await pool.query(`SELECT ${PULL_COLS[table] || '*'} FROM ${table} WHERE seq > $1 ORDER BY seq LIMIT ${PAGE + 1}`, [cursor]);
    if (rows.length > PAGE) { hasMore = true; rows.pop(); }
    out[table] = rows;
    // cursor only advances to the lowest page edge if any table has more, to avoid skipping rows
  }
  const edges = PULL_ORDER.map((t) => out[t]).filter((r) => r.length).map((r) => BigInt(r[r.length - 1].seq));
  if (edges.length) max = hasMore ? edges.reduce((a, b) => (a < b ? a : b)) : edges.reduce((a, b) => (a > b ? a : b));
  // when paging, drop rows beyond the cursor we report so the next call re-sends them
  if (hasMore) for (const t of PULL_ORDER) out[t] = out[t].filter((r) => BigInt(r.seq) <= max);
  // never leak password hashes (users are not part of sync); media binary fetched separately
  res.json({ cursor: max.toString(), hasMore, applied, rejected, changes: out });
}));
