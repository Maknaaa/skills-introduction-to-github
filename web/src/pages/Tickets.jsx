import { useCallback, useEffect, useState } from 'react';
import { api, download } from '../api.js';
import { useT } from '../i18n.jsx';
import { Badge, ErrorMsg, Field, Modal, PageHeader, Table, fmt, remaining } from '../ui.jsx';

const CAUSES = ['equipment_failure', 'wear', 'environmental', 'installation', 'load_growth', 'operator_error', 'grid_generator', 'unknown'];
const SLA_HINT = { critical: '6 hours', high: '24 hours', medium: '2 working days', low: '3 working days' };

function NewTicket({ sites, onDone, onClose }) {
  const { t } = useT();
  const [f, setF] = useState({ site_id: sites[0]?.id || '', title: '', description: '', priority: 'medium' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => { e.preventDefault(); try { await api('/tickets', { method: 'POST', body: f }); onDone(); } catch (err) { setError(err.message); } };
  return (
    <Modal title={t('New ticket')} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorMsg error={error} />
        <Field label={t('Site')}><select className="input" value={f.site_id} onChange={set('site_id')}>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Field label={t('Title')}><input className="input" required value={f.title} onChange={set('title')} /></Field>
        <Field label={t('Description')}><textarea className="input" rows={3} value={f.description} onChange={set('description')} /></Field>
        <Field label={`${t('Priority')} (SLA: ${SLA_HINT[f.priority]})`}><select className="input" value={f.priority} onChange={set('priority')}>{Object.keys(SLA_HINT).map((p) => <option key={p} value={p}>{t(p[0].toUpperCase() + p.slice(1))}</option>)}</select></Field>
        <button className="btn btn-primary w-full">{t('Create')}</button>
      </form>
    </Modal>
  );
}

function Detail({ id, role, users, onChanged, onClose }) {
  const { t } = useT();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [closing, setClosing] = useState(false);
  const [rc, setRc] = useState({ root_cause_category: 'equipment_failure', root_cause: '', corrective_action: '', recommendations: '' });
  const [comment, setComment] = useState('');
  const load = useCallback(() => api(`/tickets/${id}`).then(setD).catch((e) => setError(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  const act = async (fn) => { setError(''); try { await fn(); await load(); onChanged(); } catch (e) { setError(e.message); } };
  if (!d) return <Modal title="…" onClose={onClose}>{error || 'Loading…'}</Modal>;
  const canWork = ['technician', 'manager', 'admin'].includes(role);
  const techs = users.filter((u) => u.role === 'technician' && u.active);
  return (
    <Modal wide title={`${d.number} · ${d.title}`} onClose={onClose}>
      <ErrorMsg error={error} />
      <div className="mb-3 flex flex-wrap items-center gap-2"><Badge value={d.priority} /><Badge value={d.status} /><Badge value={d.sla.state} />
        <span className="text-sm text-slate-500">{remaining(d.sla.remaining_ms)}</span></div>
      <dl className="mb-4 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        <dt className="text-slate-500">{t('Site')}</dt><dd>{d.site_name}</dd>
        <dt className="text-slate-500">Reported</dt><dd>{fmt(d.created_at)} · {d.reported_by_name}</dd>
        <dt className="text-slate-500">SLA due</dt><dd>{fmt(d.due_at)}</dd>
        <dt className="text-slate-500">Assigned</dt><dd>{d.assigned_to_name || '–'}</dd>
        <dt className="text-slate-500">First response</dt><dd>{fmt(d.first_response_at)}</dd>
        <dt className="text-slate-500">Media</dt><dd>{d.media.length} file(s) · geo-tagged {d.media.filter((m) => m.lat).length}</dd>
      </dl>
      {d.description && <p className="mb-3 rounded bg-slate-50 p-2 text-sm">{d.description}</p>}
      {d.status === 'closed' && (
        <div className="mb-3 rounded bg-green-50 p-3 text-sm"><b>{t('Root cause')}:</b> {d.root_cause_category?.replaceAll('_', ' ')} – {d.root_cause}<br /><b>{t('Corrective action')}:</b> {d.corrective_action}<br />{d.recommendations && <><b>{t('Recommendations')}:</b> {d.recommendations}</>}</div>
      )}
      {d.parts.length > 0 && <div className="mb-3 text-sm"><b>{t('Spare Parts')}:</b> {d.parts.map((p) => `${p.part_name} ×${p.qty} (${p.status.replaceAll('_', ' ')})`).join('; ')}</div>}

      {d.status !== 'closed' && canWork && !closing && (
        <div className="mb-4 flex flex-wrap gap-2">
          {d.status !== 'in_progress' && <button className="btn btn-primary" onClick={() => act(() => api(`/tickets/${id}/start`, { method: 'POST' }))}>{t('Start')}</button>}
          {['manager', 'admin'].includes(role) && (
            <select className="input w-auto" value="" onChange={(e) => e.target.value && act(() => api(`/tickets/${id}/assign`, { method: 'POST', body: { user_id: e.target.value } }))}>
              <option value="">{t('Assign')}…</option>{techs.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>)}
          <button className="btn btn-ghost" onClick={() => setClosing(true)}>{t('Close ticket')}</button>
        </div>
      )}
      {closing && (
        <form className="mb-4 rounded-lg border p-3" onSubmit={(e) => { e.preventDefault(); act(async () => { await api(`/tickets/${id}/close`, { method: 'POST', body: rc }); setClosing(false); }); }}>
          <Field label={t('Root cause category')}><select className="input" value={rc.root_cause_category} onChange={(e) => setRc({ ...rc, root_cause_category: e.target.value })}>{CAUSES.map((c) => <option key={c} value={c}>{c.replaceAll('_', ' ')}</option>)}</select></Field>
          <Field label={t('Root cause')}><textarea required className="input" rows={2} value={rc.root_cause} onChange={(e) => setRc({ ...rc, root_cause: e.target.value })} /></Field>
          <Field label={t('Corrective action')}><textarea required className="input" rows={2} value={rc.corrective_action} onChange={(e) => setRc({ ...rc, corrective_action: e.target.value })} /></Field>
          <Field label={t('Recommendations')}><textarea className="input" rows={2} value={rc.recommendations} onChange={(e) => setRc({ ...rc, recommendations: e.target.value })} /></Field>
          <div className="flex gap-2"><button className="btn btn-primary">{t('Close ticket')}</button><button type="button" className="btn btn-ghost" onClick={() => setClosing(false)}>{t('Cancel')}</button></div>
        </form>
      )}
      {d.status === 'closed' && ['manager', 'admin', 'unicef', 'technician'].includes(role) && (
        <button className="btn btn-ghost mb-4" onClick={() => download(`/reports/incident/${id}`, `incident-${d.number}.pdf`).catch((e) => setError(e.message))}>⬇ {t('Incident report')} (PDF)</button>
      )}

      <h3 className="mb-1 font-semibold text-brand">{t('Audit trail')}</h3>
      <ul className="mb-3 max-h-48 space-y-1 overflow-y-auto text-sm">
        {d.events.map((e) => <li key={e.id} className="rounded bg-slate-50 px-2 py-1"><span className="text-slate-400">{fmt(e.created_at)}</span> · <b>{e.user_name || 'system'}</b> · {e.action.replaceAll('_', ' ')} {e.details?.text && `– ${e.details.text}`}</li>)}
      </ul>
      {canWork && d.status !== 'closed' && (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (comment.trim()) act(async () => { await api(`/tickets/${id}/comment`, { method: 'POST', body: { text: comment } }); setComment(''); }); }}>
          <input className="input" placeholder="Add a note…" value={comment} onChange={(e) => setComment(e.target.value)} /><button className="btn btn-ghost">Add</button></form>
      )}
    </Modal>
  );
}

export default function Tickets({ role }) {
  const { t } = useT();
  const [rows, setRows] = useState([]);
  const [sites, setSites] = useState([]);
  const [users, setUsers] = useState([]);
  const [f, setF] = useState({ status: 'open', priority: '', site_id: '' });
  const [sel, setSel] = useState(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
    api(`/tickets?${qs}`).then(setRows).catch((e) => setError(e.message));
  }, [f]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { api('/sites').then(setSites); api('/users').then(setUsers); }, []);
  const canCreate = ['technician', 'manager', 'admin'].includes(role);

  return (
    <div>
      <PageHeader title={t('Tickets')}>{canCreate && <button className="btn btn-primary" onClick={() => setCreating(true)}>＋ {t('New ticket')}</button>}</PageHeader>
      <ErrorMsg error={error} />
      <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
        <select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="open">Open (all)</option><option value="">All</option>{['assigned', 'in_progress', 'closed'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}</select>
        <select className="input" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}><option value="">{t('Priority')}: all</option>{['critical', 'high', 'medium', 'low'].map((p) => <option key={p} value={p}>{p}</option>)}</select>
        <select className="input" value={f.site_id} onChange={(e) => setF({ ...f, site_id: e.target.value })}><option value="">{t('Site')}: all</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
      </div>
      <Table head={['#', t('Site'), t('Title'), t('Priority'), t('Status'), 'SLA', 'Due']} empty={rows.length ? '' : 'No tickets'}>
        {rows.map((r) => (
          <tr key={r.id} className="cursor-pointer hover:bg-brand-light" onClick={() => setSel(r.id)}>
            <td className="td font-mono">{r.number}</td><td className="td">{r.site_name}</td><td className="td">{r.title}</td>
            <td className="td"><Badge value={r.priority} /></td><td className="td"><Badge value={r.status} /></td>
            <td className="td"><Badge value={r.sla.state} /> <span className="text-xs text-slate-500">{remaining(r.sla.remaining_ms)}</span></td>
            <td className="td whitespace-nowrap text-xs">{fmt(r.due_at)}</td>
          </tr>
        ))}
      </Table>
      {creating && <NewTicket sites={sites} onClose={() => setCreating(false)} onDone={() => { setCreating(false); load(); }} />}
      {sel && <Detail id={sel} role={role} users={users} onChanged={load} onClose={() => setSel(null)} />}
    </div>
  );
}
