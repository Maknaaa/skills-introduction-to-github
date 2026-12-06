import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useT } from '../i18n.jsx';
import { ErrorMsg, Field, Modal, PageHeader, Table } from '../ui.jsx';

const ROLES = [['technician', 'Field Technician'], ['storekeeper', 'Storekeeper'], ['manager', 'Contract / Project Manager'], ['admin', 'EIS Admin'], ['unicef', 'UNICEF Viewer / Approver']];

export default function Users() {
  const { t } = useT();
  const [rows, setRows] = useState([]);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: '', email: '', role: 'technician', password: '', language: 'en' });
  const [error, setError] = useState('');
  const load = () => api('/users').then(setRows).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  const create = async (e) => { e.preventDefault(); try { await api('/users', { method: 'POST', body: f }); setAdding(false); setF({ ...f, name: '', email: '', password: '' }); load(); } catch (err) { setError(err.message); } };
  const patch = (u, body) => api(`/users/${u.id}`, { method: 'PATCH', body }).then(load).catch((e) => setError(e.message));
  return (
    <div>
      <PageHeader title={t('Users')}><button className="btn btn-primary" onClick={() => setAdding(true)}>＋ {t('Add user')}</button></PageHeader>
      <ErrorMsg error={error} />
      <Table head={[t('Name'), t('Email'), t('Role'), t('Active')]}>
        {rows.map((u) => (
          <tr key={u.id}><td className="td font-medium">{u.name}</td><td className="td">{u.email}</td>
            <td className="td"><select className="input !w-auto !py-1" value={u.role} onChange={(e) => patch(u, { role: e.target.value })}>{ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></td>
            <td className="td"><input type="checkbox" checked={u.active} onChange={(e) => patch(u, { active: e.target.checked })} /></td></tr>
        ))}
      </Table>
      {adding && (
        <Modal title={t('Add user')} onClose={() => setAdding(false)}><form onSubmit={create}>
          <Field label={t('Name')}><input className="input" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label={t('Email')}><input className="input" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label={t('Role')}><select className="input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
          <Field label={t('Password') + ' (8+)'}><input className="input" type="password" minLength={8} required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
          <button className="btn btn-primary w-full">{t('Create')}</button></form></Modal>
      )}
    </div>
  );
}
