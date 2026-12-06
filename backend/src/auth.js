import jwt from 'jsonwebtoken';

const SECRET = process.env.JWT_SECRET || 'dev-secret';
const REFRESH = process.env.JWT_REFRESH_SECRET || 'dev-refresh-secret';

export const signAccess = (u) => jwt.sign({ sub: u.id, role: u.role, name: u.name }, SECRET, { expiresIn: '12h' });
export const signRefresh = (u) => jwt.sign({ sub: u.id }, REFRESH, { expiresIn: '30d' });
export const verifyRefresh = (t) => jwt.verify(t, REFRESH);

/** Authenticate: sets req.user = { id, role, name } */
export function authenticate(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : req.query.token; // ?token= allows report downloads via link
  if (!token) return res.status(401).json({ error: 'Missing token' });
  try {
    const p = jwt.verify(token, SECRET);
    req.user = { id: p.sub, role: p.role, name: p.name };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

/** RBAC guard. admin always passes. */
export const requireRole = (...roles) => (req, res, next) =>
  req.user.role === 'admin' || roles.includes(req.user.role)
    ? next()
    : res.status(403).json({ error: `Requires role: ${roles.join(' or ')}` });

export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
