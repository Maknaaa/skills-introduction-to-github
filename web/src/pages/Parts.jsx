import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useT } from '../i18n.jsx';
import { Badge, ErrorMsg, Field, Modal, PageHeader, Table, fmt } from '../ui.jsx';

function NewRequest({ parts, onDone, onClose }) {
  const { t } = useT();
  const [f, setF] = useState({ part_id: parts[0]?.id, qty: 1, justification: '', ticket_id: '' });
  const [tickets, setTickets] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => { api('/tickets?status=open').then(setTickets); }, []);
  const submit = async (e) => {
    e.preventDefault();
    try { await api('/part-requests', { method: 'POST', body: { ...f, qty: Number(f.qty), ticket_id: f.ticket_id || null, site_id: tickets.find((x) => x.id === f.ticket_id)?.site_id } }); onDone(); } catch (err) { setError(err.message); }
  };
  return (
    <Modal title="Request spare part" onClose={onClose}><form onSubmit={submit}><ErrorMsg error={error} />
      <Field label="Part"><select className="input" value={f.part_id} onChange={(e) => setF({ ...f, part_id: e.target.value })}>{parts.map((p) => <option key={p.id} value={p.id}>{p.name} (stock {p.qty})</option>)}</select></Field>
      <Field label={t('Quantity')}><input className="input" type="number" min="1" step="any" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
      <Field label="Linked ticket"><select className="input" value={f.ticket_id} onChange={(e) => setF({ ...f, ticket_id: e.target.value })}><option value="">–</option>{tickets.map((x) => <option key={x.id} value={x.id}>{x.number} {x.title}</option>)}</select></Field>
      <Field label={t('Justification')}><textarea required className="input" rows={3} value={f.justification} onChange={(e) => setF({ ...f, justification: e.target.value })} /></Field>
      <button className="btn btn-primary w-full">{t('Create')}</button></form></Modal>
  );
}

export default function Parts({ role }) {
  const { t } = useT();
  const [tab, setTab] = useState('requests');
  const [parts, setParts] = useState([]);
  const [reqs, setReqs] = useState([]);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const load = useCallback(() => { api('/parts').then(setParts); api('/part-requests').then(setReqs); }, []);
  useEffect(() => { load(); }, [load]);

  const run = async (fn) => { setError(''); try { await fn(); load(); } catch (e) { setError(e.message); } };
  const review = (r, step, decision) => run(() => api(`/part-requests/${r.id}/${step}`, { method: 'POST', body: { decision, note: decision === 'reject' ? prompt('Reason for rejection?') || '' : '' } }));
  const receive = (p) => { const q = Number(prompt(`Goods received – quantity of "${p.name}"?`)); if (q > 0) run(() => api(`/parts/${p.id}/stock`, { method: 'POST', body: { type: 'in', qty: q, note: 'Goods received' } })); };

  const isMgr = ['manager', 'admin'].includes(role), isUni = ['unicef', 'admin'].includes(role), isStore = ['storekeeper', 'admin'].includes(role);
  const actions = (r) => (
    <div className="flex gap-1">
      {r.status === 'requested' && isMgr && <><button className="btn btn-primary !px-2 !py-1" onClick={() => review(r, 'manager-review', 'approve')}>{t('Approve')}</button><button className="btn btn-ghost !px-2 !py-1" onClick={() => review(r, 'manager-review', 'reject')}>{t('Reject')}</button></>}
      {r.status === 'manager_approved' && isUni && <><button className="btn btn-primary !px-2 !py-1" onClick={() => review(r, 'unicef-review', 'approve')}>{t('Approve')}</button><button className="btn btn-ghost !px-2 !py-1" onClick={() => review(r, 'unicef-review', 'reject')}>{t('Reject')}</button></>}
      {r.status === 'unicef_approved' && isStore && <button className="btn btn-primary !px-2 !py-1" onClick={() => run(() => api(`/part-requests/${r.id}/issue`, { method: 'POST' }))}>{t('Issue')}</button>}
    </div>
  );

  return (
    <div>
      <PageHeader title={t('Spare Parts')}>{['technician', 'manager', 'admin'].includes(role) && <button className="btn btn-primary" onClick={() => setAdding(true)}>＋ Request part</button>}</PageHeader>
      <ErrorMsg error={error} />
      <div className="mb-3 flex gap-2">{[['requests', t('Requests')], ['stock', t('Stock')]].map(([k, l]) => <button key={k} className={`btn ${tab === k ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'requests' ? (
        <Table head={['Part', t('Quantity'), t('Site'), 'Ticket', t('Justification'), 'Stock', t('Status'), '']} empty={reqs.length ? '' : 'No requests'}>
          {reqs.map((r) => (
            <tr key={r.id}><td className="td font-medium">{r.part_name}</td><td className="td">{r.qty}</td><td className="td">{r.site_name || '–'}</td><td className="td font-mono text-xs">{r.ticket_number || '–'}</td>
              <td className="td max-w-xs text-xs">{r.justification}</td><td className="td">{r.stock_qty}{!r.stock_ok && r.status !== 'issued' && <span className="ms-1 text-xs text-red-600">short</span>}</td>
              <td className="td"><Badge value={r.status} /></td><td className="td">{actions(r)}</td></tr>
          ))}
        </Table>
      ) : (
        <Table head={['SKU', 'Part', 'Category', t('Quantity'), 'Min', '']}>
          {parts.map((p) => (
            <tr key={p.id} className={p.low_stock ? 'bg-amber-50' : ''}><td className="td font-mono text-xs">{p.sku}</td><td className="td font-medium">{p.name}</td><td className="td">{p.category}</td>
              <td className="td font-bold">{p.qty}</td><td className="td">{p.min_qty}</td>
              <td className="td">{p.low_stock && <Badge value="high" />} {p.low_stock && <span className="text-xs font-semibold text-amber-700">{t('Low stock')}</span>} {isStore && <button className="btn btn-ghost ms-2 !px-2 !py-1" onClick={() => receive(p)}>+ In</button>}</td></tr>
          ))}
        </Table>
      )}
      {adding && <NewRequest parts={parts} onClose={() => setAdding(false)} onDone={() => { setAdding(false); load(); }} />}
    </div>
  );
}
