import { useT } from './i18n.jsx';

export const cx = (...a) => a.filter(Boolean).join(' ');

const TONES = {
  critical: 'bg-red-100 text-red-800', high: 'bg-orange-100 text-orange-800', medium: 'bg-amber-100 text-amber-800', low: 'bg-slate-100 text-slate-700',
  on_time: 'bg-green-100 text-green-800', met: 'bg-green-100 text-green-800', at_risk: 'bg-amber-100 text-amber-800', breached: 'bg-red-100 text-red-800',
  open: 'bg-blue-100 text-blue-800', assigned: 'bg-indigo-100 text-indigo-800', in_progress: 'bg-sky-100 text-sky-800', closed: 'bg-slate-200 text-slate-700',
  requested: 'bg-blue-100 text-blue-800', manager_approved: 'bg-indigo-100 text-indigo-800', unicef_approved: 'bg-teal-100 text-teal-800', issued: 'bg-green-100 text-green-800', rejected: 'bg-red-100 text-red-800',
  operational: 'bg-green-100 text-green-800', degraded: 'bg-amber-100 text-amber-800', fault: 'bg-red-100 text-red-800', offline: 'bg-slate-200 text-slate-700',
};
const LABEL = { on_time: 'On time', at_risk: 'At risk', breached: 'Breached', met: 'Met', critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', requested: 'Requested', issued: 'Issued', rejected: 'Rejected' };

export function Badge({ value }) {
  const { t } = useT();
  const text = LABEL[value] || String(value || '').replaceAll('_', ' ');
  return <span className={cx('inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold capitalize', TONES[value] || 'bg-slate-100 text-slate-700')}>{t(text.charAt(0).toUpperCase() + text.slice(1))}</span>;
}

export function Modal({ title, onClose, children, wide }) {
  const { t } = useT();
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4" onClick={onClose}>
      <div className={cx('mt-10 w-full rounded-xl bg-white p-5 shadow-xl', wide ? 'max-w-3xl' : 'max-w-lg')} onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-brand">{title}</h2>
          <button className="text-2xl leading-none text-slate-400 hover:text-slate-700" onClick={onClose} aria-label={t('Close')}>×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export const Field = ({ label, children }) => (
  <label className="mb-3 block text-sm font-medium text-slate-700">{label}<div className="mt-1">{children}</div></label>
);

export const ErrorMsg = ({ error }) => (error ? <p className="mb-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p> : null);

export const PageHeader = ({ title, children }) => (
  <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h1 className="text-2xl font-bold text-brand">{title}</h1><div className="flex gap-2">{children}</div></div>
);

export const Table = ({ head, children, empty }) => (
  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
    <table className="w-full"><thead className="border-b bg-slate-50"><tr>{head.map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
      <tbody className="divide-y divide-slate-100">{children}</tbody></table>
    {empty && <p className="p-6 text-center text-sm text-slate-500">{empty}</p>}
  </div>
);

export function remaining(ms) {
  if (ms == null) return '';
  const a = Math.abs(ms), h = Math.floor(a / 3600e3), m = Math.floor((a % 3600e3) / 60e3);
  const txt = h >= 48 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${h}h ${m}m`;
  return ms < 0 ? `${txt} overdue` : `${txt} left`;
}
export const fmt = (v) => (v ? new Date(v).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '–');
