/** certService.js — makes the certificate PDF + preview PNG and the verify page. */
const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');
const { renderCertificate } = require('./render-pdf');

const WORK = process.env.WORK_DIR || (process.env.VERCEL ? '/tmp/osheq-work' : path.join(__dirname, '..', 'work'));
const PDF_DIR = path.join(WORK, 'pdf-v2');
const PNG_DIR = path.join(WORK, 'png-v2');
for (const d of [PDF_DIR, PNG_DIR]) if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });

/* Verify link — QR isi URL par jata hai. .env (BASE_DOMAIN / VERIFY_BASE_URL)
   badalne se sab certificates ke QR apne aap update ho jate hain. */
const BASE_DOMAIN = String(process.env.BASE_DOMAIN || 'https://osheq-alpha.vercel.app').replace(/\/+$/, '');
const VERIFY_BASE = String(process.env.VERIFY_BASE_URL || `${BASE_DOMAIN}/verify`).replace(/\/+$/, '');
const verifyUrlFor = (certNo) => `${VERIFY_BASE}/${encodeURIComponent(String(certNo || ''))}`;

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

function formatDate(iso) {
  if (!iso) return '00-Apr-0000';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}-${MONTHS[Number(m[2]) - 1]}-${m[1]}`;
  const dmy = String(iso).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dmy) return `${String(dmy[1]).padStart(2,'0')}-${MONTHS[Number(dmy[2]) - 1]}-${dmy[3]}`;
  return '00-Apr-0000';
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

async function build(data) {
  const certNo = data.certNo;
  /* QR hamesha bane — chahe caller qrDataUrl de ya na de. */
  if (!data.qrDataUrl && certNo) {
    data = { ...data, qrDataUrl: await qrFor(data.verifyUrl || verifyUrlFor(certNo)) };
  }
  if (!data.verifyUrl && certNo) data = { ...data, verifyUrl: verifyUrlFor(certNo) };
  const pdfPath = path.join(PDF_DIR, `${certNo}.pdf`);
  const pngPath = path.join(PNG_DIR, `${certNo}.png`);
  /* Poora data object renderer ko jata hai taake `template` bhi pahunche
     (First Aid = osheq design, baqi courses = oshas design). */
  const r = await renderCertificate({ ...data }, { pdfPath, pngPath });
  return { pdfPath, pngPath, ...r };
}

async function qrBuffer(url, width = 420) {
  return QRCode.toBuffer(String(url || ''), {
    errorCorrectionLevel: 'M', margin: 1, width,
    color: { dark: '#000000', light: '#FFFFFF' },
  });
}

async function qrFor(url) {
  /* margin 0 = the white plate behind it IS the quiet zone, so the modules
     fill the printed frame edge to edge. 'H' survives print/scan noise. */
  return QRCode.toDataURL(url, { errorCorrectionLevel: 'H', margin: 0, width: 2048, color: { dark: '#000000', light: '#ffffff' } });
}

/* Verify page — same artwork, same positions as the PDF, so it looks identical. */
function verifyHtml(c, { backendBase }) {
  const tplKey = c.template === 'oshas' ? 'oshas' : 'osheq';
  const provider = c.provider || c.academy || 'Safety Solution Pvt Ltd.';
  const rows = [
    ['Full Name', String(c.name || '').toUpperCase()],
    ['Certificate No', c.certNo],
    ['Course Name', c.course || '\u2014'],
    ['Date', c.dateText || ''],
    ['ATP', provider],
  ];
  const fields = rows.map(([k, v]) => `
        <label class="f"><span>${esc(k)}</span>
          <input readonly value="${esc(v)}"></label>`).join('');
  const serif = tplKey === 'oshas'
    ? "'Liberation Serif',Georgia,'Times New Roman',serif"
    : "'Playfair Display',Georgia,'Times New Roman',serif";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Certificate ${esc(c.certNo)} — Verified | OSHEQ</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;background:#eef1f6;color:#44536b;
       font-family:'Segoe UI',Tahoma,Arial,sans-serif;display:flex;justify-content:center;
       padding:36px 16px 60px;min-height:100vh}
  .card{width:100%;max-width:520px;background:#fff;border-radius:14px;
        box-shadow:0 10px 30px rgba(17,38,66,.10);padding:26px 24px 30px;height:fit-content}
  .f{display:block;margin-bottom:14px}
  .f span{display:block;font-size:.95rem;font-weight:700;color:#16365f;margin-bottom:7px}
  .f input{width:100%;padding:12px 13px;border:1px solid #c9d3e2;border-radius:6px;
           background:#fff;color:#44536b;font-size:.95rem;font-family:inherit}
  .btn{display:inline-flex;align-items:center;justify-content:center;margin:4px 0 6px;
       padding:12px 22px;background:#0b6b45;color:#fff;border:0;border-radius:6px;
       font-size:.95rem;font-weight:700;text-decoration:none}
  h2{margin:14px 0 8px;text-align:center;font-family:${serif};font-size:1.5rem;
     font-weight:700;color:#16a34a;letter-spacing:.01em}
  .tick{width:108px;margin:6px auto 14px}
  .tick svg{width:100%;display:block}
  .back{display:flex;align-items:center;justify-content:center;gap:8px;color:#5c6f8c;
        font-size:.93rem;font-weight:600;text-decoration:none;padding:8px 10px}
  @media (max-width:520px){body{padding:20px 12px 40px}.card{padding:20px 16px 24px}
    h2{font-size:1.25rem}.tick{width:88px}}
</style></head><body>
  <div class="card">
    ${fields}
    <h2>Your Certificate is Verified</h2>
    <div class="tick" aria-hidden="true">
      <svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="48" fill="#16a34a"/>
        <path d="M28 52 L44 68 L74 34" fill="none" stroke="#fff" stroke-width="9"
              stroke-linecap="round" stroke-linejoin="round"/></svg>
    </div>
    <a class="back" href="${backendBase}/verify">&#8592; Verify another Certificate</a>
  </div>
</body></html>`;
}

function notFoundHtml(id) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Certificate not found</title><style>body{font-family:Segoe UI,Arial,sans-serif;background:#eef2ef;display:grid;place-items:center;height:100vh;margin:0}
.c{background:#fff;padding:32px;border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.08);text-align:center;max-width:420px}
h1{color:#b4232a;margin:0 0 8px;font-size:20px}p{color:#556;margin:0}.bad{display:inline-block;background:#fdecec;color:#b4232a;border:1px solid #f3c2c2;font:800 14px/1 'Segoe UI',Arial,sans-serif;letter-spacing:.09em;padding:10px 18px;border-radius:999px;margin-bottom:16px}
</style></head><body>
<div class="c"><div class="bad">&#10007; NOT VERIFIED</div><h1>Certificate not found</h1><p>Is number ka koi certificate record not found: <b>${esc(id)}</b></p></div></body></html>`;
}

module.exports = { build, qrFor, qrBuffer, verifyUrlFor, formatDate, verifyHtml, notFoundHtml, PDF_DIR, PNG_DIR, WORK };
