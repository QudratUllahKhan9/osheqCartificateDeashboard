/**
 * store.js — data layer for the OSHEQ API.
 * ---------------------------------------------------------------------------
 * MongoDB (MONGO_URI) is the real store. A JSON file (DATA_DIR/db.json) is kept
 * only as a zero-config fallback so the API always boots, and every function
 * below keeps working in both modes with the same signature.
 *
 * Speed (why the admin panel was slow before):
 *   1. find() used to return whole collections -> every list request shipped
 *      every row plus every heavy field.
 *   2. /api/admin/stats loaded registrations three extra times.
 * Both are gone: findPage() pushes search + sort + skip/limit + projection to
 * the database, countsBy() uses $group, and indexes are built once on boot.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'db.json');

const COLLECTIONS = ['registrations', 'certificates', 'academies', 'settings', 'audit'];

let mongoose = null;
let driver = null;
let mode = 'json';
let lastError = '';

/* ------------------------------------------------------------------- JSON */
function ensureFile() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(FILE)) fs.writeFileSync(FILE, JSON.stringify({}, null, 2));
}
function readAll() { ensureFile(); try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return {}; } }
function writeAll(db) { ensureFile(); fs.writeFileSync(FILE, JSON.stringify(db, null, 2)); }

const matches = (doc, q = {}) => Object.entries(q).every(([k, v]) => doc[k] === v);
const tsOf = (d) => String((d && d.createdAt) || '');
const newestFirst = (a, b) => tsOf(b).localeCompare(tsOf(a));

function pick(row, projection) {
  const include = Object.entries(projection).filter(([, v]) => Number(v) === 1).map(([k]) => k);
  if (!include.length) return row;
  const out = {};
  for (const k of include) out[k] = row[k];
  return out;
}

/* ---------------------------------------------------------------- indexes */
const INDEXES = {
  registrations: [
    { createdAt: -1 },
    { status: 1, type: 1, createdAt: -1 },
    { type: 1, createdAt: -1 },
    { email: 1 },
    { certificateGroup: 1 },
  ],
  certificates: [
    { certNo: 1 },
    { status: 1, accountType: 1, createdAt: -1 },
    { registrationId: 1 },
    { studentEmail: 1 },
  ],
  academies: [
    { createdAt: -1 },
    { status: 1, city: 1 },
    { name: 1 },
  ],
  settings: [{ key: 1 }],
};

async function ensureIndexes() {
  if (mode !== 'mongodb') return [];
  const done = [];
  for (const [name, list] of Object.entries(INDEXES)) {
    for (const keys of list) {
      try {
        const ixName = 'ix_' + name + '_' + Object.entries(keys).map(([k, v]) => k + '_' + v).join('__');
        await driver.collection(name).createIndex(keys, { name: ixName });
        done.push(name + ':' + Object.keys(keys).join('+'));
      } catch (_) { /* already exists / conflicting build */ }
    }
  }
  return done;
}

/* ------------------------------------------------------------------- init */
async function init() {
  const uri = (process.env.MONGO_URI || '').trim();
  if (!uri) { mode = 'json'; console.log('[store] mode=json (MONGO_URI not set)'); return mode; }
  const t0 = Date.now();
  try {
    mongoose = require('mongoose');
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: Number(process.env.MONGO_TIMEOUT_MS || 5000),
      maxPoolSize: Number(process.env.MONGO_POOL || 10),
      minPoolSize: 1,
    });
    driver = mongoose.connection.db;
    mode = 'mongodb';
    const idx = await ensureIndexes();
    console.log('[store] mode=mongodb (' + (Date.now() - t0) + 'ms, ' + idx.length + ' indexes ready)');
  } catch (e) {
    lastError = String(e.message || e).split('\n')[0];
    mode = 'json';
    console.warn('[store] mongodb unavailable (' + lastError + ') -> json fallback');
  }
  return mode;
}

const newId = () => crypto.randomUUID();

/* ------------------------------------------------------------------- CRUD */
async function insert(collection, doc) {
  const row = { id: doc.id || newId(), createdAt: doc.createdAt || new Date().toISOString(), ...doc };
  if (mode === 'mongodb') { await driver.collection(collection).insertOne({ ...row }); return row; }
  const db = readAll(); (db[collection] = db[collection] || []).push(row); writeAll(db); return row;
}

async function insertMany(collection, docs = []) {
  const rows = docs.map((d) => ({ id: d.id || newId(), createdAt: d.createdAt || new Date().toISOString(), ...d }));
  if (!rows.length) return 0;
  if (mode === 'mongodb') {
    const col = driver.collection(collection);
    await col.bulkWrite(rows.map((r) => ({ updateOne: { filter: { id: r.id }, update: { $set: r }, upsert: true } })), { ordered: false });
    return rows.length;
  }
  const db = readAll(); const cur = db[collection] = db[collection] || [];
  for (const r of rows) { const i = cur.findIndex((d) => d.id === r.id); if (i === -1) cur.push(r); else cur[i] = { ...cur[i], ...r }; }
  writeAll(db); return rows.length;
}

async function find(collection, query = {}, opts = {}) {
  if (mode === 'mongodb') {
    /* Certificates ke documents me PDF bytes hote hain (multi-MB), is liye
       Mongo ka in-memory sort 32MB limit tor deta tha. Projection ho to pehle
       sirf list fields project karo, PHIR sort — bhaari documents kabhi load
       nahi hote aur sort memory me aaram se chala jata hai. */
    const sortSpec = opts.sort || { createdAt: -1 };
    if (opts.projection) {
      const pipe = [{ $match: query }, { $project: opts.projection }, { $sort: sortSpec }];
      if (Number(opts.skip)) pipe.push({ $skip: Number(opts.skip) });
      if (Number(opts.limit)) pipe.push({ $limit: Number(opts.limit) });
      return driver.collection(collection).aggregate(pipe, { allowDiskUse: true }).toArray();
    }
    let cur = driver.collection(collection).find(query, { projection: { _id: 0 } });
    cur = cur.sort(sortSpec).allowDiskUse(true);
    if (Number(opts.skip)) cur = cur.skip(Number(opts.skip));
    if (Number(opts.limit)) cur = cur.limit(Number(opts.limit));
    return cur.toArray();
  }
  let rows = (readAll()[collection] || []).filter((d) => matches(d, query)).slice().sort(newestFirst);
  if (Number(opts.skip)) rows = rows.slice(Number(opts.skip));
  if (Number(opts.limit)) rows = rows.slice(0, Number(opts.limit));
  return opts.projection ? rows.map((r) => pick(r, opts.projection)) : rows;
}

const escapeRx = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * One page of a collection, filtered + searched + sorted by the database.
 * -> { rows, total, page, pages, limit }
 */
async function findPage(collection, filter = {}, opts = {}) {
  const page = Math.max(1, parseInt(opts.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(opts.limit, 10) || 25));
  const search = String(opts.search || '').trim();
  const fields = Array.isArray(opts.searchFields) ? opts.searchFields : [];
  const projection = opts.projection || null;
  const skip = (page - 1) * limit;

  if (mode === 'mongodb') {
    let q = { ...filter };
    if (search && fields.length) {
      const rx = new RegExp(escapeRx(search), 'i');
      const or = fields.map((f) => ({ [f]: rx }));
      q = Object.keys(filter).length ? { $and: [filter, { $or: or }] } : { $or: or };
    }
    const col = driver.collection(collection);
    /* Certificates ke andar PDF bytes (kai MB) hote hain. Pehle project karo,
       PHIR sort/skip/limit — warna Mongo ka 32MB sort limit toot jata hai. */
    const pipe = [{ $match: q }];
    if (projection) pipe.push({ $project: projection });
    else pipe.push({ $project: { _id: 0 } });
    pipe.push({ $sort: { createdAt: -1 } }, { $skip: skip }, { $limit: limit });
    const [total, rows] = await Promise.all([
      col.countDocuments(q),
      col.aggregate(pipe, { allowDiskUse: true }).toArray(),
    ]);
    return { rows, total, page, pages: Math.max(1, Math.ceil(total / limit)), limit };
  }

  const needle = search.toLowerCase();
  let rows = (readAll()[collection] || []).filter((d) => matches(d, filter));
  if (needle && fields.length) {
    rows = rows.filter((d) => fields.some((f) => String(d[f] == null ? '' : d[f]).toLowerCase().includes(needle)));
  }
  rows = rows.slice().sort(newestFirst);
  const total = rows.length;
  const slice = rows.slice(skip, skip + limit);
  return { rows: projection ? slice.map((r) => pick(r, projection)) : slice, total, page, pages: Math.max(1, Math.ceil(total / limit)), limit };
}

async function findOne(collection, query = {}, opts = {}) {
  if (mode === 'mongodb') {
    return driver.collection(collection).findOne(query, { projection: opts.projection || { _id: 0 } });
  }
  const row = (readAll()[collection] || []).find((d) => matches(d, query)) || null;
  return row && opts.projection ? pick(row, opts.projection) : row;
}

async function count(collection, query = {}) {
  if (mode === 'mongodb') return driver.collection(collection).countDocuments(query);
  return (readAll()[collection] || []).filter((d) => matches(d, query)).length;
}

/** { pending: 12, approved: 40, all: 52 } — one $group instead of loading rows. */
async function countsBy(collection, filter = {}, field = 'status') {
  const out = {};
  if (mode === 'mongodb') {
    const rows = await driver.collection(collection)
      .aggregate([{ $match: filter }, { $group: { _id: '$' + field, n: { $sum: 1 } } }], { allowDiskUse: true })
      .toArray();
    let total = 0;
    for (const r of rows) { out[r._id == null ? 'unknown' : String(r._id)] = r.n; total += r.n; }
    out.all = total;
    return out;
  }
  const rows = (readAll()[collection] || []).filter((d) => matches(d, filter));
  for (const d of rows) { const k = d[field] == null ? 'unknown' : String(d[field]); out[k] = (out[k] || 0) + 1; }
  out.all = rows.length;
  return out;
}

/** 12 month buckets for the dashboard chart (projected read, never full docs). */
async function monthly() {
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const reg = new Array(12).fill(0);
  const cert = new Array(12).fill(0);
  const [regs, certs] = await Promise.all([
    find('registrations', {}, { limit: 20000, projection: { createdAt: 1 } }),
    find('certificates', {}, { limit: 20000, projection: { status: 1, createdAt: 1, issuedAt: 1 } }),
  ]);
  for (const r of regs) { const d = new Date(r.createdAt); if (!Number.isNaN(d.getTime())) reg[d.getMonth()] += 1; }
  for (const c of certs) {
    if (c.status !== 'issued') continue;
    const d = new Date(c.issuedAt || c.createdAt);
    if (!Number.isNaN(d.getTime())) cert[d.getMonth()] += 1;
  }
  return names.map((m, i) => ({ month: m, registrations: reg[i], certificates: cert[i] }));
}

async function update(collection, query, patch) {
  if (mode === 'mongodb') {
    await driver.collection(collection).updateOne(query, { $set: patch });
    return findOne(collection, query);
  }
  const db = readAll();
  const rows = db[collection] || [];
  const i = rows.findIndex((d) => matches(d, query));
  if (i === -1) return null;
  rows[i] = { ...rows[i], ...patch };
  writeAll(db);
  return rows[i];
}

async function remove(collection, query) {
  if (mode === 'mongodb') { const r = await driver.collection(collection).deleteOne(query); return r.deletedCount; }
  const db = readAll();
  const rows = db[collection] || [];
  const keep = rows.filter((d) => !matches(d, query));
  db[collection] = keep;
  writeAll(db);
  return rows.length - keep.length;
}

/** Health/debug snapshot — used by /api/health and scripts/check-store.js. */
async function stats() {
  const out = { mode, error: lastError };
  for (const c of COLLECTIONS) { try { out[c] = await count(c); } catch (_) { out[c] = null; } }
  return out;
}

module.exports = {
  init, insert, insertMany, find, findPage, findOne, count, countsBy, monthly,
  update, remove, newId, ensureIndexes, stats, COLLECTIONS,
  get mode() { return mode; },
  get driver() { return driver; },
  get file() { return FILE; },
};
