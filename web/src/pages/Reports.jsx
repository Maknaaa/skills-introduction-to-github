import { useEffect, useState } from 'react';
import { api, download } from '../api.js';
import { useT } from '../i18n.jsx';
import { ErrorMsg, PageHeader, Table, fmt } from '../ui.jsx';

export default function Reports({ role }) {
  const { t } = useT();
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [hist, setHist] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const loadHist = () => api('/reports').then(setHist).catch(() => {});
  useEffect(() => { loadHist(); }, []);

  const gen = async (key, path, file) => {
    setBusy(key); setError('');
    try { await download(path, file); loadHist(); } catch (e) { setError(e.message); } finally { setBusy(''); }
  };
  const cards = [
    ['monthly', t('Monthly Progress Report'), 'Preventive maintenance, service calls, inventory, incident log, equipment condition – due by the 5th working day.', ['manager', 'unicef'], true],
    ['kpi', t('KPI report'), 'Availability, preventive completion, response & resolution compliance, spare-parts fill rate, reporting timeliness.', ['manager', 'unicef'], true],
    ['stock', t('Stock report'), 'Current stock with low-stock flags.', ['manager', 'unicef', 'storekeeper'], false],
  ].filter((c) => role === 'admin' || c[3].includes(role));

  return (
    <div>
      <PageHeader title={t('Reports')} />
      <ErrorMsg error={error} />
      <div className="mb-4 flex items-center gap-2"><label className="text-sm font-medium">{t('Month')}</label><input type="month" className="input w-auto" value={month} onChange={(e) => setMonth(e.target.value)} /></div>
      <div className="mb-6 grid gap-3 md:grid-cols-3">
        {cards.map(([key, title, desc, , monthly]) => (
          <div key={key} className="card"><h3 className="font-bold text-brand">{title}</h3><p className="mb-3 mt-1 text-sm text-slate-600">{desc}</p>
            <div className="flex gap-2">{['pdf', 'xlsx'].map((fmtX) => (
              <button key={fmtX} disabled={!!busy} className="btn btn-ghost" onClick={() => gen(key + fmtX, `/reports/${key}?format=${fmtX}${monthly ? `&month=${month}` : ''}`, `${key}-${monthly ? month : 'report'}.${fmtX}`)}>
                {busy === key + fmtX ? '…' : '⬇'} {fmtX === 'pdf' ? 'PDF' : 'Excel'}</button>))}</div></div>
        ))}
      </div>
      <p className="mb-3 text-sm text-slate-500">Incident / troubleshooting reports are generated from a closed ticket (Tickets → open ticket → Incident report).</p>
      <h2 className="mb-2 text-lg font-bold text-brand">History</h2>
      <Table head={['Report', 'Period', 'Format', 'Generated', 'By', 'Due', 'On time']} empty={hist.length ? '' : 'Nothing generated yet'}>
        {hist.map((h) => (
          <tr key={h.id}><td className="td">{h.title}</td><td className="td">{h.period}</td><td className="td uppercase">{h.format}</td><td className="td text-xs">{fmt(h.generated_at)}</td><td className="td">{h.generated_by_name}</td>
            <td className="td text-xs">{fmt(h.due_at)}</td><td className="td">{h.due_at ? (new Date(h.generated_at) <= new Date(h.due_at) ? '✓' : '✗ late') : '–'}</td></tr>
        ))}
      </Table>
    </div>
  );
}
