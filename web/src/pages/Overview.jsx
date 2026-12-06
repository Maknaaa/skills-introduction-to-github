import { useEffect, useState } from 'react';
import { Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../api.js';
import { useT } from '../i18n.jsx';
import { Badge, PageHeader, Table, remaining } from '../ui.jsx';

const KPIS = [
  ['availability', 'Availability'], ['preventive_completion', 'Preventive completion'], ['response_compliance', 'Response compliance'],
  ['resolution_compliance', 'Resolution compliance'], ['spare_parts_fill_rate', 'Spare parts fill rate'], ['reporting_timeliness', 'Reporting timeliness'],
];
const SLA_COLORS = { on_time: '#16a34a', at_risk: '#f59e0b', breached: '#dc2626' };
const PRIO_COLORS = { critical: '#dc2626', high: '#f97316', medium: '#f59e0b', low: '#94a3b8' };

export default function Overview() {
  const { t } = useT();
  const [o, setO] = useState(null);
  const [kpi, setKpi] = useState(null);
  const [sites, setSites] = useState([]);
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [error, setError] = useState('');

  useEffect(() => {
    const load = () => Promise.all([api('/dashboard/overview'), api('/sites')]).then(([a, s]) => { setO(a); setSites(s); }).catch((e) => setError(e.message));
    load();
    const id = setInterval(load, 30000); // near real-time overview
    return () => clearInterval(id);
  }, []);
  useEffect(() => { api(`/dashboard/kpis?month=${month}`).then(setKpi).catch(() => setKpi(null)); }, [month]);

  if (error) return <p className="text-red-600">{error}</p>;
  if (!o) return <p className="text-slate-500">Loading…</p>;

  const stat = [
    [t('Open tickets'), o.open_tickets, 'text-brand'], [t('Critical alerts'), o.critical_alerts.length, 'text-red-600'],
    [t('Low stock items'), o.low_stock, 'text-amber-600'], [t('Active sites'), o.sites, 'text-brand'], [t('Preventive today'), o.preventive_today, 'text-sky-600'],
  ];
  const sla = Object.entries(o.by_sla).map(([name, value]) => ({ name, value }));
  const prio = ['critical', 'high', 'medium', 'low'].map((name) => ({ name, value: o.by_priority[name] || 0 }));

  return (
    <div>
      <PageHeader title={t('Overview')} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        {stat.map(([label, v, c]) => <div key={label} className="card"><div className="text-xs font-semibold uppercase text-slate-500">{label}</div><div className={`text-3xl font-extrabold ${c}`}>{v}</div></div>)}
      </div>

      <div className="mb-2 flex items-center justify-between"><h2 className="text-lg font-bold text-brand">{t('KPI dashboard')}</h2>
        <input type="month" className="input w-auto" value={month} onChange={(e) => setMonth(e.target.value)} /></div>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-6">
        {KPIS.map(([k, label]) => {
          const v = kpi?.[k]; const target = kpi?.targets[k]; const ok = v != null && v >= target;
          return (
            <div key={k} className={`card border-s-4 ${v == null ? 'border-s-slate-300' : ok ? 'border-s-green-500' : 'border-s-red-500'}`}>
              <div className="text-xs font-semibold text-slate-500">{t(label)}</div>
              <div className="text-2xl font-extrabold">{v == null ? 'n/a' : `${v}%`}</div>
              <div className="text-xs text-slate-400">{t('Target')} {k === 'availability' || target < 100 ? '≥' : ''}{target}%</div>
            </div>
          );
        })}
      </div>

      <div className="mb-4 grid gap-3 md:grid-cols-2">
        <div className="card"><h3 className="mb-2 font-semibold">SLA status (open tickets)</h3>
          <ResponsiveContainer width="100%" height={200}><PieChart><Pie data={sla} dataKey="value" nameKey="name" outerRadius={75} label>{sla.map((d) => <Cell key={d.name} fill={SLA_COLORS[d.name]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer></div>
        <div className="card"><h3 className="mb-2 font-semibold">Open tickets by priority</h3>
          <ResponsiveContainer width="100%" height={200}><BarChart data={prio}><XAxis dataKey="name" /><YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="value">{prio.map((d) => <Cell key={d.name} fill={PRIO_COLORS[d.name]} />)}</Bar></BarChart></ResponsiveContainer></div>
      </div>

      <h2 className="mb-2 text-lg font-bold text-brand">{t('Critical alerts')}</h2>
      <div className="mb-4"><Table head={['#', t('Site'), t('Title'), t('Priority'), 'SLA']} empty={o.critical_alerts.length ? '' : '✓ No alerts'}>
        {o.critical_alerts.map((a) => (
          <tr key={a.id}><td className="td font-mono">{a.number}</td><td className="td">{a.site_name}</td><td className="td">{a.title}</td><td className="td"><Badge value={a.priority} /></td>
            <td className="td"><Badge value={a.sla.state} /> <span className="text-xs text-slate-500">{remaining(a.sla.remaining_ms)}</span></td></tr>
        ))}
      </Table></div>

      <h2 className="mb-2 text-lg font-bold text-brand">{t('Site performance')}</h2>
      <Table head={[t('Site'), t('State'), t('Open tickets'), 'SoC %', 'SoH %', 'PV kW', 'Load kW', 'Alarms']}>
        {sites.map((s) => (
          <tr key={s.id} className={s.critical_tickets ? 'bg-red-50' : ''}>
            <td className="td font-medium">{s.name}</td><td className="td">{s.state}</td><td className="td">{s.open_tickets}</td>
            <td className="td">{s.last_reading?.soc_pct ?? '–'}</td><td className="td">{s.last_reading?.soh_pct ?? '–'}</td>
            <td className="td">{s.last_reading?.pv_power_kw ?? '–'}</td><td className="td">{s.last_reading?.load_kw ?? '–'}</td>
            <td className="td text-red-600">{s.last_reading?.alarms?.join(', ')}</td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
