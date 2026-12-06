import { Router } from 'express';
import { q, tx, audit } from '../db.js';
import { authenticate, requireRole, wrap } from '../auth.js';

export const parts = Router();
parts.use(authenticate);

// Stock list with low-stock flag
parts.get('/', wrap(async (req, res) => {
  const { rows } = await q(`SELECT *, (qty <= min_qty) AS low_stock FROM spare_parts
    WHERE ($1::text IS NULL OR category=$1) ORDER BY category, name`, [req.query.category || null]);
  res.json(rows);
}));
parts.get('/low-stock', wrap(async (req, res) => {
  const { rows } = await q('SELECT * FROM spare_parts WHERE qty <= min_qty ORDER BY qty - min_qty');
  res.json(rows);
}));

parts.post('/', requireRole('storekeeper'), wrap(async (req, res) => {
  const b = req.body;
  const { rows } = await q(`INSERT INTO spare_parts(sku,name,category,spec,unit,qty,min_qty,unit_price) VALUES ($1,$2,$3,$4,COALESCE($5,'No'),COALESCE($6,0),COALESCE($7,1),$8) RETURNING *`,
    [b.sku, b.name, b.category, b.spec, b.unit, b.qty, b.min_qty, b.unit_price]);
  res.status(201).json(rows[0]);
}));

// Stock in / adjustment by storekeeper (goods received, stock-take)
parts.post('/:id/stock', requireRole('storekeeper'), wrap(async (req, res) => {
  const { type, qty, note } = req.body;
  if (!['in', 'adjust'].includes(type) || !(qty > 0 || type === 'adjust')) return res.status(400).json({ error: 'type in|adjust and qty required' });
  const r = await tx(async (c) => {
    const delta = type === 'in' ? Number(qty) : Number(qty) - 0; // adjust: qty is a signed delta
    const { rows } = await c.query('UPDATE spare_parts SET qty = qty + $2 WHERE id=$1 AND qty + $2 >= 0 RETURNING *', [req.params.id, delta]);
    if (!rows[0]) return null;
    await c.query('INSERT INTO stock_transactions(part_id,type,qty,user_id,note) VALUES ($1,$2,$3,$4,$5)', [req.params.id, type, delta, req.user.id, note]);
    return rows[0];
  });
  if (!r) return res.status(400).json({ error: 'Part not found or would go negative' });
  audit(req.user.id, `stock_${type}`, 'spare_part', req.params.id, { qty });
  res.json(r);
}));

parts.get('/transactions', wrap(async (req, res) => {
  const { rows } = await q(`SELECT x.*, p.name AS part_name, t.number AS ticket_number, u.name AS user_name
    FROM stock_transactions x JOIN spare_parts p ON p.id=x.part_id LEFT JOIN tickets t ON t.id=x.ticket_id LEFT JOIN users u ON u.id=x.user_id
    WHERE ($1::uuid IS NULL OR x.ticket_id=$1) ORDER BY x.created_at DESC LIMIT 300`, [req.query.ticket_id || null]);
  res.json(rows);
}));

// ---- Request workflow: requested -> manager_approved -> unicef_approved -> issued ----
export const requests = Router();
requests.use(authenticate);

requests.get('/', wrap(async (req, res) => {
  const { rows } = await q(`SELECT r.*, p.name AS part_name, p.qty AS stock_qty, s.name AS site_name, t.number AS ticket_number,
      ru.name AS requested_by_name FROM spare_part_requests r JOIN spare_parts p ON p.id=r.part_id
      LEFT JOIN sites s ON s.id=r.site_id LEFT JOIN tickets t ON t.id=r.ticket_id LEFT JOIN users ru ON ru.id=r.requested_by
      WHERE ($1::text IS NULL OR r.status=$1) ORDER BY r.created_at DESC LIMIT 300`, [req.query.status || null]);
  res.json(rows);
}));

requests.post('/', requireRole('technician', 'manager'), wrap(async (req, res) => {
  const { part_id, ticket_id, site_id, qty, justification } = req.body;
  if (!part_id || !(qty > 0) || !justification) return res.status(400).json({ error: 'part_id, qty>0 and justification required' });
  const { rows } = await q(`INSERT INTO spare_part_requests(part_id,ticket_id,site_id,requested_by,qty,justification,stock_ok)
    VALUES ($1,$2,$3,$4,$5,$6,(SELECT qty >= $5 FROM spare_parts WHERE id=$1)) RETURNING *`,
    [part_id, ticket_id || null, site_id || null, req.user.id, qty, justification]);
  res.status(201).json(rows[0]);
}));

// One endpoint per review step keeps the role rule explicit.
const step = (name, role, from, to, extra) => requests.post(`/:id/${name}`, requireRole(role), wrap(async (req, res) => {
  const reject = req.body.decision === 'reject';
  const { rows } = await q(`UPDATE spare_part_requests SET status=$3, ${extra}, client_updated_at=now() WHERE id=$1 AND status=$2 RETURNING *`,
    [req.params.id, from, reject ? 'rejected' : to, req.user.id, req.body.note || null]);
  if (!rows[0]) return res.status(409).json({ error: `Request must be in status ${from}` });
  audit(req.user.id, reject ? `${name}_reject` : name, 'spare_part_request', req.params.id);
  res.json(rows[0]);
}));
step('manager-review', 'manager', 'requested', 'manager_approved', 'manager_id=$4, manager_note=$5, manager_at=now()');
// UNICEF has its own role: admin passes requireRole by design, managers do NOT.
step('unicef-review', 'unicef', 'manager_approved', 'unicef_approved', 'unicef_id=$4, unicef_note=$5, unicef_at=now()');

requests.post('/:id/issue', requireRole('storekeeper'), wrap(async (req, res) => {
  const r = await tx(async (c) => {
    const { rows: [rq] } = await c.query("SELECT * FROM spare_part_requests WHERE id=$1 AND status='unicef_approved' FOR UPDATE", [req.params.id]);
    if (!rq) return { code: 409, error: 'Request must be UNICEF-approved' };
    const upd = await c.query('UPDATE spare_parts SET qty=qty-$2 WHERE id=$1 AND qty>=$2 RETURNING id', [rq.part_id, rq.qty]);
    if (!upd.rows[0]) return { code: 409, error: 'Insufficient stock' };
    await c.query("INSERT INTO stock_transactions(part_id,type,qty,ticket_id,request_id,user_id,note) VALUES ($1,'out',$2,$3,$4,$5,$6)",
      [rq.part_id, -rq.qty, rq.ticket_id, rq.id, req.user.id, 'Issued against request']);
    const { rows } = await c.query("UPDATE spare_part_requests SET status='issued', issued_by=$2, issued_at=now(), client_updated_at=now() WHERE id=$1 RETURNING *", [rq.id, req.user.id]);
    if (rq.ticket_id) await c.query("INSERT INTO ticket_events(ticket_id,user_id,action,details) VALUES ($1,$2,'part_issued',$3)", [rq.ticket_id, req.user.id, { part_id: rq.part_id, qty: rq.qty }]);
    return { row: rows[0] };
  });
  if (r.error) return res.status(r.code).json({ error: r.error });
  audit(req.user.id, 'issue', 'spare_part_request', req.params.id);
  res.json(r.row);
}));
