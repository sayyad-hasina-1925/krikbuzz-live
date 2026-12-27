import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import pool from './db.js';

const JWT_SECRET =
  process.env.JWT_SECRET ||
  (process.env.NODE_ENV === 'production'
    ? crypto.randomBytes(32).toString('hex')
    : 'krikbuzz-dev-secret-change-in-production');

if (!process.env.JWT_SECRET) {
  console.warn(
    '[auth] JWT_SECRET not set. Using fallback secret (set JWT_SECRET in production).'
  );
}

export function sanitizeUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    points: Number(user.points ?? 0),
  };
}

export function signToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

export function verifyToken(token) {
  return jwt.verify(token, JWT_SECRET);
}

export async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const payload = verifyToken(match[1]);
    const { rows } = await pool.query(
      'SELECT id, name, email, role, points FROM users WHERE id = $1',
      [payload.sub]
    );

    if (rows.length === 0) {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }

    req.user = sanitizeUser(rows[0]);
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function requireAdmin(req, res, next) {
  return requireAuth(req, res, () => {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Admin role required' });
    }
    return next();
  });
}
