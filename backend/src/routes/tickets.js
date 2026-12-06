import { Router } from 'express';
import { q, tx, audit } from '../db.js';
import { authenticate, requireRole, wrap } from '../auth.js';
import { computeDueAt, withSla } from '../sla.js';

export const tickets = Router();
tickets.use(authenticate);

const BASE = `SELECT t.*, s.name AS site_name, s.state AS site_state, e.type AS equipment_type,
   ru.name AS reported_by_name, au.name AS assigned_to_name
   FROM tickets t JOIN sites s ON s.id=t.site_id LEFT JOIN equipment e ON e.id=t.equipment_id
   LEFT JOIN users ru ON ru.id=t.reported_by LEFT JOIN users au ON au.id=t.assigned_to`;

const event = (c, ticketId, userId, action, details = {}) =>
  c.query('INSERT INTO ticket_events(ticket_id,user_id,action,details) VALUES ($1,$2,$3,$4)', [ticketId, userId, action, details]);

tickets.get('/', wrap(async (req, res) => {
  const { status, priority, site_id, assigned_to, mine } = req.query;
  const p = []; const w = [];
  const add = (cond, v) => { p.push(v); w.push(cond.replaceAll('?', `$${p.length}`)); };
  if (status === 'open') w.push("t.status<>'closed'"); else if (status) add('t.status=?', status);
  if (priority) add('t.priority=?', priority);
  if (site_id) add('t.site_id=?', site_id);
  if (assigned_to) add('t.assigned_to=?', assigned_to);
  if (mine) add('(t.assigned_to=? OR t.reported_by=?)', req.user.id);
  const sql = `${BASE} ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY (t.status='closed'), t.due_at LIMIT 500`;
  // the "mine" condition uses the same param twice
  const { rows } = await q(sql, p);
  res.json(rows.map(withSla));
}));

tickets.get('/:id', wrap(async (req, res) => {
  const { rows } = await q(`${BASE} WHERE t.id=$1`, [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Not found' });
  const [ev, media, parts] = await Promise.all([
    q('SELECT e.*, u.name AS user_name FROM ticket_events e LEFT JOIN users u ON u.id=e.user_id WHERE ticket_id=$1 ORDER BY e.created_at', [req.params.id]),
    q('SELECT id,kind,mime,lat,lng,taken_at,(storage_key IS NOT NULL) AS uploaded FROM media_attachments WHERE ticket_id=$1 ORDER BY taken_at', [req.params.id]),
    q('SELECT r.*, p.name AS part_name FROM spare_part_requests r JOIN spare_parts p ON p.id=r.part_id WHERE ticket_id=$1', [req.params.id]),
  ]);
  res.json({ ...withSla(rows[0]), events: ev.rows, media: media.rows, parts: parts.rows });
}));

tickets.post('/', requireRole('technician', 'manager'), wrap(async (req, res) => {
  const b = req.body;
  if (!b.site_id || !b.title || !b.priority) return res.status(400).json({ error: 'site_id, title, priority required' });
  if (!['critical', 'high', 'medium', 'low'].includes(b.priority)) return res.status(400).json({ error: 'Bad priority' });
  const created = new Date();
  const t = await tx(async (c) => {
    const { rows } = await c.query(
      `INSERT INTO tickets(site_id,equipment_id,type,title,description,priority,reported_by,assigned_to,status,created_at,due_at)
       VALUES ($1,$2,COALESCE($3,'corrective'),$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [b.site_id, b.equipment_id || null, b.type, b.title, b.description, b.priority, req.user.id, b.assigned_to || null,
       b.assigned_to ? 'assigned' : 'open', created, computeDueAt(b.priority, created)]);
    await event(c, rows[0].id, req.user.id, 'created', { priority: b.priority });
    return rows[0];
  });
  res.status(201).json(withSla(t));
}));

tickets.post('/:id/assign', requireRole('manager'), wrap(async (req, res) => {
  const t = await tx(async (c) => {
    const { rows } = await c.query(
      `UPDATE tickets SET assigned_to=$2, status=CASE WHEN status='open' THEN 'assigned' ELSE status END, client_updated_at=now() WHERE id=$1 AND status<>'closed' RETURNING *`,
      [req.params.id, req.body.user_id]);
    if (rows[0]) await event(c, req.params.id, req.user.id, 'assigned', { to: req.body.user_id });
    return rows[0];
  });
  if (!t) return res.status(404).json({ error: 'Ticket not found or closed' });
  res.json(withSla(t));
}));

// start / respond: records first response time (response-compliance KPI)
tickets.post('/:id/start', requireRole('technician', 'manager'), wrap(async (req, res) => {
  const t = await tx(async (c) => {
    const { rows } = await c.query(
      `UPDATE tickets SET status='in_progress', first_response_at=COALESCE(first_response_at, now()), assigned_to=COALESCE(assigned_to,$2), client_updated_at=now()
       WHERE id=$1 AND status<>'closed' RETURNING *`, [req.params.id, req.user.id]);
    if (rows[0]) await event(c, req.params.id, req.user.id, 'started');
    return rows[0];
  });
  if (!t) return res.status(404).json({ error: 'Ticket not found or closed' });
  res.json(withSla(t));
}));

tickets.post('/:id/comment', requireRole('technician', 'manager'), wrap(async (req, res) => {
  await tx((c) => event(c, req.params.id, req.user.id, 'comment', { text: String(req.body.text || '').slice(0, 2000) }));
  res.status(201).json({ ok: true });
}));

tickets.post('/:id/close', requireRole('technician', 'manager'), wrap(async (req, res) => {
  const { root_cause_category, root_cause, corrective_action, recommendations } = req.body;
  if (!root_cause_category || !root_cause || !corrective_action) {
    return res.status(400).json({ error: 'Root-cause category, root cause and corrective action are required to close' });
  }
  const t = await tx(async (c) => {
    const { rows } = await c.query(
      `UPDATE tickets SET status='closed', closed_at=now(), first_response_at=COALESCE(first_response_at, now()),
         root_cause_category=$2, root_cause=$3, corrective_action=$4, recommendations=$5, client_updated_at=now()
       WHERE id=$1 AND status<>'closed' RETURNING *`,
      [req.params.id, root_cause_category, root_cause, corrective_action, recommendations || null]);
    if (rows[0]) await event(c, req.params.id, req.user.id, 'closed', { root_cause_category });
    return rows[0];
  });
  if (!t) return res.status(404).json({ error: 'Ticket not found or already closed' });
  audit(req.user.id, 'close', 'ticket', req.params.id);
  res.json(withSla(t));
}));
