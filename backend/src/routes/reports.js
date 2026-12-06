import { Router } from 'express';
import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import { q } from '../db.js';
import { authenticate, requireRole, wrap } from '../auth.js';
import { computeKpis, monthRange, KPI_TARGETS } from '../kpi.js';
import { addWorkingDays, withSla } from '../sla.js';
import { cached } from '../redis.js';

const BLUE = '#1B4F72';

export const dashboard = Router();
dashboard.use(authenticate);

dashboard.get('/overview', wrap(async (req, res) => {
  const data = await cached('overview', 20, async () => {
    const [t, low, sites, pm] = await Promise.all([
      q(`SELECT t.*, s.name AS site_name FROM tickets t JOIN sites s ON s.id=t.site_id WHERE t.status<>'closed' ORDER BY t.due_at`),
      q('SELECT count(*)::int AS n FROM spare_parts WHERE qty <= min_qty'),
      q('SELECT count(*)::int AS n FROM sites WHERE active'),
      q(`SELECT count(*)::int AS n FROM preventive_checklists WHERE scheduled_for = current_date AND status <> 'completed'`),
    ]);
    const open = t.rows.map(withSla);
    const by = (k) => open.reduce((a, x) => ((a[x[k]] = (a[x[k]] || 0) + 1), a), {});
    return {
      open_tickets: open.length,
      by_priority: by('priority'),
      by_sla: open.reduce((a, x) => ((a[x.sla.state] = (a[x.sla.state] || 0) + 1), a), {}),
      critical_alerts: open.filter((x) => x.priority === 'critical' || x.sla.state !== 'on_time').slice(0, 10),
      low_stock: low.rows[0].n, sites: sites.rows[0].n, preventive_today: pm.rows[0].n,
    };
  });
  res.json(data);
}));

dashboard.get('/kpis', wrap(async (req, res) => {
  const [from, to] = monthRange(req.query.month);
  res.json(await cached(`kpi:${from}`, 60, () => computeKpis(from, to)));
}));

// ---------------- Reports ----------------
export const reports = Router();
reports.use(authenticate);

reports.get('/', wrap(async (req, res) =>
  res.json((await q('SELECT r.*, u.name AS generated_by_name FROM reports r LEFT JOIN users u ON u.id=r.generated_by ORDER BY generated_at DESC LIMIT 100')).rows)));

const send = async (res, fmt, name, makePdf, makeXlsx) => {
  if (fmt === 'xlsx') {
    const wb = new ExcelJS.Workbook();
    await makeXlsx(wb);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${name}.xlsx"`);
    await wb.xlsx.write(res);
    return res.end();
  }
  const doc = new PDFDocument({ margin: 40, size: 'A4' });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${name}.pdf"`);
  doc.pipe(res);
  makePdf(doc);
  doc.end();
};

const h1 = (doc, t, sub) => {
  doc.rect(0, 0, doc.page.width, 70).fill(BLUE);
  doc.fillColor('#fff').fontSize(20).text(t, 40, 20);
  if (sub) doc.fontSize(10).text(sub, 40, 46);
  doc.fillColor('#000').moveDown(3).y = 90;
};
const h2 = (doc, t) => { doc.moveDown(0.8).fillColor(BLUE).fontSize(13).text(t).fillColor('#000').fontSize(9).moveDown(0.3); };
const row = (doc, cols) => { doc.text(cols.map((c) => String(c ?? '-')).join('  |  '), { width: 515 }); };
const sheet = (wb, name, cols, rows) => {
  const ws = wb.addWorksheet(name);
  ws.columns = cols.map(([header, key, width]) => ({ header, key, width: width || 18 }));
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1B4F72' } };
  rows.forEach((r) => ws.addRow(r));
};
const record = (req, type, period, title, format, due) =>
  q('INSERT INTO reports(type,period,title,format,generated_by,due_at) VALUES ($1,$2,$3,$4,$5,$6)', [type, period, title, format, req.user.id, due || null]);
const fmtOf = (req) => (req.query.format === 'xlsx' ? 'xlsx' : 'pdf');
const d = (v) => (v ? new Date(v).toISOString().slice(0, 16).replace('T', ' ') : '-');

// Monthly Progress Report – ToR deliverable 5 (due 5th working day of following month)
reports.get('/monthly', requireRole('manager', 'unicef'), wrap(async (req, res) => {
  const month = req.query.month || new Date().toISOString().slice(0, 7);
  const [from, to] = monthRange(month);
  const [pm, calls, consumption, stock, incidents, equip, kpi] = await Promise.all([
    q(`SELECT c.scheduled_for, s.name AS site, c.status, c.completed_at, c.focal_point_name, u.name AS technician FROM preventive_checklists c JOIN sites s ON s.id=c.site_id LEFT JOIN users u ON u.id=c.technician_id WHERE c.scheduled_for >= $1::date AND c.scheduled_for < $2::date ORDER BY 1`, [from, to]),
    q(`SELECT type, priority, count(*)::int AS n, count(*) FILTER (WHERE status='closed')::int AS closed FROM tickets WHERE created_at >= $1 AND created_at < $2 GROUP BY 1,2 ORDER BY 1,2`, [from, to]),
    q(`SELECT p.name, sum(-x.qty) AS qty, string_agg(DISTINCT t.number, ', ') AS tickets FROM stock_transactions x JOIN spare_parts p ON p.id=x.part_id LEFT JOIN tickets t ON t.id=x.ticket_id WHERE x.type='out' AND x.created_at >= $1 AND x.created_at < $2 GROUP BY 1 ORDER BY 1`, [from, to]),
    q('SELECT name, category, qty, min_qty FROM spare_parts ORDER BY category, name'),
    q(`SELECT t.number, t.created_at, t.closed_at, t.priority, t.status, s.name AS site, t.title, t.root_cause, t.corrective_action FROM tickets t JOIN sites s ON s.id=t.site_id WHERE t.created_at >= $1 AND t.created_at < $2 ORDER BY t.created_at`, [from, to]),
    q(`SELECT s.name AS site, e.type, e.make, e.model, e.status FROM equipment e JOIN sites s ON s.id=e.site_id WHERE e.status <> 'operational' ORDER BY 1`),
    computeKpis(from, to),
  ]);
  const [y, m] = month.split('-').map(Number);
  const due = addWorkingDays(new Date(Date.UTC(y, m, 1)), 4); // 5th working day (day 1 counts if working)
  await record(req, 'monthly', month, `Monthly Progress Report ${month}`, fmtOf(req), due);
  await send(res, fmtOf(req), `monthly-progress-${month}`, (doc) => {
    h1(doc, 'Monthly Progress Report', `UNICEF Sudan O&M · LRPS-2026-9207540 · ${month}`);
    h2(doc, '1. Preventive maintenance conducted');
    pm.rows.forEach((r) => row(doc, [String(r.scheduled_for).slice(0, 10), r.site, r.status, r.technician, r.focal_point_name && `signed: ${r.focal_point_name}`]));
    h2(doc, '2. Service calls handled');
    calls.rows.forEach((r) => row(doc, [r.type, r.priority, `${r.n} raised`, `${r.closed} closed`]));
    h2(doc, '3. Inventory status & spare parts consumed');
    doc.text('Consumed this month:'); consumption.rows.forEach((r) => row(doc, [r.name, `qty ${r.qty}`, r.tickets]));
    doc.moveDown(0.5).text('Stock levels:'); stock.rows.forEach((r) => row(doc, [r.name, `qty ${r.qty}`, `min ${r.min_qty}`, r.qty <= r.min_qty ? 'LOW' : '']));
    h2(doc, '4. Travel undertaken'); doc.text('Recorded via technician visit schedule (see preventive visits above) – attach travel log as annex.');
    h2(doc, '5. Incident log');
    incidents.rows.forEach((r) => row(doc, [r.number, d(r.created_at), r.priority, r.status, r.site, r.title]));
    h2(doc, '6. Equipment condition assessment & recommendations');
    if (!equip.rows.length) doc.text('All registered equipment operational.');
    equip.rows.forEach((r) => row(doc, [r.site, r.type, `${r.make || ''} ${r.model || ''}`, r.status]));
    h2(doc, 'KPI summary');
    Object.keys(KPI_TARGETS).forEach((k) => row(doc, [k, kpi[k] ?? 'n/a', `target ${KPI_TARGETS[k]}%`]));
  }, async (wb) => {
    sheet(wb, 'Preventive', [['Date', 'date'], ['Site', 'site', 28], ['Status', 'status'], ['Technician', 'technician'], ['Focal point', 'focal_point_name']], pm.rows);
    sheet(wb, 'Service calls', [['Type', 'type'], ['Priority', 'priority'], ['Raised', 'n'], ['Closed', 'closed']], calls.rows);
    sheet(wb, 'Consumption', [['Part', 'name', 36], ['Qty', 'qty'], ['Tickets', 'tickets', 30]], consumption.rows);
    sheet(wb, 'Stock', [['Part', 'name', 36], ['Category', 'category'], ['Qty', 'qty'], ['Min', 'min_qty']], stock.rows);
    sheet(wb, 'Incident log', [['Ticket', 'number'], ['Created', 'created_at', 22], ['Closed', 'closed_at', 22], ['Priority', 'priority'], ['Status', 'status'], ['Site', 'site', 26], ['Title', 'title', 36], ['Root cause', 'root_cause', 30], ['Action', 'corrective_action', 30]], incidents.rows);
    sheet(wb, 'Equipment condition', [['Site', 'site', 26], ['Type', 'type'], ['Make', 'make'], ['Model', 'model'], ['Status', 'status']], equip.rows);
    sheet(wb, 'KPIs', [['KPI', 'k', 28], ['Value %', 'v'], ['Target %', 't']], Object.keys(KPI_TARGETS).map((k) => ({ k, v: kpi[k], t: KPI_TARGETS[k] })));
  });
}));

// Incident / Troubleshooting report – due 5 working days after repair
reports.get('/incident/:ticketId', requireRole('technician', 'manager', 'unicef'), wrap(async (req, res) => {
  const t = (await q(`SELECT t.*, s.name AS site_name, s.state, au.name AS tech FROM tickets t JOIN sites s ON s.id=t.site_id LEFT JOIN users au ON au.id=t.assigned_to WHERE t.id=$1`, [req.params.ticketId])).rows[0];
  if (!t) return res.status(404).json({ error: 'Not found' });
  const ev = (await q('SELECT e.*, u.name AS user_name FROM ticket_events e LEFT JOIN users u ON u.id=e.user_id WHERE ticket_id=$1 ORDER BY created_at', [t.id])).rows;
  const parts = (await q('SELECT p.name, r.qty, r.status FROM spare_part_requests r JOIN spare_parts p ON p.id=r.part_id WHERE r.ticket_id=$1', [t.id])).rows;
  const due = t.closed_at ? addWorkingDays(new Date(t.closed_at), 5) : null;
  await record(req, 'incident', t.number, `Incident Report ${t.number}`, 'pdf', due);
  await send(res, 'pdf', `incident-${t.number}`, (doc) => {
    h1(doc, `Incident / Troubleshooting Report ${t.number}`, `${t.site_name} · ${t.state}`);
    const sla = withSla(t).sla;
    h2(doc, 'Summary');
    [['Title', t.title], ['Priority', t.priority], ['Reported', d(t.created_at)], ['SLA due', d(t.due_at)], ['Closed', d(t.closed_at)], ['SLA result', sla.state], ['Technician', t.tech]].forEach(([k, v]) => doc.text(`${k}: ${v ?? '-'}`));
    h2(doc, 'Findings (root cause)'); doc.text(`${t.root_cause_category || ''} – ${t.root_cause || 'pending'}`);
    h2(doc, 'Actions taken'); doc.text(t.corrective_action || 'pending');
    h2(doc, 'Current system status'); doc.text(t.status === 'closed' ? 'Restored – ticket closed.' : `Ticket ${t.status}.`);
    h2(doc, 'Recommendations to prevent recurrence'); doc.text(t.recommendations || '-');
    h2(doc, 'Spare parts'); parts.forEach((p) => row(doc, [p.name, `qty ${p.qty}`, p.status]));
    h2(doc, 'Audit trail'); ev.forEach((e) => row(doc, [d(e.created_at), e.user_name, e.action, JSON.stringify(e.details)]));
  });
}));

reports.get('/stock', requireRole('manager', 'storekeeper', 'unicef'), wrap(async (req, res) => {
  const rows = (await q('SELECT sku, name, category, spec, unit, qty, min_qty, unit_price FROM spare_parts ORDER BY category, name')).rows;
  await record(req, 'stock', new Date().toISOString().slice(0, 10), 'Spare Parts Stock Report', fmtOf(req));
  await send(res, fmtOf(req), 'stock-report', (doc) => {
    h1(doc, 'Spare Parts Stock Report', new Date().toISOString().slice(0, 10));
    rows.forEach((r) => row(doc, [r.sku, r.name, `qty ${r.qty}/${r.min_qty}`, r.qty <= r.min_qty ? 'LOW STOCK' : 'ok']));
  }, async (wb) => sheet(wb, 'Stock', [['SKU', 'sku'], ['Part', 'name', 38], ['Category', 'category'], ['Spec', 'spec', 28], ['Unit', 'unit'], ['Qty', 'qty'], ['Min', 'min_qty'], ['Unit price', 'unit_price']], rows));
}));

reports.get('/kpi', requireRole('manager', 'unicef'), wrap(async (req, res) => {
  const month = req.query.month || new Date().toISOString().slice(0, 7);
  const [from, to] = monthRange(month);
  const k = await computeKpis(from, to);
  await record(req, 'kpi', month, `KPI Report ${month}`, fmtOf(req));
  const rows = Object.keys(KPI_TARGETS).map((key) => ({ kpi: key, value: k[key], target: KPI_TARGETS[key], met: k[key] == null ? 'n/a' : k[key] >= KPI_TARGETS[key] ? 'yes' : 'NO' }));
  await send(res, fmtOf(req), `kpi-${month}`, (doc) => {
    h1(doc, 'KPI Report', month);
    rows.forEach((r) => row(doc, [r.kpi, `${r.value ?? 'n/a'}%`, `target ${r.target}%`, `met: ${r.met}`]));
  }, async (wb) => sheet(wb, 'KPIs', [['KPI', 'kpi', 28], ['Value %', 'value'], ['Target %', 'target'], ['Met', 'met']], rows));
}));
