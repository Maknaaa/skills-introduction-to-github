import { Router } from 'express';
import { q, audit } from '../db.js';
import { authenticate, requireRole, wrap } from '../auth.js';

export const sites = Router();
sites.use(authenticate);

// List with open-ticket counts and latest reading -> powers the "site performance overview"
sites.get('/', wrap(async (req, res) => {
  const { rows } = await q(`
    SELECT s.*,
      (SELECT count(*) FROM tickets t WHERE t.site_id=s.id AND t.status<>'closed')::int AS open_tickets,
      (SELECT count(*) FROM tickets t WHERE t.site_id=s.id AND t.status<>'closed' AND t.priority='critical')::int AS critical_tickets,
      (SELECT row_to_json(r) FROM (SELECT recorded_at,soc_pct,soh_pct,pv_power_kw,load_kw,alarms FROM readings
          WHERE site_id=s.id ORDER BY recorded_at DESC LIMIT 1) r) AS last_reading
    FROM sites s ORDER BY s.state, s.name`);
  res.json(rows);
}));

sites.post('/', requireRole('manager'), wrap(async (req, res) => {
  const b = req.body;
  if (!b.code || !b.name || !b.state) return res.status(400).json({ error: 'code, name, state required' });
  const { rows } = await q(
    `INSERT INTO sites(code,name,state,asset_powered,system_size,kwp,battery_kwh,inverter_kw,lat,lng,criticality,focal_point_name,focal_point_phone)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,COALESCE($11,'standard'),$12,$13) RETURNING *`,
    [b.code, b.name, b.state, b.asset_powered, b.system_size, b.kwp, b.battery_kwh, b.inverter_kw, b.lat, b.lng, b.criticality, b.focal_point_name, b.focal_point_phone]);
  audit(req.user.id, 'create', 'site', rows[0].id);
  res.status(201).json(rows[0]);
}));

sites.patch('/:id', requireRole('manager'), wrap(async (req, res) => {
  const f = ['name','state','asset_powered','system_size','kwp','battery_kwh','inverter_kw','lat','lng','criticality','focal_point_name','focal_point_phone','active'];
  const keys = f.filter((k) => k in req.body);
  if (!keys.length) return res.status(400).json({ error: 'Nothing to update' });
  const { rows } = await q(`UPDATE sites SET ${keys.map((k, i) => `${k}=$${i + 2}`).join(',')} WHERE id=$1 RETURNING *`,
    [req.params.id, ...keys.map((k) => req.body[k])]);
  if (!rows[0]) return res.status(404).json({ error: 'Not found' });
  audit(req.user.id, 'update', 'site', req.params.id, req.body);
  res.json(rows[0]);
}));

// ---- Equipment register ----
export const equipment = Router();
equipment.use(authenticate);
equipment.get('/', wrap(async (req, res) => {
  const { rows } = await q(`SELECT e.*, s.name AS site_name FROM equipment e JOIN sites s ON s.id=e.site_id
     WHERE ($1::uuid IS NULL OR e.site_id=$1) ORDER BY s.name, e.type`, [req.query.site_id || null]);
  res.json(rows);
}));
equipment.post('/', requireRole('manager'), wrap(async (req, res) => {
  const b = req.body;
  const { rows } = await q(
    `INSERT INTO equipment(site_id,type,system_type,make,model,serial,rating,installed_on,status)
     VALUES ($1,$2,COALESCE($3,'hybrid'),$4,$5,$6,$7,$8,COALESCE($9,'operational')) RETURNING *`,
    [b.site_id, b.type, b.system_type, b.make, b.model, b.serial, b.rating, b.installed_on, b.status]);
  audit(req.user.id, 'create', 'equipment', rows[0].id);
  res.status(201).json(rows[0]);
}));
equipment.patch('/:id', requireRole('manager', 'technician'), wrap(async (req, res) => {
  const { rows } = await q('UPDATE equipment SET status=COALESCE($2,status), make=COALESCE($3,make), model=COALESCE($4,model), serial=COALESCE($5,serial), rating=COALESCE($6,rating) WHERE id=$1 RETURNING *',
    [req.params.id, req.body.status, req.body.make, req.body.model, req.body.serial, req.body.rating]);
  if (!rows[0]) return res.status(404).json({ error: 'Not found' });
  audit(req.user.id, 'update', 'equipment', req.params.id, req.body);
  res.json(rows[0]);
}));
