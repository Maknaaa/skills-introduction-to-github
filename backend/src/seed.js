// Sample seed data – real sites/sizes from the ToR (Location and Duration), indicative spare parts (Annex C).
import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'node:url';
import { pool, q } from './db.js';
import { computeDueAt } from './sla.js';

const PASSWORD = 'Passw0rd!';

const SITES = [
  // code, name, state, asset, size text, kWp, kWh, inverter kW, lat, lng, critical
  ['PSD-OFF', 'Port Sudan Office & Guesthouse', 'Red Sea', 'Office and guesthouse', '300 kWp, 1.5 MWh, 375 kW', 300, 1500, 375, 19.5665, 37.2094, true],
  ['PSD-WH728', 'Port Sudan Warehouse – Seaside WH 728', 'Red Sea', 'Warehouse', '3 × (32.4 kWp, 30 kW, 153.6 kWh)', 97.2, 460.8, 90, 19.6342, 37.2170, false],
  ['PSD-WH835', 'Port Sudan Warehouse – Selebona St WH 835', 'Red Sea', 'Warehouse', '3.5 kWp, 5 kWh, 4 kVA', 3.5, 5, 4, 19.6472, 37.2373, false],
  ['ASH-HE', 'Ashat Health & Education', 'Red Sea', 'Health and education', '32.4 kWp, 30 kW, 153.6 kWh', 32.4, 153.6, 30, 18.4150, 37.2110, true],
  ['ODW-HE', 'Odwan Hameshborieb Health & Education', 'Red Sea', 'Health and education', '32.4 kWp, 30 kW, 153.6 kWh', 32.4, 153.6, 30, 17.5847, 37.3505, true],
  ['DOL-HE', 'Dolabyi Health & Education', 'Red Sea', 'Health and education', '32.4 kWp, 30 kW, 153.6 kWh', 32.4, 153.6, 30, 18.1248, 37.3505, true],
  ['KRT-OFF', 'Khartoum Office & Guesthouse', 'Khartoum', 'Office and guesthouse', '400 kWp, 1.5 MWh, 700 kW', 400, 1500, 700, 15.5890, 32.5794, true],
  ['OMD-GH', 'Omdurman GH Reception & Guard Booth', 'Khartoum', 'Reception and guard booth', '8.7 kWp, 20 kWh, 16 kW', 8.7, 20, 16, 19.5661, 37.2097, false],
  ['MDN-OFF', 'Madani Office & Guesthouse', 'Gezira', 'Office and guesthouse', '62 kWp, 370 kWh, 120 kW', 62, 370, 120, 14.3987, 33.5420, false],
  ['TWL-GH', 'Tawilla Guesthouse', 'North Darfur', 'Guesthouse', '64.9 kWp, 240 kWh LiFePO4, 100 kVA hybrid', 64.9, 240, 100, 13.5189, 24.8612, true],
  ['ATB-GH', 'Atbara Guesthouse', 'River Nile', 'Guesthouse', '78.1 kWp, 188 kWh, 45 kW', 78.1, 188, 45, 17.7064, 34.0040, false],
  ['ELT-HE', 'Elatyoot Health & Education', 'Kassala', 'Health and education', '32.4 kWp, 30 kW, 153.6 kWh', 32.4, 153.6, 30, 15.5435, 36.2859, true],
  ['KSL-EPI', 'EPI Phase 1&2 – Kassala Cold Chain', 'Kassala', 'EPI cold chain', '32.4 kWp + 11.8 kWp, 12 kW, 10 kWh', 44.2, 163.6, 42, 15.4579, 36.4037, true],
];

// category, name, spec, qty, min
const PARTS = [
  ['PV modules', 'Solar panel 550 Wp', 'Match installed array', 12, 4],
  ['PV modules', 'Solar panel 400 Wp', 'Match installed array', 3, 4],
  ['PV modules', 'Solar panel 465 Wp', 'Match installed array', 8, 3],
  ['Batteries', 'LiFePO4 module 5.12 kWh 48V', 'Stackable building block', 6, 2],
  ['Batteries', 'LiFePO4 module 10.24 kWh 48V', 'Stackable building block', 2, 2],
  ['Batteries', 'BMS low-voltage 100 A', 'Spare BMS per bank', 3, 2],
  ['Inverters', 'Hybrid inverter 30 kW 3-phase', 'Matching installed rating', 1, 1],
  ['Inverters', 'Hybrid inverter 8 kW single-phase', 'Matching installed rating', 4, 2],
  ['Charge controllers', 'MPPT charge controller 100 A', 'Match PV voltage', 3, 1],
  ['Protection', 'DC MCB 2-pole 32 A 1000 VDC', '2 per rating', 9, 4],
  ['Protection', 'SPD DC 4-pole 1000 VDC', '1 set per site', 2, 3],
  ['Protection', 'Battery fuse 200 A', '', 5, 2],
  ['Monitoring', 'Data logger / comms module', 'Check protocol version', 2, 1],
  ['Cabling', 'PV cable 6 mm²', 'metre', 400, 150],
  ['Connectors', 'MC4 connector pairs', 'Field kit', 80, 40],
];

const PV_ITEMS = [
  ['Visual & thermal inspection of PV modules, mounting and wiring', 'فحص بصري وحراري للألواح والهياكل والأسلاك', 'check'],
  ['Clean PV modules; inspect shading, soiling, damage', 'تنظيف الألواح وفحص التظليل والأوساخ والتلف', 'check'],
  ['Torque-check connections, combiner boxes, earthing/lightning protection', 'فحص عزم التوصيلات وصناديق التجميع والتأريض', 'check'],
  ['Functional test: inverter / charge controller', 'اختبار وظيفي للعاكس / منظم الشحن', 'check'],
  ['Functional test: BMS', 'اختبار وظيفي لنظام إدارة البطارية', 'check'],
  ['Battery state of health (%)', 'حالة صحة البطارية (%)', 'number'],
  ['Battery state of charge (%)', 'مستوى شحن البطارية (%)', 'number'],
  ['Monitoring / data logger and comms link verified', 'التحقق من نظام المراقبة والاتصال', 'check'],
  ['Protection devices tested (breakers, fuses, SPD, changeover)', 'اختبار أجهزة الحماية والتحويل', 'check'],
  ['Firmware / software updates applied per OEM', 'تحديث البرمجيات حسب الشركة المصنعة', 'check'],
  ['Technician remarks', 'ملاحظات الفني', 'text'],
];

export async function seed() {
  const hash = await bcrypt.hash(PASSWORD, 10);
  const U = {};
  for (const [email, name, role, lang] of [
    ['admin@eis.example', 'EIS Admin', 'admin', 'en'],
    ['manager@eis.example', 'Contract Manager', 'manager', 'en'],
    ['tech1@eis.example', 'Omar Hassan (Technician)', 'technician', 'ar'],
    ['tech2@eis.example', 'Amna Idris (Technician)', 'technician', 'en'],
    ['store@eis.example', 'Storekeeper', 'storekeeper', 'en'],
    ['unicef@eis.example', 'UNICEF Solar Engineer', 'unicef', 'en'],
  ]) {
    U[role + (email.startsWith('tech2') ? '2' : '')] = (await q(
      'INSERT INTO users(email,name,role,language,password_hash) VALUES ($1,$2,$3,$4,$5) RETURNING id', [email, name, role, lang, hash])).rows[0].id;
  }

  const S = [];
  for (const s of SITES) {
    const id = (await q(`INSERT INTO sites(code,name,state,asset_powered,system_size,kwp,battery_kwh,inverter_kw,lat,lng,criticality,focal_point_name)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`, [...s.slice(0, 10), s[10] ? 'critical' : 'standard', 'Facility focal point']) ).rows[0].id;
    S.push(id);
    for (const [type, make, model, rating] of [['pv_array', 'Jinko', 'Tiger Neo', `${s[5]} kWp`], ['inverter', 'Deye', 'Hybrid', `${s[7]} kW`], ['battery', 'Pylontech', 'LiFePO4', `${s[6]} kWh`]]) {
      await q('INSERT INTO equipment(site_id,type,make,model,rating,serial,installed_on) VALUES ($1,$2,$3,$4,$5,$6,$7)', [id, type, make, model, rating, `${s[0]}-${type}-01`, '2025-06-01']);
    }
  }

  const tplId = (await q('INSERT INTO checklist_templates(system_type,name,items) VALUES ($1,$2,$3) RETURNING id',
    ['hybrid', 'Hybrid PV + LiFePO4 monthly preventive maintenance', JSON.stringify(PV_ITEMS.map(([label, label_ar, kind]) => ({ label, label_ar, kind })))])).rows[0].id;
  await q('INSERT INTO checklist_templates(system_type,name,items) VALUES ($1,$2,$3)',
    ['offgrid', 'Off-grid PV preventive maintenance', JSON.stringify(PV_ITEMS.slice(0, 5).map(([label, label_ar, kind]) => ({ label, label_ar, kind })))]);

  const P = [];
  for (const [i, [category, name, spec, qty, min]] of PARTS.entries()) {
    P.push((await q('INSERT INTO spare_parts(sku,name,category,spec,qty,min_qty) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [`SP-${String(i + 1).padStart(3, '0')}`, name, category, spec, qty, min])).rows[0].id);
  }

  // Tickets across SLA states
  const hoursAgo = (h) => new Date(Date.now() - h * 3600e3);
  const T = [
    ['Total power loss – inverter trip', 'critical', 0, hoursAgo(1), null, 'in_progress'],
    ['Battery bank BMS communication fault', 'high', 3, hoursAgo(20), null, 'assigned'],
    ['String 4 low output', 'medium', 5, hoursAgo(30), null, 'open'],
    ['Cracked panel at array edge', 'low', 8, hoursAgo(10), null, 'open'],
    ['Inverter overload alarm (load growth)', 'critical', 6, hoursAgo(7), null, 'in_progress'],
    ['Surge protector tripped', 'high', 11, hoursAgo(120), hoursAgo(100), 'closed'],
    ['Monitoring link down', 'medium', 4, hoursAgo(200), hoursAgo(190), 'closed'],
  ];
  const TK = [];
  for (const [title, priority, si, created, closed, status] of T) {
    const due = computeDueAt(priority, created);
    const row = (await q(`INSERT INTO tickets(site_id,type,title,description,priority,status,reported_by,assigned_to,created_at,due_at,first_response_at,closed_at,
        root_cause_category,root_cause,corrective_action) VALUES ($1,'corrective',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
      [S[si], title, 'Reported by facility focal point.', priority, status, U.manager, status === 'open' ? null : U.technician, created, due,
        status === 'open' ? null : new Date(created.getTime() + 2 * 3600e3), closed,
        closed ? 'equipment_failure' : null, closed ? 'Component failure' : null, closed ? 'Replaced faulty unit' : null])).rows[0].id;
    TK.push(row);
    await q("INSERT INTO ticket_events(ticket_id,user_id,action,details,created_at) VALUES ($1,$2,'created',$3,$4)", [row, U.manager, { priority }, created]);
    if (closed) await q("INSERT INTO ticket_events(ticket_id,user_id,action,details,created_at) VALUES ($1,$2,'closed','{}',$3)", [row, U.technician, closed]);
  }

  // Readings (last 7 days, every 12h) for each site
  for (const [i, sid] of S.entries()) {
    for (let k = 14; k >= 0; k--) {
      const soh = 99 - i * 0.3 - (14 - k) * 0.02;
      await q('INSERT INTO readings(site_id,recorded_at,energy_kwh,soc_pct,soh_pct,pv_power_kw,load_kw,alarms,user_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [sid, hoursAgo(k * 12), 80 + Math.round(Math.random() * 40), 45 + Math.round(Math.random() * 50), Math.round(soh * 10) / 10, +(Math.random() * 20).toFixed(1), +(Math.random() * 12).toFixed(1), i === 4 && k === 0 ? ['INVERTER_OVERLOAD'] : [], U.technician]);
    }
  }

  // Preventive visits: this month completed + due
  const today = new Date();
  const iso = (d) => d.toISOString().slice(0, 10);
  const tpl = (await q('SELECT items FROM checklist_templates WHERE id=$1', [tplId])).rows[0].items;
  for (const [i, sid] of S.slice(0, 6).entries()) {
    const day = new Date(today.getTime() - (i - 2) * 86400e3);
    const done = i < 3;
    const cl = (await q(`INSERT INTO preventive_checklists(site_id,template_id,scheduled_for,window_end,status,technician_id,completed_at,focal_point_name)
      VALUES ($1,$2,$3,$3,$4,$5,$6,$7) RETURNING id`, [sid, tplId, iso(day), done ? 'completed' : 'scheduled', U.technician, done ? day : null, done ? 'Facility focal point' : null])).rows[0].id;
    for (const [p, it] of tpl.entries()) {
      await q('INSERT INTO checklist_items(checklist_id,position,label,kind,passed,value) VALUES ($1,$2,$3,$4,$5,$6)', [cl, p, it.label, it.kind, done && it.kind === 'check' ? true : null, done && it.kind === 'number' ? '96' : null]);
    }
  }

  // Part requests across workflow stages (+ stock transactions)
  const mk = async (partIdx, qty, status, ticketIdx, note) => {
    const stock = (await q('SELECT qty FROM spare_parts WHERE id=$1', [P[partIdx]])).rows[0].qty;
    const id = (await q(`INSERT INTO spare_part_requests(part_id,ticket_id,site_id,requested_by,qty,justification,status,stock_ok,manager_id,manager_at,unicef_id,unicef_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
      [P[partIdx], TK[ticketIdx], S[0], U.technician, qty, note, status, stock >= qty,
        status !== 'requested' ? U.manager : null, status !== 'requested' ? new Date() : null,
        ['unicef_approved', 'issued'].includes(status) ? U.unicef : null, ['unicef_approved', 'issued'].includes(status) ? new Date() : null])).rows[0].id;
    return id;
  };
  await mk(6, 1, 'requested', 0, 'Inverter failed – replacement required to restore total power');
  await mk(5, 1, 'manager_approved', 1, 'BMS communication module faulty');
  await mk(10, 2, 'unicef_approved', 5, 'SPD set replacement after surge');
  const iss = await mk(11, 1, 'issued', 5, 'Battery fuse replaced');
  await q("UPDATE spare_parts SET qty=qty-1 WHERE id=$1", [P[11]]);
  await q("INSERT INTO stock_transactions(part_id,type,qty,ticket_id,request_id,user_id,note) VALUES ($1,'out',-1,$2,$3,$4,'Issued against request')", [P[11], TK[5], iss, U.storekeeper]);

  // Monthly report due (for timeliness KPI)
  await q("INSERT INTO reports(type,period,title,format,generated_by,generated_at,due_at) VALUES ('monthly',$1,'Monthly Progress Report','pdf',$2,now() - interval '3 days', now() - interval '2 days')", [iso(today).slice(0, 7), U.manager]);
  console.log(`Seeded demo data. Login with e.g. manager@eis.example / ${PASSWORD}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) { await seed(); await pool.end(); }
