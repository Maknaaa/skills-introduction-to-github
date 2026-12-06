import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { migrate } from './migrate.js';
import { q } from './db.js';
import { auth, users } from './routes/auth.js';
import { sites, equipment } from './routes/sites.js';
import { tickets } from './routes/tickets.js';
import { parts, requests } from './routes/parts.js';
import { readings, checklists, media, integrations } from './routes/field.js';
import { dashboard, reports } from './routes/reports.js';
import { sync } from './routes/sync.js';

const app = express();
app.set('trust proxy', 1);
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin: (process.env.CORS_ORIGIN || '*').split(','), exposedHeaders: ['Content-Disposition'] }));
app.use(express.json({ limit: '5mb' }));

app.get('/api/health', async (req, res) => {
  try { await q('SELECT 1'); res.json({ ok: true }); } catch { res.status(503).json({ ok: false }); }
});

app.use('/api/auth', auth);
app.use('/api/users', users);
app.use('/api/sites', sites);
app.use('/api/equipment', equipment);
app.use('/api/tickets', tickets);
app.use('/api/parts', parts);
app.use('/api/part-requests', requests);
app.use('/api/readings', readings);
app.use('/api/checklists', checklists);
app.use('/api/media', media);
app.use('/api/integrations', integrations);
app.use('/api/dashboard', dashboard);
app.use('/api/reports', reports);
app.use('/api/sync', sync);

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  if (err.code === '22P02') return res.status(400).json({ error: 'Invalid identifier or value' });
  if (err.code === '23505') return res.status(409).json({ error: 'Already exists' });
  if (err.code === '23503') return res.status(400).json({ error: 'Unknown reference' });
  res.status(500).json({ error: 'Internal error' });
});

await migrate();
const port = Number(process.env.PORT || 4000);
app.listen(port, '0.0.0.0', () => console.log(`SolarGuard API on :${port}`));
