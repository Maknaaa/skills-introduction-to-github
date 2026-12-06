// Readings (monitoring), preventive checklists and media – REST access for the web dashboard
// and for online mobile use. Offline devices use /api/sync for the same tables.
import { Router } from 'express';
import multer from 'multer';
import { q, tx } from '../db.js';
import { authenticate, requireRole, wrap } from '../auth.js';
import { saveFile, readFile } from '../storage.js';

export const readings = Router();
readings.use(authenticate);
readings.get('/', wrap(async (req, res) => {
  const { rows } = await q(`SELECT r.*, s.name AS site_name FROM readings r JOIN sites s ON s.id=r.site_id
    WHERE ($1::uuid IS NULL OR r.site_id=$1) ORDER BY recorded_at DESC LIMIT $2`, [req.query.site_id || null, Math.min(Number(req.query.limit) || 100, 1000)]);
  res.json(rows);
}));
readings.post('/', requireRole('technician', 'manager'), wrap(async (req, res) => {
  const b = req.body;
  if (!b.site_id) return res.status(400).json({ error: 'site_id required' });
  const { rows } = await q(`INSERT INTO readings(site_id,equipment_id,recorded_at,energy_kwh,soc_pct,soh_pct,pv_power_kw,load_kw,alarms,user_id)
    VALUES ($1,$2,COALESCE($3,now()),$4,$5,$6,$7,$8,COALESCE($9,'{}'),$10) RETURNING *`,
    [b.site_id, b.equipment_id || null, b.recorded_at, b.energy_kwh, b.soc_pct, b.soh_pct, b.pv_power_kw, b.load_kw, b.alarms, req.user.id]);
  res.status(201).json(rows[0]);
}));
// Time series for charts
readings.get('/series/:siteId', wrap(async (req, res) => {
  const { rows } = await q(`SELECT recorded_at, energy_kwh, soc_pct, soh_pct, pv_power_kw, load_kw FROM readings
    WHERE site_id=$1 AND recorded_at > now() - interval '30 days' ORDER BY recorded_at`, [req.params.siteId]);
  res.json(rows);
}));

// Placeholder for future inverter/BMS platform push (Victron VRM, Deye, Growatt, ...): API-key protected.
export const integrations = Router();
integrations.post('/readings', wrap(async (req, res) => {
  if (!process.env.INTEGRATION_API_KEY || req.headers['x-api-key'] !== process.env.INTEGRATION_API_KEY) return res.status(401).json({ error: 'Bad API key' });
  const items = Array.isArray(req.body) ? req.body : [req.body];
  for (const b of items) {
    await q(`INSERT INTO readings(site_id,equipment_id,recorded_at,energy_kwh,soc_pct,soh_pct,pv_power_kw,load_kw,alarms,source)
      VALUES ($1,$2,COALESCE($3,now()),$4,$5,$6,$7,$8,COALESCE($9,'{}'),'api')`,
      [b.site_id, b.equipment_id || null, b.recorded_at, b.energy_kwh, b.soc_pct, b.soh_pct, b.pv_power_kw, b.load_kw, b.alarms]);
  }
  res.status(201).json({ inserted: items.length });
}));

// ---- Checklists ----
export const checklists = Router();
checklists.use(authenticate);
checklists.get('/templates', wrap(async (req, res) => res.json((await q('SELECT * FROM checklist_templates WHERE active ORDER BY system_type')).rows)));
checklists.get('/', wrap(async (req, res) => {
  const { rows } = await q(`SELECT c.*, s.name AS site_name, t.name AS template_name, u.name AS technician_name FROM preventive_checklists c
    JOIN sites s ON s.id=c.site_id LEFT JOIN checklist_templates t ON t.id=c.template_id LEFT JOIN users u ON u.id=c.technician_id
    WHERE ($1::text IS NULL OR c.status=$1) ORDER BY c.scheduled_for DESC LIMIT 300`, [req.query.status || null]);
  res.json(rows);
}));
checklists.get('/:id', wrap(async (req, res) => {
  const c = (await q('SELECT * FROM preventive_checklists WHERE id=$1', [req.params.id])).rows[0];
  if (!c) return res.status(404).json({ error: 'Not found' });
  res.json({ ...c, items: (await q('SELECT * FROM checklist_items WHERE checklist_id=$1 ORDER BY position', [c.id])).rows });
}));
// Schedule a visit: instantiates items from the template (dynamic form per system type)
checklists.post('/', requireRole('manager'), wrap(async (req, res) => {
  const { site_id, template_id, scheduled_for, window_end, technician_id } = req.body;
  const tpl = (await q('SELECT * FROM checklist_templates WHERE id=$1', [template_id])).rows[0];
  if (!site_id || !tpl || !scheduled_for) return res.status(400).json({ error: 'site_id, template_id, scheduled_for required' });
  const out = await tx(async (c) => {
    const { rows: [cl] } = await c.query('INSERT INTO preventive_checklists(site_id,template_id,scheduled_for,window_end,technician_id) VALUES ($1,$2,$3,COALESCE($4,$3),$5) RETURNING *',
      [site_id, template_id, scheduled_for, window_end, technician_id || null]);
    for (const [i, it] of tpl.items.entries()) {
      await c.query('INSERT INTO checklist_items(checklist_id,position,label,kind) VALUES ($1,$2,$3,$4)', [cl.id, i, it.label, it.kind || 'check']);
    }
    return cl;
  });
  res.status(201).json(out);
}));

// ---- Media (binary) ----
export const media = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 60 * 1024 * 1024 } });
media.use(authenticate);
media.post('/', requireRole('technician', 'manager'), wrap(async (req, res) => {
  const b = req.body;
  const { rows } = await q(`INSERT INTO media_attachments(id,ticket_id,checklist_id,kind,mime,lat,lng,taken_at,user_id)
    VALUES (COALESCE($1,gen_random_uuid()),$2,$3,$4,$5,$6,$7,COALESCE($8,now()),$9) ON CONFLICT (id) DO NOTHING RETURNING *`,
    [b.id, b.ticket_id || null, b.checklist_id || null, b.kind, b.mime, b.lat, b.lng, b.taken_at, req.user.id]);
  res.status(201).json(rows[0] || { id: b.id });
}));
media.put('/:id/file', requireRole('technician', 'manager'), upload.single('file'), wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'file field required' });
  const key = await saveFile(req.params.id, req.file);
  const { rowCount } = await q('UPDATE media_attachments SET storage_key=$2, size=$3, mime=COALESCE(mime,$4) WHERE id=$1', [req.params.id, key, req.file.size, req.file.mimetype]);
  if (!rowCount) return res.status(404).json({ error: 'Register metadata first (POST /api/media or /api/sync)' });
  res.json({ ok: true, key });
}));
media.get('/:id/file', wrap(async (req, res) => {
  const m = (await q('SELECT * FROM media_attachments WHERE id=$1', [req.params.id])).rows[0];
  if (!m?.storage_key) return res.status(404).json({ error: 'No file' });
  res.type(m.mime || 'application/octet-stream').send(await readFile(m.storage_key));
}));
