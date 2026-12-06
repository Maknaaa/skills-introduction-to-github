import { useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { getSession, setSession, api } from './api.js';
import { useT } from './i18n.jsx';
import { ErrorMsg, Field, cx } from './ui.jsx';
import Overview from './pages/Overview.jsx';
import Tickets from './pages/Tickets.jsx';
import Sites from './pages/Sites.jsx';
import Parts from './pages/Parts.jsx';
import Reports from './pages/Reports.jsx';
import Users from './pages/Users.jsx';

function Login() {
  const { t } = useT();
  const nav = useNavigate();
  const [f, setF] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try { setSession(await api('/auth/login', { method: 'POST', body: f })); nav('/'); } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  return (
    <div className="flex min-h-screen items-center justify-center bg-brand p-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-5 text-center">
          <div className="mx-auto mb-2 flex h-14 w-14 items-center justify-center rounded-full bg-brand text-2xl text-white">☀</div>
          <h1 className="text-xl font-bold text-brand">EIS SolarGuard</h1>
          <p className="text-sm text-slate-500">O&amp;M Platform · UNICEF Sudan</p>
        </div>
        <ErrorMsg error={error} />
        <Field label={t('Email')}><input className="input" type="email" required autoFocus value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label={t('Password')}><input className="input" type="password" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
        <button className="btn btn-primary w-full" disabled={busy}>{t('Sign in')}</button>
        <p className="mt-4 text-center text-xs text-slate-400">Demo: manager@eis.example / Passw0rd!</p>
      </form>
    </div>
  );
}

const NAV = [
  ['/', 'Overview', null], ['/tickets', 'Tickets', null], ['/sites', 'Sites', null], ['/parts', 'Spare Parts', null],
  ['/reports', 'Reports', ['admin', 'manager', 'unicef', 'storekeeper']], ['/users', 'Users', ['admin']],
];

function Shell({ session }) {
  const { t, lang, setLang } = useT();
  const nav = useNavigate();
  const role = session.user.role;
  return (
    <div className="min-h-screen md:flex">
      <aside className="bg-brand text-white md:w-60 md:shrink-0">
        <div className="flex items-center justify-between p-4 md:block">
          <div><div className="text-lg font-extrabold">☀ {t('EIS SolarGuard')}</div><div className="text-xs text-blue-200">O&amp;M Platform</div></div>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-2 pb-2 md:block md:space-y-1">
          {NAV.filter(([, , roles]) => !roles || roles.includes(role)).map(([to, label]) => (
            <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => cx('block whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium', isActive ? 'bg-white text-brand' : 'text-blue-100 hover:bg-brand-dark')}>{t(label)}</NavLink>
          ))}
        </nav>
        <div className="hidden p-4 text-sm md:absolute md:bottom-0 md:block md:w-60">
          <div className="font-semibold">{session.user.name}</div>
          <div className="mb-2 text-xs capitalize text-blue-200">{role}</div>
          <div className="flex gap-2">
            <button className="rounded bg-brand-dark px-2 py-1 text-xs" onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}>{lang === 'en' ? 'العربية' : 'English'}</button>
            <button className="rounded bg-brand-dark px-2 py-1 text-xs" onClick={() => { setSession(null); nav('/login'); }}>{t('Sign out')}</button>
          </div>
        </div>
        <div className="flex gap-2 px-4 pb-3 md:hidden">
          <button className="rounded bg-brand-dark px-2 py-1 text-xs" onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}>{lang === 'en' ? 'العربية' : 'English'}</button>
          <button className="rounded bg-brand-dark px-2 py-1 text-xs" onClick={() => { setSession(null); nav('/login'); }}>{t('Sign out')}</button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-4 md:p-6">
        <Routes>
          <Route path="/" element={<Overview />} />
          <Route path="/tickets" element={<Tickets role={role} me={session.user} />} />
          <Route path="/sites" element={<Sites role={role} />} />
          <Route path="/parts" element={<Parts role={role} />} />
          <Route path="/reports" element={<Reports role={role} />} />
          <Route path="/users" element={role === 'admin' ? <Users /> : <Navigate to="/" />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>
    </div>
  );
}

export default function App() {
  useLocation(); // re-read the session on every navigation (login/logout)
  const session = getSession();
  return (
    <Routes>
      <Route path="/login" element={session ? <Navigate to="/" /> : <Login />} />
      <Route path="/*" element={session ? <Shell session={session} /> : <Navigate to="/login" />} />
    </Routes>
  );
}
