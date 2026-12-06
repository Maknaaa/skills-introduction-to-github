import { useCallback, useEffect, useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../api.js';
import { useT } from '../i18n.jsx';
import { Badge, ErrorMsg, Field, Modal, PageHeader, Table, fmt } from '../ui.jsx';

function SiteDetail({ site, role, onClose }) {
  const { t } = useT();
  const [eq, setEq] = useState([]);
  const [series, setSeries] = useState([]);
  const [r, setR] = useState({ soc_pct: '', soh_pct: '', energy_kwh: '', pv_power_kw: '', load_kw: '', alarms: '' });
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api(`/equipment?site_id=${site.id}`).then(setEq);
    api(`/readings/series/${site.id}`).then((s) => setSeries(s.map((x) => ({ ...x, t: new Date(x.recorded_at).toLocaleDateString([], { month: 'short', day: 'numeric' }) }))));
  }, [site.id]);
  useEffect(() => { load(); }, [load]);
  const canRecord = ['technician', 'manager', 'admin'].includes(role);
  const num = (v) => (v === '' ? null : Number(v));
  const save = async (e) => {
    e.preventDefault(); setError('');
    try {
      await api('/readings', { method: 'POST', body: { site_id: site.id, soc_pct: num(r.soc_pct), soh_pct: num(r.soh_pct), energy_kwh: num(r.energy_kwh), pv_power_kw: num(r.pv_power_kw), load_kw: num(r.load_kw), alarms: r.alarms ? r.alarms.split(',').map((a) => a.trim()) : [] } });
      setR({ soc_pct: '', soh_pct: '', energy_kwh: '', pv_power_kw: '', load_kw: '', alarms: '' }); load();
    } catch (err) { setError(err.message); }
  };
  return (
    <Modal wide title={site.name} onClose={onClose}>
      <p className="mb-3 text-sm text-slate-600">{site.system_size} · {site.state} · {site.lat}, {site.lng}</p>
      <h3 className="mb-1 font-semibold text-brand">{t('Equipment')}</h3>
      <div className="mb-4"><Table head={['Type', 'Make / model', 'Rating', 'Serial', t('Status')]}>
        {eq.map((e) => <tr key={e.id}><td className="td capitalize">{e.type.replace('_', ' ')}</td><td className="td">{e.make} {e.model}</td><td className="td">{e.rating}</td><td className="td font-mono text-xs">{e.serial}</td><td className="td"><Badge value={e.status} /></td></tr>)}
      </Table></div>
      <h3 className="mb-1 font-semibold text-brand">{t('Readings')} (30 d)</h3>
      <div className="card mb-3"><ResponsiveContainer width="100%" height={200}><LineChart data={series}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="t" /><YAxis domain={[0, 100]} /><Tooltip /><Legend />
        <Line type="monotone" dataKey="soc_pct" name="SoC %" stroke="#2E86C1" dot={false} /><Line type="monotone" dataKey="soh_pct" name="SoH %" stroke="#16a34a" dot={false} /></LineChart></ResponsiveContainer></div>
      {canRecord && (
        <form onSubmit={save} className="rounded-lg border p-3">
          <h4 className="mb-2 font-semibold">{t('Record reading')}</h4><ErrorMsg error={error} />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {[['soc_pct', 'SoC %'], ['soh_pct', 'SoH %'], ['energy_kwh', 'Energy kWh'], ['pv_power_kw', 'PV kW'], ['load_kw', 'Load kW']].map(([k, l]) => (
              <input key={k} className="input" type="number" step="any" placeholder={l} value={r[k]} onChange={(e) => setR({ ...r, [k]: e.target.value })} />))}
          </div>
          <input className="input mt-2" placeholder="Alarms (comma separated)" value={r.alarms} onChange={(e) => setR({ ...r, alarms: e.target.value })} />
          <button className="btn btn-primary mt-2">{t('Save')}</button>
          <p className="mt-2 text-xs text-slate-400">Future: inverter/BMS platforms push readings via <code>POST /api/integrations/readings</code> (source = api).</p>
        </form>
      )}
    </Modal>
  );
}

function NewSite({ onDone, onClose }) {
  const { t } = useT();
  const [f, setF] = useState({ code: '', name: '', state: '', system_size: '', lat: '', lng: '', criticality: 'standard' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    try { await api('/sites', { method: 'POST', body: { ...f, lat: f.lat ? Number(f.lat) : null, lng: f.lng ? Number(f.lng) : null } }); onDone(); } catch (err) { setError(err.message); }
  };
  return (
    <Modal title="Register site" onClose={onClose}><form onSubmit={submit}><ErrorMsg error={error} />
      {[['code', 'Code'], ['name', t('Name')], ['state', t('State')], ['system_size', 'System size'], ['lat', 'Latitude'], ['lng', 'Longitude']].map(([k, l]) => <Field key={k} label={l}><input className="input" required={['code', 'name', 'state'].includes(k)} value={f[k]} onChange={set(k)} /></Field>)}
      <Field label="Criticality"><select className="input" value={f.criticality} onChange={set('criticality')}><option value="standard">Standard</option><option value="critical">Critical load</option></select></Field>
      <button className="btn btn-primary w-full">{t('Create')}</button></form></Modal>
  );
}

export default function Sites({ role }) {
  const { t } = useT();
  const [rows, setRows] = useState([]);
  const [sel, setSel] = useState(null);
  const [adding, setAdding] = useState(false);
  const load = () => api('/sites').then(setRows);
  useEffect(() => { load(); }, []);
  return (
    <div>
      <PageHeader title={t('Sites')}>{['manager', 'admin'].includes(role) && <button className="btn btn-primary" onClick={() => setAdding(true)}>＋ Register site</button>}</PageHeader>
      <Table head={['Code', t('Site'), t('State'), 'System', 'Criticality', t('Open tickets')]}>
        {rows.map((s) => (
          <tr key={s.id} className="cursor-pointer hover:bg-brand-light" onClick={() => setSel(s)}>
            <td className="td font-mono text-xs">{s.code}</td><td className="td font-medium">{s.name}</td><td className="td">{s.state}</td><td className="td text-xs">{s.system_size}</td>
            <td className="td"><Badge value={s.criticality === 'critical' ? 'critical' : 'low'} /></td><td className="td">{s.open_tickets}</td>
          </tr>
        ))}
      </Table>
      {sel && <SiteDetail site={sel} role={role} onClose={() => setSel(null)} />}
      {adding && <NewSite onClose={() => setAdding(false)} onDone={() => { setAdding(false); load(); }} />}
    </div>
  );
}
