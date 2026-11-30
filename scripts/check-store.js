#!/usr/bin/env node
/** check-store.js — boot the store, report mode + row counts + endpoint timings. */
require('dotenv').config();
const store = require('../src/store');

(async () => {
  const t0 = Date.now();
  const mode = await store.init();
  console.log('mode=' + mode + ' boot=' + (Date.now() - t0) + 'ms');
  console.log(JSON.stringify(await store.stats(), null, 2));

  const t1 = Date.now();
  const page = await store.findPage('registrations', {}, { page: 1, limit: 25, projection: { id: 1, name: 1, email: 1, status: 1, createdAt: 1 } });
  console.log('findPage(registrations, 25) -> ' + page.total + ' total, ' + page.rows.length + ' rows, ' + (Date.now() - t1) + 'ms');

  const t2 = Date.now();
  console.log('countsBy(registrations) -> ' + JSON.stringify(await store.countsBy('registrations', {}, 'status')) + ' ' + (Date.now() - t2) + 'ms');

  const t3 = Date.now();
  const m = await store.monthly();
  console.log('monthly() -> ' + (Date.now() - t3) + 'ms, peak=' + Math.max(...m.map((x) => x.registrations)));
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
