#!/usr/bin/env node
/**
 * migrate-json-to-mongo.js — one-time copy of data/db.json into MongoDB.
 *
 *   MONGO_URI="mongodb+srv://user:pass@cluster0.xxx.mongodb.net/osheq" \
 *   npm run migrate
 *
 * Safe to re-run: rows are matched on our own `id` and upserted.
 * Legacy rows are backfilled with the defaults the API expects
 * (type=student, accountType=student, status=pending) so indexed
 * equality filters never miss them.
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const store = require('../src/store');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'db.json');

const DEFAULTS = {
  registrations: (r) => ({ type: r.type || 'student', status: r.status || 'pending', emailsSent: r.emailsSent || 0 }),
  certificates: (c) => ({
    accountType: c.accountType || (c.academyName || c.academy ? 'academy' : 'student'),
    status: c.status || 'pending',
    template: c.template || 'oshas',
  }),
  academies: (a) => ({ status: a.status || 'Active' }),
  settings: () => ({}),
};

(async () => {
  if (!fs.existsSync(FILE)) {
    console.error('No ' + FILE + ' found. Nothing to migrate.');
    process.exit(1);
  }
  const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  const mode = await store.init();
  if (mode !== 'mongodb') {
    console.error('MONGO_URI is not set/reachable — set it in backend/.env first.');
    process.exit(1);
  }

  let total = 0;
  for (const [collection, rows] of Object.entries(raw)) {
    if (!Array.isArray(rows) || !rows.length) continue;
    const fill = DEFAULTS[collection] || (() => ({}));
    const docs = rows.map((r) => ({ ...r, ...fill(r) }));
    const n = await store.insertMany(collection, docs);
    total += n;
    console.log('  ' + collection.padEnd(14) + n + ' rows');
  }
  const snapshot = await store.stats();
  console.log('\nMigration done: ' + total + ' rows. Store now: ' + JSON.stringify(snapshot));
  process.exit(0);
})().catch((e) => { console.error('Migration failed:', e.message); process.exit(1); });
