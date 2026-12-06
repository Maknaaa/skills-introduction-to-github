import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { q, audit } from '../db.js';
import { signAccess, signRefresh, verifyRefresh, authenticate, requireRole, wrap } from '../auth.js';
import { hit, clear } from '../redis.js';

export const auth = Router();
const pub = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, language: u.language, phone: u.phone });

auth.post('/login', wrap(async (req, res) => {
  const email = String(req.body.email || '').toLowerCase().trim();
  const key = `login:${email}`;
  if ((await hit(key, 900)) > 8) return res.status(429).json({ error: 'Too many attempts, try again in 15 minutes' });
  const { rows } = await q('SELECT * FROM users WHERE email=$1 AND active', [email]);
  const u = rows[0];
  if (!u || !(await bcrypt.compare(String(req.body.password || ''), u.password_hash))) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  await clear(key);
  audit(u.id, 'login', 'user', u.id);
  res.json({ token: signAccess(u), refreshToken: signRefresh(u), user: pub(u) });
}));

// Used by the Android app after biometric unlock (refresh token lives in EncryptedSharedPreferences)
auth.post('/refresh', wrap(async (req, res) => {
  try {
    const p = verifyRefresh(req.body.refreshToken);
    const { rows } = await q('SELECT * FROM users WHERE id=$1 AND active', [p.sub]);
    if (!rows[0]) return res.status(401).json({ error: 'User disabled' });
    res.json({ token: signAccess(rows[0]), user: pub(rows[0]) });
  } catch {
    res.status(401).json({ error: 'Invalid refresh token' });
  }
}));

auth.get('/me', authenticate, wrap(async (req, res) => {
  const { rows } = await q('SELECT * FROM users WHERE id=$1', [req.user.id]);
  res.json(pub(rows[0]));
}));

export const users = Router();
users.use(authenticate);
// Everyone signed in can list people (names on tickets); only admin can mutate.
users.get('/', wrap(async (req, res) => {
  const { rows } = await q('SELECT id,email,name,phone,role,language,active FROM users ORDER BY name');
  res.json(rows);
}));
users.post('/', requireRole('admin'), wrap(async (req, res) => {
  const { email, name, phone, role, password, language = 'en' } = req.body;
  if (!email || !name || !role || !password || password.length < 8) return res.status(400).json({ error: 'email, name, role and password (8+ chars) required' });
  const { rows } = await q(
    'INSERT INTO users(email,name,phone,role,language,password_hash) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id,email,name,phone,role,language,active',
    [email.toLowerCase(), name, phone, role, language, await bcrypt.hash(password, 10)]);
  audit(req.user.id, 'create', 'user', rows[0].id);
  res.status(201).json(rows[0]);
}));
users.patch('/:id', requireRole('admin'), wrap(async (req, res) => {
  const { name, phone, role, active, language, password } = req.body;
  const { rows } = await q(
    `UPDATE users SET name=COALESCE($2,name), phone=COALESCE($3,phone), role=COALESCE($4,role), active=COALESCE($5,active),
       language=COALESCE($6,language), password_hash=COALESCE($7,password_hash) WHERE id=$1
     RETURNING id,email,name,phone,role,language,active`,
    [req.params.id, name, phone, role, active, language, password ? await bcrypt.hash(password, 10) : null]);
  if (!rows[0]) return res.status(404).json({ error: 'Not found' });
  audit(req.user.id, 'update', 'user', req.params.id, { role, active });
  res.json(rows[0]);
}));
