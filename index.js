/**
 * OSHEQ unified API
 * ---------------------------------------------------------------
 * One backend for the public site and the admin dashboard.
 *
 *  1. Public registration  : name, DOB, email, course  -> status "pending"
 *  2. Admin approval       : random password, bcrypt hash, email to the
 *                            same address that registered
 *  3. Student login        : JWT (role "student")
 *  4. Certificate request  : prefilled with name / course / email / DOB
 *  5. Admin approval       : PDF generated, QR verify link, email sent
 *  6. My applications      : status + download link for every request
 *  7. Admin CRUD           : academies + students (registrations)
 *
 * Data layer : Mongo (MONGO_URI) or data/db.json  — see src/store.js
 * PDF engine : pure JS (pdf-lib + pureimage)      — see src/render-pdf.js
 */
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const store = require('./src/store');
const mailer = require('./src/mailer');
const cert = require('./src/certService');
const courseCatalog = require('./src/courses');
const cloud = require('./src/cloudinary');
const { sign, adminOnly, studentOnly, selfOrAdmin } = require('./src/auth');

/* ---------------------------------------------------------------- academy
   Ek academy account sirf apne students dekhe/deal kare. Student ka `academy`
   field us academy ke naam se match hota hai (case/space ignore). */
const academyOfName = (row) => String(
  (row && (row.type === 'academy' ? (row.academy || row.name) : (row.academy || ''))) || ''
).trim();
const sameAcademy = (a, b) =>
  String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase() && String(a || '').trim() !== '';


const app = express();
app.set('trust proxy', 1);

/* ----------------------------------------------------------- YOUR DOMAIN
 * One place for every public URL. Set these in backend/.env:
 *
 *   BASE_DOMAIN=https://oshas.us        <- your website (no trailing slash)
 *   API_URL=https://oshas.us            <- where THIS api is reachable
 *   VERIFY_BASE_URL=                    <- optional, default: <BASE_DOMAIN>/verify
 *
 * QR codes, verify links, download links and email links are all built from
 * here, and CORS accepts BASE_DOMAIN automatically. Nothing is hardcoded.
 */
const trimSlash = (v) => String(v || '').trim().replace(/\/+$/, '');
const envBaseDomain = trimSlash(process.env.BASE_DOMAIN || process.env.PUBLIC_SITE_URL);
const envApiUrl = trimSlash(process.env.API_URL || process.env.BACKEND_BASE_URL);

/* ------------------------------------------------------------------ CORS
 * Must be registered BEFORE body parsers and routes, so that the OPTIONS
 * preflight is answered even when the request carries no body.
 *
 * Allowed by default:
 *   - anything in CORS_ORIGINS (comma separated)
 *   - any localhost / 127.0.0.1 / LAN IP on any port  (CRA jumps 3000 -> 3001)
 *   - *.vercel.app / *.netlify.app / *.onrender.com deployments
 *   - everything, when ALLOW_ALL_ORIGINS=true
 */
const CORS_ORIGINS = [
  ...(process.env.CORS_ORIGINS || '').split(','),
  envBaseDomain,
  envApiUrl,
].map(s => trimSlash(s)).filter(Boolean);

const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d{1,5})?$/i;
const HOSTED_ORIGIN = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.(vercel\.app|netlify\.app|onrender\.com|railway\.app)$/i;

function originAllowed(origin) {
  if (!origin) return true;                                   // curl / same-origin
  if (String(process.env.ALLOW_ALL_ORIGINS || '').toLowerCase() === 'true') return true;
  const o = String(origin).replace(/\/+$/, '');
  if (CORS_ORIGINS.includes(o)) return true;
  // same host, any scheme (http://oshas.us vs https://oshas.us behind a proxy)
  try {
    if (envBaseDomain && new URL(o).host === new URL(envBaseDomain).host) return true;
  } catch (_) {}
  if (LOCAL_ORIGIN.test(o)) return true;
  if (HOSTED_ORIGIN.test(o)) return true;
  return false;
}

const corsOptions = {
  origin(origin, cb) {
    const ok = originAllowed(origin);
    if (!ok) console.warn('[cors] blocked origin:', origin, '| allowed:', CORS_ORIGINS.join(', ') || '(only localhost/LAN)');
    cb(null, ok);
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-admin-key', 'Accept', 'Origin', 'X-Requested-With'],
  exposedHeaders: ['Content-Disposition'],
  credentials: true,
  maxAge: 86400,
  optionsSuccessStatus: 204,
};

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));   // explicit preflight for every path

/* --------------------------------------------------------------- GZIP
 * JSON list payloads were 150-250 KB uncompressed; gzip takes them under
 * ~20 KB so the admin panel paints immediately on a phone or slow link.
 * Implemented with node's zlib so there is no extra dependency to install.
 */
const zlib = require('zlib');
app.use((req, res, next) => {
  if (!/\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) return next();
  const json = res.json.bind(res);
  res.json = (body) => {
    let buf;
    try { buf = Buffer.from(JSON.stringify(body)); } catch (_) { return json(body); }
    if (buf.length < 1024) return json(body);
    let gz;
    try { gz = zlib.gzipSync(buf, { level: 6 }); } catch (_) { return json(body); }
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('Content-Length', gz.length);
    return res.end(gz);
  };
  return next();
});

/* --------------------------------------------- list-view field projections
 * Only the columns the tables actually render travel from Mongo to Node.
 */
const REG_PROJECTION = {
  _id: 0, id: 1, name: 1, email: 1, dob: 1, course: 1, type: 1, academy: 1,
  phone: 1, status: 1, createdAt: 1, approvedAt: 1, rejectedAt: 1,
  rejectReason: 1, emailsSent: 1, passwordHash: 1, certificateGroup: 1,
  fatherName: 1, cnic: 1, phone: 1, source: 1 };
const CERT_PROJECTION = {
  _id: 0, id: 1, certNo: 1, name: 1, studentEmail: 1, course: 1, template: 1,
  dob: 1, accountType: 1, academyName: 1, academy: 1, status: 1, createdAt: 1,
  issuedAt: 1, rejectedAt: 1, rejectReason: 1, verifyUrl: 1, storage: 1, pdfUrl: 1,
};
const REG_SEARCH_FIELDS = ['name', 'email', 'course', 'academy', 'phone'];
const CERT_SEARCH_FIELDS = ['name', 'studentEmail', 'course', 'certNo', 'academyName'];

app.use(express.json({ limit: '4mb' }));
app.use(express.urlencoded({ extended: true }));

app.use('/assets', express.static(path.join(__dirname, 'assets'), { maxAge: '7d' }));

/* ------------------------------------------------ boot before any route
 * store.init() (Mongo connect + indexes) and loadConfig() used to be kicked
 * off after the routes were registered. On a serverless cold start the first
 * request therefore hit the handlers while the store was still uninitialised,
 * which surfaced as a bare 500. Now every request waits for boot() once, and
 * a failure is reported as 503 with a readable reason instead of a 500.
 */
app.use((req, res, next) => {
  boot()
    .then(() => next())
    .catch((e) => {
      console.error('[boot] failed:', e && e.stack ? e.stack : e);
      res.status(503).json({
        ok: false,
        error: 'The API could not reach its database. Check MONGO_URI and the Atlas IP whitelist.',
        detail: String((e && e.message) || e),
      });
    });
});


/* ------------------------------------------------------------------ utils */
const backendBase = (req) => envApiUrl || (envBaseDomain || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
const siteBase = () => envBaseDomain || backendBase({ protocol: 'http', get: () => process.env.HOST || 'localhost:5000' });
/** Public verification page, e.g. https://oshas.us/verify/130192 */
const verifyBase = () => trimSlash(process.env.VERIFY_BASE_URL) || `${siteBase()}/verify`;
const verifyLink = (certNo) => `${verifyBase()}/${encodeURIComponent(certNo)}`;
/* Provider line on the certificate — admin editable at runtime and persisted,
   so changing it in Settings never keeps showing the old name. */
let CONFIG = { provider: (process.env.CERT_PROVIDER || 'Safety Solution Pvt Ltd.').trim() };
const CONFIG_ID = 'app';
const provider = () => (CONFIG.provider || '').trim() || 'Safety Solution Pvt Ltd.';
const PROVIDER = provider;

async function loadConfig() {
  try {
    const row = await store.findOne('settings', { id: CONFIG_ID });
    if (row) {
      if (row.provider != null && String(row.provider).trim()) CONFIG.provider = String(row.provider).trim();
      if (row.courseDefault) CONFIG.courseDefault = String(row.courseDefault).trim();
    }
  } catch (_) {}
}
const clean = (v) => String(v == null ? '' : v).trim();
const lower = (v) => clean(v).toLowerCase();
/** Admin gate: every new registration waits for an admin decision. */
const isEmail = (v) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(v || ''));

/** 2026-04-19 style ISO day, accepting dd/mm/yyyy too. */
function normaliseDob(input) {
  const s = clean(input);
  if (!s) return '';
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (m) return `${m[3]}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  return '';
}

const randomPassword = () =>
  'Osh' + crypto.randomBytes(3).toString('hex').toUpperCase() + crypto.randomBytes(2).toString('hex') + '!';

/** Public shape of a registration — never leaks the hash. */
/* One place that decides where a notification goes: always the address the
   person typed at registration. No fallbacks, no admin address. */
const mailTo = (row) => String((row && row.email) || '').trim().toLowerCase();

const publicRegistration = (r) => ({
  id: r.id,
  name: r.name,
  email: r.email,
  dob: r.dob || '',
  course: r.course || '',
  template: courseCatalog.templateFor(r.course || ''),
  type: r.type || 'student',
  academy: r.academy || '',
  fatherName: r.fatherName || '',
  cnic: r.cnic || '',
  phone: r.phone || '',
  source: r.source || '',
  status: r.status || 'pending',
  blocked: Boolean(r.blocked),
  createdAt: r.createdAt,
  approvedAt: r.approvedAt || null,
  rejectedAt: r.rejectedAt || null,
  rejectReason: r.rejectReason || '',
  emailsSent: r.emailsSent || 0,
  hasPassword: Boolean(r.passwordHash),
});

/* --------------------------------------------------------------- health */
app.get('/api/health', (req, res) => res.json({
    provider: provider(),
    baseDomain: siteBase(),
    apiUrl: backendBase(req),
    verifyBase: verifyBase(),
  ok: true,
  uptime: Math.round(process.uptime()),
  store: store.mode,
  mailer: mailer.configured() ? 'smtp' : 'outbox',
  renderer: 'pure-js',
  cloudinary: cloud.isConfigured(),
  cors: {
    requested: CORS_ORIGINS,
    allowAll: String(process.env.ALLOW_ALL_ORIGINS || '').toLowerCase() === 'true',
    localhostAnyPort: true,
  },
  version: '5.0.1',
}));

/* CORS smoke test — open /api/cors-check in the browser to see what the API thinks. */
app.get('/api/cors-check', (req, res) => res.json({
  ok: true,
  origin: req.get('origin') || '(none)',
  allowed: originAllowed(req.get('origin')),
  allowOriginHeader: res.getHeader('Access-Control-Allow-Origin') || '(none)',
  configured: CORS_ORIGINS,
}));

/* =====================================================================
   1. PUBLIC REGISTRATION
   ===================================================================== */
/* One switch for the whole flow (backend/.env):
 *   AUTO_APPROVE_REGISTRATIONS=false -> signups wait for the admin (default)
 *   AUTO_APPROVE_REGISTRATIONS=true  -> signup is approved at once and the
 *                                      password is emailed immediately
 */
const autoApprove = () => String(process.env.AUTO_APPROVE_REGISTRATIONS || '').toLowerCase() === 'true';

/** Approve a fresh signup in place (only when autoApprove() is on). */
async function autoApproveRow(row) {
  const password = randomPassword();
  const passwordHash = await bcrypt.hash(password, 10);
  const updated = await store.update('registrations', { id: row.id }, {
    status: 'approved', approvedAt: new Date().toISOString(),
    passwordHash, mustChangePassword: true, rejectReason: '',
  });
  const loginUrl = `${siteBase()}/login`;
  const mail = await mailer.safeSend({
    to: updated.email,
    ...mailer.credentialsEmail({ name: updated.name, course: updated.course, email: updated.email, password, loginUrl }),
  });
  return { registration: updated, credentials: { email: updated.email, password, loginUrl }, mail };
}

async function registerHandler(req, res) {
  try {
    const body = req.body || {};
    const name = clean(body.name);
    const email = lower(body.email);
    const course = clean(body.course);
    const dob = normaliseDob(body.dob);
    const academy = clean(body.academy);
    const phone = clean(body.phone);
    /* Do tarah ke account: student (certificate) aur academy (ATP / training
       provider). Login page par bhi yehi type chuna jata hai. */
    const type = (clean(body.type || body.role) || 'student').toLowerCase() === 'academy' ? 'academy' : 'student';

    if (!name) return res.status(400).json({ ok: false, error: 'Name is required.' });
    if (!isEmail(email)) return res.status(400).json({ ok: false, error: 'Enter a valid email address.' });
    if (!course) return res.status(400).json({ ok: false, error: 'Select a course.' });
    if (!dob) return res.status(400).json({ ok: false, error: 'Date of birth is required (YYYY-MM-DD).' });

    const existing = (await store.find('registrations', { email })).filter(r => (r.type || 'student') === type);
    if (existing.some(r => r.status === 'approved')) {
      return res.status(409).json({ ok: false, error: 'This email already has an approved account — sign in.', status: 'approved' });
    }
    if (existing.some(r => r.status === 'pending')) {
      return res.status(409).json({ ok: false, error: 'An application for this email is already pending with the admin.', status: 'pending' });
    }

    /* Har naya registration PENDING hota hai. Sirf admin approve karta hai,
       aur approve hone par hi password usi email par jata hai. */
    const row = await store.insert('registrations', {
      name, email, course, dob, academy, phone,
      type,
      courseGroup: courseCatalog.groupKeyFor(course),
      courseGroupName: courseCatalog.groupNameFor(course),
      status: 'pending',
      passwordHash: null,
      approvedAt: null,
      rejectedAt: null,
      rejectReason: '',
      mustChangePassword: false,
      source: clean(body.source) || 'website',
    });

    console.log('[register] pending', email, course);

    mailer.safeSend({
      to: email,
      subject: 'OSHEQ registration received - pending approval',
      text: `Hello ${name},\n\nYour registration has been submitted and is waiting for admin approval.\nCourse: ${course}\n\nOnce approved, the login password arrives on this email.\n\n- OSHEQ Certification`,
      html: `<p>Hello <b>${name}</b>,</p><p>Your registration has been submitted and is waiting for <b>admin approval</b>.</p><p><b>Course:</b> ${course}</p><p>Once approved, the login password arrives on this email.</p>`,
    }).catch(() => {});

    if (autoApprove()) {
      const out = await autoApproveRow(row);
      return res.json({
        ok: true,
        status: 'approved',
        autoApproved: true,
        token: sign({ role: 'student', id: out.registration.id, email: out.registration.email, type: out.registration.type || 'student' }),
        message: 'Registration approved. The password is on its way to this email.',
        registration: publicRegistration(out.registration),
        credentials: out.credentials,
        mail: out.mail,
      });
    }

    res.json({
      ok: true,
      status: 'pending',
      autoApproved: false,
      token: null,
      message: 'Registration submitted. The admin will review it and the password will arrive on this email.',
      registration: publicRegistration(row),
    });
  } catch (e) {
    console.error('[register]', e);
    res.status(500).json({ ok: false, error: 'Could not save the registration.' });
  }
}

app.post('/api/register', registerHandler);

/* Courses — ek hi source of truth. Har course ka apna certificate template
   hota hai (First Aid = purana OSHEQ design, baqi = naya OSHAS design). */
const COURSES = courseCatalog.courseNames();

app.get('/api/courses', (req, res) => {
  /* ?group=firstaid|other -> sirf usi bucket ke courses (login ke baad UI + API dono). */
  const bucket = String(req.query.group || '').toLowerCase();
  const groups = (bucket === 'firstaid' || bucket === 'other')
    ? courseCatalog.forGroup(bucket)
    : courseCatalog.grouped();
  res.json({
    ok: true,
    courses: groups.flatMap(g => g.courses),
    groups,
    group: bucket || '',
    templates: { osheq: 'First Aid design', oshas: 'Standard design' },
    defaultTemplate: 'oshas',
  });
});

/* legacy alias used by the older ATP page */
app.post('/api/atp/apply', async (req, res) => {
  req.body = {
    ...req.body,
    course: clean(req.body.course) || 'OSHA 30-Hour General Industry',
    dob: req.body.dob || req.body.dateOfBirth || '1990-01-01',
    academy: clean(req.body.academy || req.body.organization),
  };
  return registerHandler(req, res);
});

/* Public status lookup — lets the login page show Pending / Rejected without
   a password. Only status fields are returned, never the hash. */
app.post('/api/registration-status', async (req, res) => {
  try {
    const email = lower(req.body && req.body.email);
    if (!isEmail(email)) return res.status(400).json({ ok: false, error: 'Enter a valid email address.' });
    const row = await store.findOne('registrations', { email });
    if (!row) return res.json({ ok: true, found: false, status: 'none', error: 'No registration found for this email.' });
    res.json({
      ok: true,
      found: true,
      status: row.status || 'pending',
      reason: row.rejectReason || '',
      name: row.name || '',
      course: row.course || '',
      createdAt: row.createdAt || null,
      approvedAt: row.approvedAt || null,
      rejectedAt: row.rejectedAt || null,
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: 'Status check fail hua.' });
  }
});

/* =====================================================================
   2. ADMIN AUTH
   ===================================================================== */
app.post('/api/admin/login', async (req, res) => {
  try {
    const email = lower(req.body && req.body.email);
    const password = String((req.body && req.body.password) || '');
    const envEmail = lower(process.env.ADMIN_EMAIL || 'admin@osheq.us');
    const envPass = process.env.ADMIN_PASSWORD || process.env.ADMIN_KEY || 'osheq-admin-2026';

    const byEmail = email ? email === envEmail : true;
    const passOk = password === envPass;
    if (!byEmail || !passOk) {
      return res.status(401).json({ ok: false, error: 'Admin email or password is incorrect.' });
    }
    res.json({
      ok: true,
      token: sign({ role: 'admin', email: envEmail }),
      admin: { email: envEmail, name: 'Administrator' },
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: 'Sign-in failed.' });
  }
});

/* =====================================================================
   3. ADMIN — registrations (students)
   ===================================================================== */
/* ---------------------------------------------------------- academy panel
   Academy login karke apne students khud register kar sakti hai. Har student
   usi academy ke naam se tag hota hai, is liye academy ko sirf apne students
   dikhte hain aur admin panel me bhi usi academy ke neeche aate hain. */
async function accountOf(req) {
  const row = await store.findOne('registrations', { id: req.student.sub });
  return row || null;
}

app.get('/api/academy/students', studentOnly, async (req, res) => {
  try {
    const me = await accountOf(req);
    if (!me) return res.status(404).json({ ok: false, error: 'Account not found.' });
    if ((me.type || 'student') !== 'academy') {
      return res.status(403).json({ ok: false, error: 'Only an academy account has students.' });
    }
    const name = academyOfName(me);
    const all = await store.find('registrations', { type: 'student' });
    const mine = all.filter(r => sameAcademy(r.academy, name));
    const counts = mine.reduce((a, r) => {
      const k = r.status || 'pending'; a[k] = (a[k] || 0) + 1; return a;
    }, {});
    /* Certificate applications bhi saath — academy ko pata rahe kis student ka
       certificate pending / approved hai. */
    const ids = new Set(mine.map(r => r.id));
    const allCerts = await store.find('certificates');
    const perStudent = {};
    const certSummary = { total: 0, pending: 0, issued: 0, rejected: 0 };
    for (const c of allCerts) {
      if (!ids.has(c.registrationId)) continue;
      const st = c.status || 'pending';
      const box = perStudent[c.registrationId] || (perStudent[c.registrationId] = { total: 0, pending: 0, issued: 0, rejected: 0 });
      box.total++; box[st] = (box[st] || 0) + 1;
      certSummary.total++; certSummary[st] = (certSummary[st] || 0) + 1;
    }
    res.json({
      ok: true, academy: name, total: mine.length, counts, certSummary,
      students: mine.map(r => ({ ...publicRegistration(r), certificates: perStudent[r.id] || { total: 0, pending: 0, issued: 0, rejected: 0 } })),
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message || 'Could not load students.' });
  }
});

app.post('/api/academy/students', studentOnly, async (req, res) => {
  try {
    const me = await accountOf(req);
    if (!me) return res.status(404).json({ ok: false, error: 'Account not found.' });
    if ((me.type || 'student') !== 'academy') {
      return res.status(403).json({ ok: false, error: 'Only an academy account can add students.' });
    }
    if (me.status !== 'approved') {
      return res.status(403).json({ ok: false, error: 'Your academy account is not approved yet.' });
    }
    const b = req.body || {};
    const name = String(b.name || '').trim();
    const email = String(b.email || '').trim().toLowerCase();
    const course = String(b.course || '').trim();
    if (!name) return res.status(400).json({ ok: false, error: 'Student name is required.' });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ ok: false, error: 'A valid email is required.' });
    if (!course) return res.status(400).json({ ok: false, error: 'Course is required.' });

    const dupe = (await store.find('registrations', { email })).filter(r => (r.type || 'student') === 'student');
    if (dupe.length) return res.status(409).json({ ok: false, error: 'This student email is already registered.' });

    const row = await store.insert('registrations', {
      name, email, course,
      dob: String(b.dob || '').trim(),
      phone: String(b.phone || '').trim(),
      type: 'student', accountType: 'student',
      academy: academyOfName(me),
      status: 'pending', passwordHash: null,
      createdBy: me.id, createdByEmail: me.email,
      courseGroup: courseCatalog.groupKeyFor(course),
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    });
          mailer.safeSend({ to: mailTo(row), ...mailer.pendingEmail({ name: row.name, course: row.course, email: mailTo(row) }) })
        .then((m) => console.log('[pending-mail]', mailTo(row), m.delivered ? 'sent' : (m.error || 'outbox')))
        .catch(() => {});
      mailer.safeSend({ to: mailTo(row), ...mailer.pendingEmail({ name: row.name, course: row.course, email: mailTo(row) }) })
        .then((m) => console.log('[pending-mail]', mailTo(row), m.delivered ? 'sent' : (m.error || 'outbox')))
        .catch(() => {});
res.json({ ok: true, registration: publicRegistration(row) });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message || 'Could not add the student.' });
  }
});

/* Admin "Add Student / Add Academy": dashboard se seedha record banao.
   status pending (default) ya approved — approve karne par password email hota hai. */
app.post('/api/registrations', adminOnly, async (req, res) => {
  try {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    const email = String(b.email || '').trim().toLowerCase();
    const course = String(b.course || '').trim();
    const type = b.type === 'academy' ? 'academy' : 'student';
    const status = ['pending', 'approved', 'rejected'].includes(b.status) ? b.status : 'pending';
    if (!name) return res.status(400).json({ ok: false, error: 'Name is required.' });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ ok: false, error: 'A valid email is required.' });
    if (!course) return res.status(400).json({ ok: false, error: 'Course is required.' });
    if (store.findOne) {
      const dup = (await store.find('registrations', { email })).filter(r => (r.type || 'student') === type);
      if (dup.length) return res.status(409).json({ ok: false, error: 'This email is already registered as a ' + type + '.' });
    }
    const row = await store.insert('registrations', {
      name, email, course, type, accountType: type, status,
      dob: String(b.dob || '').trim(),
      phone: String(b.phone || '').trim(),
      academy: type === 'academy' ? String(b.academy || name).trim() : String(b.academy || '').trim(),
      passwordHash: null,
      createdBy: 'admin',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    /* Admin ne "Approved now" chuna -> password banao, hash karo, email bhejo.
       Warna login block rehta (passwordHash null). */
    if (status === 'approved') {
      const pw = randomPassword();
      const hash = await bcrypt.hash(pw, 10);
      const upd = await store.update('registrations', { id: row.id }, {
        status: 'approved', passwordHash: hash, mustChangePassword: true,
        approvedAt: new Date().toISOString(),
      });
      const loginUrl = `${siteBase()}/${type === 'academy' ? 'BecomeATP' : 'login'}`;
      const msg = mailer.credentialsEmail({
        name: upd.name, course: upd.course, email: upd.email, password: pw, loginUrl,
        academy: type === 'academy' ? '' : String(upd.academy || ''),
      });
      const mail = await mailer.safeSend({ to: mailTo(upd), ...msg });
      return res.json({
        ok: true, registration: publicRegistration(upd),
        credentials: { email: upd.email, password: pw, loginUrl, sent: !!mail.delivered, mail },
      });
    }
    res.json({ ok: true, registration: row });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message || 'Could not add the record.' });
  }
});

/* ================= academy-wise grouping (admin dashboard) =================
   Har academy ke neeche us ke students + certificate applications. Admin ko
   ek nazar me dikhta hai kis academy ne kitne student bheje, kitne pending /
   approved hain aur kitne certificate apply hue. */
app.get('/api/admin/academy-groups', adminOnly, async (req, res) => {
  try {
    const withStudents = String(req.query.withStudents || '') === '1';
    const [regs, certs, academyAccounts] = await Promise.all([
      store.find('registrations', { type: 'student' }),
      store.find('certificates'),
      store.find('registrations', { type: 'academy' }),
    ]);
    const keyOf = (r) => String(r.academy || '').trim() || '(No academy)';
    const map = new Map();
    const bucket = () => ({ total: 0, pending: 0, approved: 0, rejected: 0 });
    for (const r of regs) {
      const k = keyOf(r);
      if (!map.has(k)) map.set(k, { academy: k, students: [], counts: bucket(), certs: bucket() });
      const g = map.get(k);
      const st = r.status || 'pending';
      g.students.push(r);
      g.counts.total++; if (g.counts[st] !== undefined) g.counts[st]++;
    }
    const perStudent = {};
    for (const c of certs) {
      const k = String(c.academyName || c.academy || '').trim() || '(No academy)';
      const g = map.get(k); if (!g) continue;
      const st = c.status || 'pending';
      g.certs.total++; if (g.certs[st] !== undefined) g.certs[st]++;
      const box = perStudent[c.registrationId] || (perStudent[c.registrationId] = bucket());
      box.total++; if (box[st] !== undefined) box[st]++;
    }
    const groups = [...map.values()].map(g => {
      const acc = academyAccounts.find(a => sameAcademy(academyOfName(a), g.academy) || sameAcademy(a.name, g.academy));
      return {
        academy: g.academy,
        counts: g.counts,
        certs: g.certs,
        account: acc ? { id: acc.id, name: acc.name, email: acc.email, status: acc.status } : null,
        students: withStudents
          ? g.students
              .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
              .map(r => ({ ...publicRegistration(r), certificates: perStudent[r.id] || bucket() }))
          : undefined,
      };
    }).sort((a, b) => b.counts.total - a.counts.total || a.academy.localeCompare(b.academy));
    res.json({ ok: true, total: groups.length, groups });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message || 'Could not group academies.' });
  }
});

app.get('/api/registrations', adminOnly, async (req, res) => {
  try {
    const filter = {};
    if (req.query.status) filter.status = String(req.query.status);
    const wantType = String((req.query && req.query.type) || '').toLowerCase();
    if (wantType) filter.type = wantType;
    const wantAcademy = String((req.query && req.query.academy) || '').trim();
    if (wantAcademy) filter.academy = wantAcademy;

    const [page, counts] = await Promise.all([
      store.findPage('registrations', filter, {
        page: req.query.page,
        limit: req.query.limit,
        search: req.query.q,
        searchFields: REG_SEARCH_FIELDS,
        projection: REG_PROJECTION,
      }),
      store.countsBy('registrations', wantType ? { type: wantType } : {}, 'status'),
    ]);

    res.json({
      ok: true,
      registrations: page.rows.map(publicRegistration),
      total: page.total,
      page: page.page,
      pages: page.pages,
      limit: page.limit,
      counts: {
        pending: counts.pending || 0,
        approved: counts.approved || 0,
        rejected: counts.rejected || 0,
        all: counts.all || 0,
      },
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/api/registrations/:id', adminOnly, async (req, res) => {
  const row = await store.findOne('registrations', { id: req.params.id });
  if (!row) return res.status(404).json({ ok: false, error: 'Student not found.' });
  const certs = await store.find('certificates', { registrationId: row.id });
  res.json({ ok: true, registration: publicRegistration(row), certificates: certs });
});

app.put('/api/registrations/:id', adminOnly, async (req, res) => {
  const patch = {};
  for (const k of ['name', 'course', 'academy', 'phone']) if (req.body[k] !== undefined) patch[k] = clean(req.body[k]);
  if (req.body.email !== undefined) {
    if (!isEmail(req.body.email)) return res.status(400).json({ ok: false, error: 'Email is not valid.' });
    patch.email = lower(req.body.email);
  }
  if (req.body.dob !== undefined) {
    const dob = normaliseDob(req.body.dob);
    if (!dob) return res.status(400).json({ ok: false, error: 'Date of birth is not valid.' });
    patch.dob = dob;
  }
  const row = await store.update('registrations', { id: req.params.id }, patch);
  if (!row) return res.status(404).json({ ok: false, error: 'Student not found.' });
  res.json({ ok: true, registration: publicRegistration(row) });
});

app.delete('/api/registrations/:id', adminOnly, async (req, res) => {
  const n = await store.remove('registrations', { id: req.params.id });
  if (!n) return res.status(404).json({ ok: false, error: 'Student not found.' });
  await store.remove('certificates', { registrationId: req.params.id });
  res.json({ ok: true });
});

/* ------------------------------------------------- block / unblock */
app.post('/api/registrations/:id/block', adminOnly, async (req, res) => {
  try {
    const blocked = !(req.body && req.body.blocked === false);
    const row = await store.update('registrations', { id: req.params.id }, { blocked });
    if (!row) return res.status(404).json({ ok: false, error: 'Account not found.' });
    res.json({ ok: true, registration: publicRegistration(row) });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message || 'Could not update the account.' });
  }
});

/* certificate block / unblock: block par verify aur download band */
app.post('/api/certificates/:id/block', adminOnly, async (req, res) => {
  try {
    const blocked = !(req.body && req.body.blocked === false);
    const row = await store.update('certificates', { id: req.params.id }, { blocked });
    if (!row) return res.status(404).json({ ok: false, error: 'Certificate not found.' });
    if (blocked && row.certNo) await cloud.destroyTestAssets(row.pdfLocalId || row.certNo).catch(() => {});
    res.json({ ok: true, certificate: publicCertificate(row) });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message || 'Could not update the certificate.' });
  }
});

/* certificate delete: record + cloud copy + cached files (QR verify bhi band) */
app.delete('/api/certificates/:id', adminOnly, async (req, res) => {
  try {
    const row = await store.findOne('certificates', { id: req.params.id });
    if (!row) return res.status(404).json({ ok: false, error: 'Certificate not found.' });
    await store.remove('certificates', { id: row.id });
    if (row.certNo) {
      for (const f of [path.join(cert.PDF_DIR, `${row.certNo}.pdf`), path.join(cert.PNG_DIR, `${row.certNo}.png`)]) {
        fs.rmSync(f, { force: true });
      }
      await cloud.destroyTestAssets(row.pdfLocalId || row.certNo).catch(() => {});
    }
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message || 'Could not delete the certificate.' });
  }
});

/* ------------------------------------------------- approve / reject */
app.post('/api/registrations/:id/approve', adminOnly, async (req, res) => {
  try {
    const row = await store.findOne('registrations', { id: req.params.id });
    if (!row) return res.status(404).json({ ok: false, error: 'Registration not found.' });

    const password = clean(req.body && req.body.password) || randomPassword();
    if (password.length < 8) return res.status(400).json({ ok: false, error: 'Password kam az kam 8 characters ka ho.' });
    const passwordHash = await bcrypt.hash(password, 10);

    const updated = await store.update('registrations', { id: row.id }, {
      status: 'approved',
      approvedAt: new Date().toISOString(),
      passwordHash,
      mustChangePassword: true,
      rejectReason: '',
    });

    const loginUrl = `${siteBase()}/login`;
    const msg = mailer.credentialsEmail({
      name: updated.name, course: updated.course, email: updated.email, password, loginUrl,
    });
    const mail = await mailer.safeSend({ to: mailTo(updated), ...msg });

    console.log('[approve]', updated.email, '| mail:', mail.delivered ? 'sent' : 'outbox');
    res.json({
      ok: true,
      registration: publicRegistration(updated),
      credentials: { email: updated.email, password, loginUrl },
      mail,
    });
  } catch (e) {
    console.error('[approve]', e);
    res.status(500).json({ ok: false, error: 'Approve fail hua: ' + e.message });
  }
});

app.post('/api/registrations/:id/reject', adminOnly, async (req, res) => {
  const reason = clean(req.body && req.body.reason);
  const row = await store.update('registrations', { id: req.params.id }, {
    status: 'rejected', rejectedAt: new Date().toISOString(), rejectReason: reason,
  });
  if (!row) return res.status(404).json({ ok: false, error: 'Registration not found.' });

  const mail = await mailer.safeSend({
    to: mailTo(row), ...mailer.rejectedEmail({ name: row.name, email: row.email, reason }),
  });
  res.json({ ok: true, registration: publicRegistration(row), mail });
});

/* =====================================================================
   4. STUDENT AUTH
   ===================================================================== */
app.post('/api/login', async (req, res) => {
  try {
    const email = lower(req.body && req.body.email);
    const password = String((req.body && req.body.password) || '');
    if (!email || !password) return res.status(400).json({ ok: false, error: 'Enter both email and password.' });

    const role = (String((req.body && (req.body.type || req.body.role)) || 'student').toLowerCase()) === 'academy'
      ? 'academy' : 'student';
    const all = await store.find('registrations', { email });
    const row = all.find(r => (r.type || 'student') === role) || all[0];
    if (!row) return res.status(200).json({ ok: false, code: 'NO_ACCOUNT',
      error: 'No account found for this email. Apply for a course, or use "Become an ATP" to create an academy account.' });
    if ((row.type || 'student') !== role) {
      return res.status(200).json({
        ok: false, code: 'WRONG_TYPE', status: 'wrong-type',
        error: role === 'academy'
          ? 'This email belongs to a Student account. Use the student sign-in page.'
          : 'This email belongs to an Academy account. Sign in from the ATP portal.',
      });
    }

    if (row.status === 'pending') {
      return res.status(200).json({
        ok: false, code: 'PENDING', status: 'pending',
        error: 'Your application is still waiting for admin approval. The password is emailed once it is approved.',
      });
    }
    if (row.status === 'rejected') {
      return res.status(200).json({
        ok: false, code: 'REJECTED', status: 'rejected',
        error: 'Your application was rejected by an admin.' + (row.rejectReason ? ` Wajah: ${row.rejectReason}` : ''),
      });
    }
    if (row.status !== 'approved' || !row.passwordHash) {
      return res.status(200).json({ ok: false, code: 'NOT_APPROVED', status: row.status || 'unknown', error: 'This account is not approved yet.' });
    }
    const ok = await bcrypt.compare(password, row.passwordHash);
    if (!ok) return res.status(200).json({ ok: false, code: 'BAD_PASSWORD',
      error: 'Wrong email or password. Use the password from your approval email.' });
    if (row.blocked) return res.status(200).json({ ok: false, code: 'BLOCKED', status: 'blocked',
      error: 'This account has been blocked. Please contact OSHEQ.' });

    const token = sign({
      role: 'student', sub: row.id, email: row.email, name: row.name, course: row.course,
      accountType: row.type || 'student',
      academy: row.type === 'academy' ? academyOfName(row) : String(row.academy || '').trim(),
    });
    res.json({
      ok: true, token, type: row.type || 'student',
      user: { id: row.id, name: row.name, email: row.email, course: row.course, dob: row.dob,
              academy: row.academy, type: row.type || 'student',
              courseGroup: row.courseGroup || courseCatalog.groupKeyFor(row.course) },
    });
  } catch (e) {
    console.error('[login]', e);
    res.status(500).json({ ok: false, error: 'Sign-in failed.' });
  }
});

/** Everything "My Applications" needs. */
app.get('/api/me', studentOnly, async (req, res) => {
  const row = await store.findOne('registrations', { id: req.student.sub });
  if (!row) return res.status(401).json({ ok: false, error: 'This account was deleted.' });
  if (row.status !== 'approved') {
    return res.status(403).json({ ok: false, status: row.status, error: 'This account is not approved.' });
  }
  const certs = await store.find('certificates', { registrationId: row.id });
  /* Academy account: har wo certificate jo is academy ke naam se issue hua. */
  const isAcademy = (row.type || 'student') === 'academy';
  let academyCerts = [];
  if (isAcademy) {
    const all = await store.find('certificates');
    const mine = [row.academy, row.name].filter(Boolean).map(s => String(s).toLowerCase().trim());
    academyCerts = all.filter(c => {
      const nm = String(c.academyName || c.academy || '').toLowerCase().trim();
      return nm && mine.includes(nm);
    });
  }
  res.json({
    ok: true,
    user: { id: row.id, name: row.name, email: row.email, course: row.course, dob: row.dob,
            academy: row.academy, type: row.type || 'student',
            courseGroup: row.courseGroup || courseCatalog.groupKeyFor(row.course),
            courseGroupName: row.courseGroupName || courseCatalog.groupNameFor(row.course) },
    courses: courseCatalog.forGroup(row.courseGroup || courseCatalog.groupKeyFor(row.course)),
    mustChangePassword: Boolean(row.mustChangePassword),
    applications: certs.map(publicCertificate),
    academyCertificates: academyCerts.map(publicCertificate),
  });
});

app.post('/api/me/change-password', studentOnly, async (req, res) => {
  const row = await store.findOne('registrations', { id: req.student.sub });
  if (!row) return res.status(404).json({ ok: false, error: 'Account not found.' });
  const current = String((req.body && req.body.currentPassword) || '');
  const next = String((req.body && req.body.newPassword) || '');
  if (next.length < 8) return res.status(400).json({ ok: false, error: 'New password kam az kam 8 characters.' });
  if (!(await bcrypt.compare(current, row.passwordHash || ''))) {
    return res.status(401).json({ ok: false, error: 'The current password is incorrect.' });
  }
  await store.update('registrations', { id: row.id }, {
    passwordHash: await bcrypt.hash(next, 10), mustChangePassword: false,
  });
  res.json({ ok: true });
});

/* =====================================================================
   5. CERTIFICATES
   ===================================================================== */
function publicCertificate(row) {
  const c = row.blocked ? { ...row, status: 'blocked' } : row;
  return {
    id: c.id,
    certNo: c.certNo || '',
    name: c.name,
    email: c.studentEmail,
    course: c.course,
    template: c.template || courseCatalog.templateFor(c.course),
    dob: c.dob || '',
    /* student | academy — purane records me field na ho to academyName se derive. */
    accountType: c.accountType || (c.academyName || c.academy ? 'academy' : 'student'),
    academyName: c.academyName || c.academy || '',
    status: c.status,                    // pending | issued | rejected
    requestedAt: c.createdAt,
    issuedAt: c.issuedAt || null,
    rejectedAt: c.rejectedAt || null,
    rejectReason: c.rejectReason || '',
    verifyUrl: c.verifyUrl || cert.verifyUrlFor(c.certNo || ''),
    pdfUrl: c.status === 'issued' ? `/api/pdf/${encodeURIComponent(c.certNo || '')}` : '',
    previewPublicUrl: c.status === 'issued' ? `/api/preview/${encodeURIComponent(c.certNo || '')}` : '',
    downloadUrl: c.status === 'issued' ? `/api/certificates/${c.id}/download` : '',
    previewUrl: c.status === 'issued' ? `/api/certificates/${c.id}/preview` : '',
  };
}

/** Student asks for a certificate — prefilled from the registration record. */
/* ------- academy apne students ko ACCEPT / REJECT kare (sirf apne, sirf pending) */
async function academyOwnStudent(req) {
  const me = await accountOf(req);
  if (!me) return { error: { code: 404, msg: 'Account not found.' } };
  if ((me.type || 'student') !== 'academy') return { error: { code: 403, msg: 'Only an academy account can do this.' } };
  if (me.status !== 'approved') return { error: { code: 403, msg: 'Your academy account is not approved yet.' } };
  const row = await store.findOne('registrations', { id: req.params.id });
  if (!row) return { error: { code: 404, msg: 'Student not found.' } };
  if (!sameAcademy(row.academy, academyOfName(me))) {
    return { error: { code: 403, msg: 'This student belongs to another academy.' } };
  }
  return { me, row };
}

app.post('/api/academy/students/:id/approve', studentOnly, async (req, res) => {
  try {
    const got = await academyOwnStudent(req);
    if (got.error) return res.status(got.error.code).json({ ok: false, error: got.error.msg });
    const { me, row } = got;
    if (row.status === 'approved') {
      return res.json({ ok: true, already: true, registration: publicRegistration(row) });
    }
    const pw = randomPassword();
    const hash = await bcrypt.hash(pw, 10);
    const upd = await store.update('registrations', { id: row.id }, {
      status: 'approved', passwordHash: hash, mustChangePassword: true,
      approvedBy: me.email, approvedAt: new Date().toISOString(),
      approvedByAcademy: academyOfName(me), rejectReason: '',
      updatedAt: new Date().toISOString(),
    });
    let mail = { delivered: false };
    try {
      mail = await mailer.credentialsEmail({
        to: row.email, name: row.name, password: pw,
        loginUrl: siteBase() + '/login', course: row.course,
        academy: academyOfName(me),
      });
    } catch (e) { console.error('[academy/approve/mail]', e.message); }
    res.json({
      ok: true, registration: publicRegistration(upd || row),
      credentials: { password: pw, sent: !!(mail && mail.delivered) },
    });
  } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});

app.post('/api/academy/students/:id/reject', studentOnly, async (req, res) => {
  try {
    const got = await academyOwnStudent(req);
    if (got.error) return res.status(got.error.code).json({ ok: false, error: got.error.msg });
    const { me, row } = got;
    const reason = String((req.body && req.body.reason) || '').trim();
    const upd = await store.update('registrations', { id: row.id }, {
      status: 'rejected', rejectReason: reason, passwordHash: null,
      rejectedBy: me.email, rejectedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    res.json({ ok: true, registration: publicRegistration(upd || row) });
  } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});

app.post('/api/certificates/request', studentOnly, async (req, res) => {
  try {
    const row = await store.findOne('registrations', { id: req.student.sub });
    if (!row) return res.status(404).json({ ok: false, error: 'Account not found.' });
    if (row.status !== 'approved') return res.status(403).json({ ok: false, error: 'This account is not approved.' });

    const course = clean(req.body && req.body.course) || row.course;
    const dob = normaliseDob(req.body && req.body.dob) || row.dob;
    const name = clean(req.body && req.body.name) || row.name;

    const open = await store.find('certificates', { registrationId: row.id });
    if (open.some(c => c.status === 'pending')) {
      return res.status(409).json({ ok: false, error: 'You already have a certificate request pending with the admin.' });
    }
    if (open.some(c => c.status === 'issued' && c.course === course)) {
      return res.status(409).json({ ok: false, error: `A certificate for ${course} has already been issued.` });
    }

    const created = await store.insert('certificates', {
      registrationId: row.id,
      accountType: row.type || 'student',
      academyName: row.academy || '',
      studentEmail: row.email,
      name, course, dob,
      template: courseCatalog.templateFor(course),
      status: 'pending',
      provider: provider(),
      dateText: cert.formatDate(new Date().toISOString().slice(0, 10)),
    });
    console.log('[cert] requested', row.email, course);
    res.json({ ok: true, application: publicCertificate(created) });
  } catch (e) {
    console.error('[cert/request]', e);
    res.status(500).json({ ok: false, error: 'Could not save the request.' });
  }
});

app.get('/api/my-certificates', studentOnly, async (req, res) => {
  const rows = await store.find('certificates', { registrationId: req.student.sub });
  res.json({ ok: true, applications: rows.map(publicCertificate) });
});

/** Admin queue. */
/* --------------------------------------------------- app config (provider) */
app.get('/api/config', (_req, res) => res.json({
  ok: true,
  provider: provider(),
  baseDomain: siteBase(),
  apiUrl: envApiUrl || siteBase(),
  verifyBase: verifyBase(),
}));

app.put('/api/admin/config', adminOnly, async (req, res) => {
  const next = clean(req.body && req.body.provider);
  if (!next) return res.status(400).json({ ok: false, error: 'Enter the provider name.' });
  if (next.length > 90) return res.status(400).json({ ok: false, error: 'The provider name is too long (max 90).' });
  try {
    const row = await store.findOne('settings', { id: CONFIG_ID });
    if (row) await store.update('settings', { id: CONFIG_ID }, { provider: next });
    else await store.insert('settings', { id: CONFIG_ID, provider: next });
    CONFIG.provider = next;
    res.json({ ok: true, provider: next });
  } catch (e) {
    res.status(500).json({ ok: false, error: 'Could not save the provider: ' + e.message });
  }
});

app.get('/api/certificates', adminOnly, async (req, res) => {
  try {
    const filter = {};
    if (req.query.status) filter.status = String(req.query.status);
    const type = String(req.query.type || '').toLowerCase();
    const typed = type === 'student' || type === 'academy';
    if (typed) filter.accountType = type;

    const [page, counts] = await Promise.all([
      store.findPage('certificates', filter, {
        page: req.query.page,
        limit: req.query.limit,
        search: req.query.q,
        searchFields: CERT_SEARCH_FIELDS,
        projection: CERT_PROJECTION,
      }),
      store.countsBy('certificates', typed ? { accountType: type } : {}, 'status'),
    ]);

    res.json({
      ok: true,
      certificates: page.rows.map(publicCertificate),
      total: page.total,
      page: page.page,
      pages: page.pages,
      limit: page.limit,
      counts: {
        pending: counts.pending || 0,
        issued: counts.issued || 0,
        rejected: counts.rejected || 0,
        all: counts.all || 0,
      },
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

/* ------------------------------------------------ PDF on demand
 * Vercel keeps only /tmp, so a PDF built during one invocation can be gone on
 * the next one. Instead of answering 404 ("PDF file not found") we rebuild the
 * file from the certificate record the first time somebody downloads it.
 */
async function ensureCertFiles(row) {
  const certNo = String(row.certNo || '').trim();
  if (!certNo) throw new Error('Certificate number is missing.');
  const pdfFile = path.join(cert.PDF_DIR, `${certNo}.pdf`);
  const pngFile = path.join(cert.PNG_DIR, `${certNo}.png`);
  if (fs.existsSync(pdfFile) && fs.existsSync(pngFile)) return { pdfFile, pngFile };

  const built = await cert.build({
    certNo,
    name: row.name,
    course: row.course,
    provider: row.provider || row.academyName || row.academy || CONFIG.provider,
    dateText: row.dateText || cert.formatDate(row.issuedAt || row.createdAt),
    template: row.template || courseCatalog.templateFor(row.course || ''),
    verifyUrl: row.verifyUrl || cert.verifyUrlFor(certNo),
  });
  return { pdfFile: built.pdfPath, pngFile: built.pngPath };
}

/* ---------------------------------------- Cloudinary is NOT a public host
 * Cloudinary refuses public delivery of raw PDF/ZIP files (untrusted or free
 * account): a res.cloudinary.com/... .pdf link answers
 *   401 {"error":{"message":"Customer is marked as untrusted"}}
 * so redirecting the browser there can never work. Every PDF therefore leaves
 * this API as bytes:
 *   1. the local file, if this instance still has it
 *   2. otherwise fetch the bytes server-side from Cloudinary (signed URL)
 *   3. otherwise rebuild the PDF from the certificate record
 * Step 3 always works, so a download never depends on Cloudinary's policy.
 */
async function cloudinaryPdfBuffer(row) {
  if (!cloud.isConfigured()) return null;
  const localId = row.pdfLocalId || row.certNo;
  const url = cloud.signedPdfUrl(localId) || row.pdfUrl;
  if (!url) return null;
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.subarray(0, 4).toString() !== '%PDF') return null;
    return buf;
  } catch (e) {
    console.warn('[pdf] cloudinary fetch failed:', e.message);
    return null;
  }
}

/** Send a certificate PDF whatever the storage is. Always application/pdf. */
async function serveCertificatePdf(res, row) {
  const certNo = String(row.certNo || '').trim();
  const { pdfFile } = await ensureCertFiles(row);
  return sendPdfFile(res, pdfFile, certNo);
}

/** Shared sender so every download answers the same headers. */
function sendPdfFile(res, file, certNo) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="OSHEQ-${certNo}.pdf"`);
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
  res.setHeader('Cache-Control', 'private, max-age=60');
  res.sendFile(file);
}

/** Admin approves -> PDF + QR + email. */

/* ------------------------------------------------- admin direct certificate */
/* Admin panel se seedha certificate: student ko request karna zaroori nahi.
   Wahi pipeline (PDF + PNG + QR verify link + email) jo approval par chalti hai. */
async function issueCertificateFor(req, row, body) {
  const b = body || {};
  let certNo = clean(b.certNo);
  if (!certNo) {
    do { certNo = String(Math.floor(10000000 + Math.random() * 89999999)); }
    while (await store.findOne('certificates', { certNo }));
  } else if (await store.findOne('certificates', { certNo })) {
    const err = new Error(`Certificate number "${certNo}" already exists.`);
    err.status = 409;
    throw err;
  }

  const name = clean(b.name) || row.name;
  const course = clean(b.course) || row.course;
  const dateText = cert.formatDate(b.issueDate || new Date().toISOString().slice(0, 10));
  const verifyUrl = verifyLink(certNo);
  const qrDataUrl = await cert.qrFor(verifyUrl);

  /* Design: admin ka chunao, warna course se (First Aid = OSHEQ, baqi = OSHAS). */
  const template = clean(b.template) || courseCatalog.templateFor(course) || 'oshas';

  const isAcademy = (row.accountType || row.type || 'student') === 'academy';
  const providerLine = isAcademy
    ? (row.academyName || row.academy || row.name)
    : (clean(b.provider) || row.provider || provider());

  const made = await cert.build({
    name, course, template, provider: providerLine,
    providerSerif: isAcademy, dateText, certNo, qrDataUrl, verifyUrl,
  });

  let storage = 'local', pdfUrl = null, previewImageUrl = null, uploadError = null;
  if (cloud.isConfigured()) {
    try {
      const p = await cloud.uploadPdf(made.pdfPath, certNo, { certNo, name, course, dateText, verifyUrl });
      pdfUrl = p.secure_url; storage = 'cloudinary';
      try {
        const pv = await cloud.uploadPreview(made.pngPath, certNo, { certNo });
        previewImageUrl = pv.secure_url || cloud.previewDisplayUrl(cloud.imgPublicId(certNo));
      } catch (_) {}
    } catch (e) { uploadError = e.message; }
  }

  const updated = await store.update('certificates', { id: row.id }, {
    status: 'issued', certNo, name, course, dateText, verifyUrl, template,
    provider: providerLine, storage, pdfUrl, previewImageUrl, uploadError,
    issuedAt: new Date().toISOString(),
    pdfBytes: made.pdfBytes,
    issuedBy: (req.admin && req.admin.email) || 'admin',
  });

  const downloadUrl = `${backendBase(req)}/api/certificates/${row.id}/download`;
  const loginUrl = `${siteBase()}/portal`;
  const mail = await mailer.safeSend({
    to: row.studentEmail || row.email,
    ...mailer.certificateReadyEmail({ name, course, certNo, downloadUrl, verifyUrl, loginUrl }),
  });

  console.log('[cert] issued-direct', certNo, row.studentEmail || row.email);
  return { updated, made, mail };
}

/* Admin: certificate banao — chahe student ka record pehle se ho ya na ho.
   Naya student ho to record khud ban jata hai (naam, father name, CNIC, DOB,
   email, course) aur usi record par certificate + QR verify link issue hota hai. */
app.post('/api/admin/certificates', adminOnly, async (req, res) => {
  try {
    const b = req.body || {};
    const s = b.student || {};
    const pick = (k) => clean(b[k]) || clean(s[k]);

    const course = pick('course');
    if (!course) return res.status(400).json({ ok: false, error: 'Course select karo.' });

    let reg = null;
    if (clean(b.registrationId)) reg = await store.findOne('registrations', { id: clean(b.registrationId) });

    const email = (pick('email') || '').toLowerCase();
    if (!reg && email) {
      reg = await store.findOne('registrations', { email });
      if (reg && (reg.type || 'student') !== 'student') reg = null;
    }

    const name = pick('name') || (reg && reg.name);
    if (!name) return res.status(400).json({ ok: false, error: 'Student ka naam likho.' });

    let studentCreated = false;
    if (!reg) {
      reg = await store.insert('registrations', {
        name,
        email: email || `no-email-${Date.now()}@osheq.local`,
        dob: normaliseDob(pick('dob')) || '',
        course,
        type: 'student',
        accountType: 'student',
        academy: '',
        status: 'approved',
        passwordHash: null,
        createdBy: 'admin',
        source: 'admin-certificate',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      studentCreated = true;
      console.log('[cert] new student record', reg.id, reg.email);
    }

    const already = await store.findOne('certificates', { registrationId: reg.id, course, status: 'issued' });
    if (already && !b.allowDuplicate) {
      return res.status(409).json({
        ok: false,
        error: `Is student ko "${course}" ka certificate pehle diya ja chuka hai (${already.certNo}).`,
      });
    }

    const row = await store.insert('certificates', {
      registrationId: reg.id,
      accountType: reg.type || 'student',
      academyName: reg.academy || '',
      studentEmail: reg.email,
      name,
      course,
      dob: reg.dob || '',
      template: clean(b.template) || courseCatalog.templateFor(course),
      status: 'pending',
      provider: provider(),
      dateText: cert.formatDate(new Date().toISOString().slice(0, 10)),
    });

    const out = await issueCertificateFor(req, row, { ...b, course, name });
    res.json({
      ok: true,
      certificate: publicCertificate(out.updated),
      student: publicRegistration(reg),
      studentCreated,
      mail: out.mail,
    });
  } catch (e) {
    console.error('[admin/cert-create]', e);
    res.status(e.status || 500).json({ ok: false, error: e.message || 'Could not create the certificate.' });
  }
});

/* QR image (public) — admin preview aur verification page dono ke liye. */
app.get('/api/qr/:certNo', async (req, res) => {
  try {
    const no = clean(req.params.certNo);
    const c = no ? await store.findOne('certificates', { certNo: no }) : null;
    const url = (c && (c.verifyUrl || cert.verifyUrlFor(c.certNo))) || cert.verifyUrlFor(no);
    const buf = await cert.qrBuffer(url, 460);
    res.set('Cache-Control', 'public, max-age=86400');
    res.type('png').send(buf);
  } catch (e) {
    res.status(500).json({ ok: false, error: 'QR could not be made.' });
  }
});

app.post('/api/certificates/:id/approve', adminOnly, async (req, res) => {
  try {
    const row = await store.findOne('certificates', { id: req.params.id });
    if (!row) return res.status(404).json({ ok: false, error: 'Certificate request not found.' });
    if (row.status === 'issued') return res.status(409).json({ ok: false, error: 'This certificate has already been issued.' });

    let certNo = clean(req.body && req.body.certNo);
    if (!certNo) {
      do { certNo = String(Math.floor(10000000 + Math.random() * 89999999)); }
      while (await store.findOne('certificates', { certNo }));
    } else if (await store.findOne('certificates', { certNo })) {
      return res.status(409).json({ ok: false, error: `Certificate number "${certNo}" already exists.` });
    }

    const name = clean(req.body && req.body.name) || row.name;
    const course = clean(req.body && req.body.course) || row.course;
    const dateText = cert.formatDate((req.body && req.body.issueDate) || new Date().toISOString().slice(0, 10));
    const verifyUrl = verifyLink(certNo);
    const qrDataUrl = await cert.qrFor(verifyUrl);

    /* Template course se tay hota hai: First Aid = OSHEQ design, baqi = OSHAS.
       Admin chahe to request body se override kar sakta hai. */
    const template = clean(req.body && req.body.template)
      || courseCatalog.templateFor(course) || row.template || 'oshas';

    /* Academy certificate: "Safety Solution Pvt Ltd." ki jagah academy ka apna
       naam chhapta hai (serif face). Student certificate par provider hi rehta hai. */
    const isAcademy = (row.accountType || 'student') === 'academy';
    const providerLine = isAcademy
      ? (row.academyName || row.academy || row.name)
      : (clean(req.body && req.body.provider) || row.provider || provider());

    const made = await cert.build({
      name, course, template,
      provider: providerLine,
      providerSerif: isAcademy,
      dateText, certNo, qrDataUrl, verifyUrl,
    });

    let storage = 'local', pdfUrl = null, previewImageUrl = null, uploadError = null;
    if (cloud.isConfigured()) {
      try {
        const p = await cloud.uploadPdf(made.pdfPath, certNo, { certNo, name, course, dateText, verifyUrl });
        /* Stored for reference only — never linked directly (Cloudinary 401s
           raw PDFs for untrusted accounts). Downloads always go through /api. */
        pdfUrl = p.secure_url; storage = 'cloudinary';
        try {
          const pv = await cloud.uploadPreview(made.pngPath, certNo, { certNo });
          previewImageUrl = pv.secure_url || cloud.previewDisplayUrl(cloud.imgPublicId(certNo));
        } catch (_) {}
      } catch (e) { uploadError = e.message; }
    }

    const updated = await store.update('certificates', { id: row.id }, {
      status: 'issued',
      certNo, name, course, dateText, verifyUrl, template, provider: providerLine,
      storage, pdfUrl, previewImageUrl, uploadError, issuedAt: new Date().toISOString(),
      pdfBytes: made.pdfBytes,
      issuedBy: (req.admin && req.admin.email) || 'admin',
    });

    const downloadUrl = `${backendBase(req)}/api/certificates/${row.id}/download`;
    const loginUrl = `${siteBase()}/portal`;
    const mail = await mailer.safeSend({
      to: row.studentEmail,
      ...mailer.certificateReadyEmail({ name, course, certNo, downloadUrl, verifyUrl, loginUrl }),
    });

    console.log('[cert] issued', certNo, row.studentEmail);
    res.json({
      ok: true,
      certificate: publicCertificate(updated),
      files: { pdf: made.pdfPath, png: made.pngPath },
      mail,
    });
  } catch (e) {
    console.error('[cert/approve]', e);
    res.status(500).json({ ok: false, error: 'Certificate banane me masla hua: ' + e.message });
  }
});

app.post('/api/certificates/:id/reject', adminOnly, async (req, res) => {
  const row = await store.update('certificates', { id: req.params.id }, {
    status: 'rejected', rejectedAt: new Date().toISOString(),
    rejectReason: clean(req.body && req.body.reason),
  });
  if (!row) return res.status(404).json({ ok: false, error: 'Request not found.' });
  res.json({ ok: true, certificate: publicCertificate(row) });
});

/** Download — the owning student or an admin. */
app.get('/api/certificates/:id/download', selfOrAdmin, async (req, res) => {
  const row = await store.findOne('certificates', { id: req.params.id });
  if (!row) return res.status(404).json({ ok: false, error: 'Certificate not found.' });
  if (row.status !== 'issued') return res.status(403).json({ ok: false, error: 'This certificate is not approved yet.' });

  if (req.student && req.student.role === 'student' && row.registrationId !== req.student.sub) {
    return res.status(403).json({ ok: false, error: 'This certificate does not belong to you.' });
  }
  if (row.blocked && req.student) return res.status(403).json({ ok: false, error: 'This certificate has been blocked.' });
  try {
    return await serveCertificatePdf(res, row);
  } catch (e) {
    console.error('[download] could not build the PDF:', e && e.stack ? e.stack : e);
    return res.status(500).json({ ok: false, error: 'Could not build the certificate PDF. Please try again.' });
  }
});

app.get('/api/certificates/:id/preview', selfOrAdmin, async (req, res) => {
  const row = await store.findOne('certificates', { id: req.params.id });
  if (!row) return res.status(404).json({ ok: false, error: 'Certificate not found.' });
  if (req.student && row.registrationId !== req.student.sub) return res.status(403).json({ ok: false, error: 'This certificate does not belong to you.' });
  if (req.student && row.blocked) return res.status(403).json({ ok: false, error: 'This certificate has been blocked.' });
  try {
    const { pngFile } = await ensureCertFiles(row);
    return res.type('image/png').sendFile(pngFile);
  } catch (e) {
    console.error('[preview] could not build the PNG:', e && e.stack ? e.stack : e);
    return res.status(500).json({ ok: false, error: 'Preview is not available right now.' });
  }
});

/** Public verification by certificate number. */
/* ------------------------------------------- public PDF / preview by number
 * The verify page (what the QR opens) links here, so a scanned certificate can
 * be downloaded without a login. Only issued certificates are served.
 */
app.get('/api/pdf/:certNo', async (req, res) => {
  try {
    const certNo = String(req.params.certNo || '').replace(/\.pdf$/i, '').trim();
    const row = await store.findOne('certificates', { certNo });
    if (!row || row.status !== 'issued' || row.blocked) {
      return res.status(404).json({ ok: false, error: 'This certificate is not available.' });
    }
    return await serveCertificatePdf(res, row);
  } catch (e) {
    console.error('[pdf]', e && e.stack ? e.stack : e);
    res.status(500).json({ ok: false, error: 'Could not build the certificate PDF.' });
  }
});

app.get('/api/preview/:certNo', async (req, res) => {
  try {
    const certNo = String(req.params.certNo || '').replace(/\.png$/i, '').trim();
    const row = await store.findOne('certificates', { certNo });
    if (!row || row.status !== 'issued' || row.blocked) {
      return res.status(404).json({ ok: false, error: 'This certificate is not available.' });
    }
    const { pngFile } = await ensureCertFiles(row);
    return res.type('image/png').sendFile(pngFile);
  } catch (e) {
    console.error('[preview-public]', e && e.stack ? e.stack : e);
    res.status(500).json({ ok: false, error: 'Preview is not available.' });
  }
});

/* Alias used by the Vercel verify function and by QR deep links:
   GET /api/verify/<certNo> -> same JSON as /api/verify?certNo=<certNo> */
app.get('/api/verify/:certNo', async (req, res, next) => {
  req.query.certNo = String(req.params.certNo || '').replace(/\.pdf$/i, '');
  return app._router.handle(Object.assign(req, { url: '/api/verify' }), res, next);
});

app.get('/api/verify', async (req, res) => {
  const certNo = clean(req.query.certNo || req.query.number || req.query.certificateNumber);
  const asked = clean(req.query.name || req.query.username || req.query.fullName);
  if (!certNo) return res.status(400).json({ ok: false, valid: false, error: 'Certificate number is required.' });

  const row = await store.findOne('certificates', { certNo });
  if (!row || row.status !== 'issued' || row.blocked) {
    return res.status(404).json({ ok: false, valid: false, error: 'Is number ka koi certificate not found.' });
  }

  const squash = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ').trim();
  if (asked && squash(asked) && squash(row.name) !== squash(asked)) {
    return res.status(404).json({
      ok: false, valid: false,
      error: 'Certificate number found, but the name does not match. Enter the name as printed on the certificate.',
    });
  }

  res.json({
    ok: true, valid: true,
    certificate: {
      certNo: row.certNo,
      name: row.name,
      course: row.course,
      dateText: row.dateText,
      provider: row.provider || provider(),
      academy: row.academy || '',
      issuedAt: row.issuedAt || null,
      verifyUrl: row.verifyUrl || verifyLink(row.certNo),
    },
  });
});

/* QR landing page */
/* QR link: https://<BASE_DOMAIN>/verify/<certNo> — same page as /v/:certNo. */
app.get('/verify/:certNo', async (req, res) => {
  const row = await store.findOne('certificates', { certNo: req.params.certNo });
  if (!row || row.status !== 'issued' || row.blocked) return res.status(404).send(cert.notFoundHtml(req.params.certNo));
  res.send(cert.verifyHtml(row, { backendBase: backendBase(req) }));
});

app.get('/v/:certNo', async (req, res) => {
  const row = await store.findOne('certificates', { certNo: req.params.certNo });
  if (!row || row.status !== 'issued' || row.blocked) return res.status(404).send(cert.notFoundHtml(req.params.certNo));
  res.send(cert.verifyHtml(row, { backendBase: backendBase(req) }));
});

/* =====================================================================
   6. ADMIN — academies CRUD
   ===================================================================== */
/* Directory list: search + city + status filters, pagination, live counts.
   Academies table + academy-type accounts (auto-listed) dono isi list me aate hain. */
app.get('/api/academies', async (req, res) => {
  const q = clean(req.query.q).toLowerCase();
  const city = clean(req.query.city);
  const status = clean(req.query.status);
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(5, parseInt(req.query.limit, 10) || 10));

  const [rows, regs, certs] = await Promise.all([
    store.find('academies'),
    store.find('registrations'),
    store.find('certificates'),
  ]);

  const norm = (v) => String(v || '').trim().toLowerCase();

  /* Har academy ke live numbers. */
  const statsFor = (name) => {
    const key = norm(name);
    if (!key) return { students: 0, approved: 0, pending: 0, certificates: 0, courses: [] };
    const mine = regs.filter((r) => norm(r.academy) === key && (r.type || 'student') === 'student');
    const certCount = certs.filter((c) => norm(c.academyName || c.academy) === key).length;
    const courses = [...new Set(mine.map((r) => r.course).filter(Boolean))];
    return {
      students: mine.length,
      approved: mine.filter((r) => r.status === 'approved').length,
      pending: mine.filter((r) => r.status === 'pending').length,
      certificates: certCount,
      courses,
    };
  };

  const list = rows.map((a) => ({ ...a, source: 'directory', ...statsFor(a.name) }));

  /* Academy account jis ka directory entry nahi bana, wo bhi dikhe (read-only). */
  const seen = new Set(rows.map((a) => norm(a.name)));
  for (const r of regs) {
    if ((r.type || 'student') !== 'academy') continue;
    const nm = r.name || '';
    if (!nm || seen.has(norm(nm))) continue;
    seen.add(norm(nm));
    list.push({
      id: `acct-${r.id}`,
      name: nm,
      location: r.academy || '',
      phone: r.phone || '',
      email: r.email || '',
      status: r.status === 'approved' ? 'Active' : 'Pending',
      createdAt: r.createdAt,
      source: 'account',
      ...statsFor(nm),
    });
  }

  let filtered = list;
  if (q) {
    filtered = filtered.filter((a) =>
      `${a.name} ${a.location} ${a.phone} ${a.email}`.toLowerCase().includes(q));
  }
  if (city) filtered = filtered.filter((a) => norm(a.location) === norm(city));
  if (status) filtered = filtered.filter((a) => norm(a.status) === norm(status));

  filtered.sort((a, b) => String(a.name).localeCompare(String(b.name)));

  const total = filtered.length;
  const pages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, pages);
  const items = filtered.slice((safePage - 1) * limit, safePage * limit);

  const cities = [...new Set(list.map((a) => a.location).filter(Boolean))].sort();
  const statuses = [...new Set(list.map((a) => a.status).filter(Boolean))].sort();

  res.json({
    ok: true,
    academies: items,
    meta: {
      total, page: safePage, pages, limit,
      cities, statuses,
      totals: {
        academies: list.length,
        active: list.filter((a) => norm(a.status) === 'active').length,
        students: list.reduce((n, a) => n + (a.students || 0), 0),
        certificates: list.reduce((n, a) => n + (a.certificates || 0), 0),
      },
    },
  });
});

/* Academy detail: profile + uske students + uske certificates. */
app.get('/api/academies/:id', adminOnly, async (req, res) => {
  const norm = (v) => String(v || '').trim().toLowerCase();
  const id = req.params.id;
  let academy = null;
  let account = null;

  if (id.startsWith('acct-')) {
    account = await store.findOne('registrations', { id: id.slice(5) });
    if (!account) return res.status(404).json({ ok: false, error: 'Academy not found.' });
    academy = { id, name: account.name, location: account.academy, phone: account.phone, email: account.email, status: account.status === 'approved' ? 'Active' : 'Pending', createdAt: account.createdAt, source: 'account' };
  } else {
    academy = await store.findOne('academies', { id });
    if (!academy) return res.status(404).json({ ok: false, error: 'Academy not found.' });
    academy = { ...academy, source: 'directory' };
  }

  const key = norm(academy.name);
  const regs = await store.find('registrations');
  const students = regs.filter((r) => norm(r.academy) === key && (r.type || 'student') === 'student');
  const certs = (await store.find('certificates')).filter((c) =>
    norm(c.academyName || c.academy) === key || (account && norm(c.studentEmail) === norm(account.email)));

  res.json({
    ok: true,
    academy,
    students: students.map(publicRegistration),
    certificates: certs.map(publicCertificate),
  });
});

app.post('/api/academies', adminOnly, async (req, res) => {
  const name = clean(req.body && req.body.name);
  if (!name) return res.status(400).json({ ok: false, error: 'Academy name is required.' });
  const row = await store.insert('academies', {
    name,
    location: clean(req.body.location),
    phone: clean(req.body.phone),
    email: lower(req.body.email),
    status: clean(req.body.status) || 'Active',
  });
  res.json({ ok: true, academy: row });
});

app.put('/api/academies/:id', adminOnly, async (req, res) => {
  const patch = {};
  for (const k of ['name', 'location', 'phone', 'status']) if (req.body[k] !== undefined) patch[k] = clean(req.body[k]);
  if (req.body.email !== undefined) patch.email = lower(req.body.email);
  const row = await store.update('academies', { id: req.params.id }, patch);
  if (!row) return res.status(404).json({ ok: false, error: 'Academy not found.' });
  res.json({ ok: true, academy: row });
});

app.delete('/api/academies/:id', adminOnly, async (req, res) => {
  const n = await store.remove('academies', { id: req.params.id });
  if (!n) return res.status(404).json({ ok: false, error: 'Academy not found.' });
  res.json({ ok: true });
});

/* =====================================================================
   7. ADMIN — dashboard stats
   ===================================================================== */
app.get('/api/admin/stats', adminOnly, async (_req, res) => {
  const t0 = Date.now();
  try {
    const [regStatus, regTypes, certStatus, academies, monthly, recentRegs, recentCerts] = await Promise.all([
      store.countsBy('registrations', {}, 'status'),
      store.countsBy('registrations', {}, 'type'),
      store.countsBy('certificates', {}, 'status'),
      store.count('academies', {}),
      store.monthly(),
      store.find('registrations', {}, { limit: 6, projection: REG_PROJECTION }),
      store.find('certificates', {}, { limit: 6, projection: CERT_PROJECTION }),
    ]);

    res.json({
      ok: true,
      stats: {
        registrations: regStatus.all || 0,
        pendingRegistrations: regStatus.pending || 0,
        approvedRegistrations: regStatus.approved || 0,
        rejectedRegistrations: regStatus.rejected || 0,
        students: regTypes.student || 0,
        academiesCount: regTypes.academy || 0,
        certificates: certStatus.all || 0,
        pendingCertificates: certStatus.pending || 0,
        issuedCertificates: certStatus.issued || 0,
        rejectedCertificates: certStatus.rejected || 0,
        academies,
      },
      monthly,
      recentRegistrations: recentRegs.map(publicRegistration),
      recentCertificates: recentCerts.map(publicCertificate),
      store: { mode: store.mode, ms: Date.now() - t0 },
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

/* ------------------------------------------------------------- 404 */
/* QR image for the certificate (PNG) — verify page + PDF dono isi. */
app.get('/api/qr/:certNo', async (req, res) => {
  try {
    const certNo = String(req.params.certNo || '').replace(/\.png$/i, '');
    if (!certNo) return res.status(400).json({ ok: false, error: 'Certificate number required.' });
    const dataUrl = await cert.qrFor(certNo);          /* qrFor data URL deta hai */
    const b64 = String(dataUrl).split(',')[1] || '';
    const buf = Buffer.from(b64, 'base64');
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(buf);
  } catch (e) {
    res.status(500).json({ ok: false, error: 'Could not generate the QR code.' });
  }
});

/* ------------------------------------------------------------ root page
 * Everything below lives under /api/... or /verify/... — opening the bare
 * API host used to answer {"ok":false,"error":"Not found","path":"/"}.
 * This small card tells you at a glance that the deployment is alive and
 * where the real endpoints are.
 */
app.get('/', (req, res) => {
  res.json({
    ok: true,
    service: 'OSHEQ API',
    status: 'running',
    message: 'This is an API host, not a website. Open the website for the UI.',
    website: siteBase(),
    store: store.mode,
    endpoints: {
      health: '/api/health',
      courses: '/api/courses',
      config: '/api/config',
      register: 'POST /api/register',
      login: 'POST /api/login',
      adminLogin: 'POST /api/admin/login',
      verifyByNumber: '/api/verify/<certNo>',
      verifyPage: '/verify/<certNo>',
      qrImage: '/api/qr/<certNo>',
    },
  });
});

/* Some hosts probe /health instead of /api/health. */
app.get('/health', (req, res) => res.redirect(302, '/api/health'));
app.get('/favicon.ico', (req, res) => res.status(204).end());

/* The register / login endpoints only accept POST. Opening them in a browser
 * (a GET) used to answer {"error":"Not found"} and looked like a broken route.
 */
[['/api/register', 'POST /api/register'], ['/api/login', 'POST /api/login'],
 ['/api/admin/login', 'POST /api/admin/login'], ['/api/atp/apply', 'POST /api/atp/apply'],
 ['/api/registration-status', 'POST /api/registration-status']]
  .forEach(([p, use]) => {
    app.get(p, (req, res) => res.status(405).json({
      ok: false,
      error: 'This endpoint accepts POST only. Open the website to use the form.',
      use,
      website: siteBase(),
    }));
  });

/* Any thrown error becomes readable JSON (and a logged stack) instead of a
 * bare 500 with no message.
 */
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  console.error('[error]', req.method, req.originalUrl, err && err.stack ? err.stack : err);
  if (res.headersSent) return;
  res.status(err && err.status ? err.status : 500).json({
    ok: false,
    error: (err && err.message) || 'Unexpected server error.',
    path: req.originalUrl,
  });
});

app.use((req, res) => res.status(404).json({ ok: false, error: 'Not found', path: req.originalUrl }));

/* ------------------------------------------------------------- boot */
const PORT = process.env.PORT || 5000;

/* One init per process (serverless reuses the lambda, so the Mongo
   connection and the settings row are cached across invocations). */
let BOOT = null;
function boot() {
  if (!BOOT) BOOT = store.init().catch(() => {}).then(() => loadConfig());
  return BOOT;
}

if (process.env.VERCEL) {
  /* nothing to listen to — Vercel calls module.exports(app) */
  console.log('[boot] serverless mode');
} else boot().finally(() => {
  app.listen(PORT, () => {
    console.log(`\nOSHEQ API  ->  http://localhost:${PORT}`);
    console.log(`store=${store.mode}  mailer=${mailer.configured() ? 'smtp' : 'outbox'}  renderer=pure-js`);
    console.log(`admin login: ${process.env.ADMIN_EMAIL || 'admin@osheq.us'}`);
  });
});

module.exports = app;
module.exports.boot = boot;
