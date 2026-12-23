/**
 * auth.js — JWT + role guards.
 * Roles: 'admin' (dashboard), 'student' (ATP registrant after approval).
 */
const jwt = require('jsonwebtoken');
const store = require('./store');
const SECRET = process.env.JWT_SECRET || 'osheq-dev-secret-change-me';

const sign = (payload) => jwt.sign(payload, SECRET, { expiresIn: '7d' });
const verify = (token) => { try { return jwt.verify(token, SECRET); } catch { return null; } };

const bearer = (req) => {
  const h = req.get('authorization') || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
};

/** Admin: valid admin JWT (Bearer) OR the legacy x-admin-key header. */
function adminOnly(req, res, next) {
  const payload = verify(bearer(req));
  if (payload && payload.role === 'admin') { req.admin = payload; return next(); }

  const key = req.get('x-admin-key') || req.query.key || '';
  const expected = process.env.ADMIN_KEY || 'osheq-admin-2026';
  if (key && key === expected) { req.admin = { role: 'admin', via: 'key' }; return next(); }

  return res.status(401).json({ ok: false, error: 'Admin sign-in required.' });
}

/** Student: valid JWT with role 'student'. */
function studentOnly(req, res, next) {
  const payload = verify(bearer(req));
  if (!payload || payload.role !== 'student') {
    return res.status(401).json({ ok: false, error: 'Student sign-in required.' });
  }
  req.student = payload;
  return ifActive(req, res, next);
}

/* token 7 din chalta hai, is liye block/delete har request par check hota hai */
async function ifActive(req, res, next) {
  try {
    const row = await store.findOne('registrations', { id: req.student.sub });
    if (!row || row.blocked) {
      return res.status(401).json({ ok: false, code: 'BLOCKED', error: 'This account is blocked or no longer exists.' });
    }
    return next();
  } catch (e) {
    return res.status(500).json({ ok: false, error: 'Could not check the account.' });
  }
}

/** Either admin or the student who owns the record. */
function selfOrAdmin(req, res, next) {
  const payload = verify(bearer(req));
  const key = req.get('x-admin-key') || req.query.key || '';
  if (key && key === (process.env.ADMIN_KEY || 'osheq-admin-2026')) return next();
  if (payload && payload.role === 'admin') return next();
  if (payload && payload.role === 'student') { req.student = payload; return ifActive(req, res, next); }
  return res.status(401).json({ ok: false, error: 'Sign-in required.' });
}

/** Optional auth — attaches a payload when present, never rejects. */
function optionalAuth(req, _res, next) {
  const payload = verify(bearer(req));
  if (payload) (payload.role === 'admin' ? (req.admin = payload) : (req.student = payload));
  next();
}

module.exports = { sign, verify, adminOnly, studentOnly, selfOrAdmin, optionalAuth };
