#!/usr/bin/env node
/**
 * migrate-pdfs-to-cloudinary.js — move already-issued PDFs to Cloudinary and
 * store ONLY the secure_url + public_id in Mongo (never the file bytes).
 *
 *   CLOUDINARY_CLOUD_NAME=... CLOUDINARY_API_KEY=... CLOUDINARY_API_SECRET=... \
 *   MONGO_URI=... npm run migrate:pdfs
 *
 * Adds --dry to list what would move without uploading.
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const store = require('../src/store');
const cloud = require('../src/cloudinary');

const WORK = process.env.WORK_DIR || path.join(__dirname, '..', 'work');
const PDF_DIR = path.join(WORK, 'pdf');
const DRY = process.argv.includes('--dry');

(async () => {
  const mode = await store.init();
  const configured = cloud.isConfigured();
  if (!configured && !DRY) {
    console.error('Cloudinary keys missing. Set CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET.');
    process.exit(1);
  }
  const rows = await store.find('certificates', { status: 'issued' });
  console.log('store=' + mode + '  issued certificates=' + rows.length + '  cloudinary=' + configured + (DRY ? '  (dry run)' : ''));
  let moved = 0, skipped = 0, failed = 0;

  for (const c of rows) {
    if (c.storage === 'cloudinary' && c.pdfUrl) { skipped++; continue; }
    const certNo = String(c.certNo || '').trim();
    const file = path.join(PDF_DIR, certNo + '.pdf');
    if (!certNo || !fs.existsSync(file)) { skipped++; console.log('  skip ' + (certNo || c.id) + ' (no local pdf)'); continue; }
    if (DRY) { console.log('  would upload ' + file); moved++; continue; }
    try {
      const up = await cloud.uploadPdf(file, certNo, {
        certNo, name: c.name, course: c.course, dateText: c.dateText, verifyUrl: c.verifyUrl,
      });
      await store.update('certificates', { id: c.id }, {
        storage: 'cloudinary',
        pdfUrl: up.secure_url,
        pdfPublicId: up.public_id,
        pdfBytes: up.bytes || null,
        uploadedAt: new Date().toISOString(),
      });
      moved++;
      console.log('  ok  ' + certNo + ' -> ' + up.secure_url);
    } catch (e) {
      failed++;
      console.error('  fail ' + certNo + ': ' + e.message);
    }
  }
  console.log('\nMoved ' + moved + ', skipped ' + skipped + ', failed ' + failed);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e.message); process.exit(1); });
