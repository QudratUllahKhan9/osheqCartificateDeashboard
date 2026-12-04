/**
 * render-pdf.js — do certificate templates, dono pixel-matched.
 *
 *   PDF -> pdf-lib + @pdf-lib/fontkit
 *   PNG -> pureimage (pure-JS canvas, same geometry)
 *
 * TEMPLATE "osheq"  (First Aid courses)
 *   background : assets/cert-bg.jpg   (OSHEQ leaf artwork, watermark halka kiya gaya)
 *   name      332.70  EB Garamond Bold 28.69  #15986A
 *   course    462.50  Montserrat SemiB 14.00
 *   provider  529.28  Montserrat SemiB 16.23
 *   dated     575.34  Montserrat Medium 11.44
 *   certno    611.66  Montserrat Medium 11.44
 *   QR        35.94 / 695.88  size 80.59
 *
 * TEMPLATE "oshas"  (baqi saare courses — uploaded image design, teal)
 *   background : assets/oshas-bg.jpg  (uploaded image, dynamic lines erased)
 *   Fonts/sizes 1.pdf se liye gaye serif faces hain (Liberation Serif = Times metrics):
 *   name      335.0  Serif Bold     28.0   #AC1C1F
 *   course    472.0  Serif Regular  15.0   #AC1C1F
 *   provider  537.0  Serif Regular  17.5   #111111
 *   dated     583.0  Serif Regular  13.0   #111111
 *   certno    621.0  Serif Regular  13.0   #111111
 *   QR        51.4 / 712.9  size 61.0
 *
 * Name kabhi change nahi hota: sirf trim + extra spaces collapse (verbatim).
 */
const fs = require('fs');
const path = require('path');
const { PDFDocument, rgb } = require('pdf-lib');
const fontkit = require('@pdf-lib/fontkit');
const PImage = require('pureimage');

const ASSETS = path.join(__dirname, '..', 'assets');
const FONT_DIR = path.join(ASSETS, 'fonts');

const PAGE_W = 595.276;
const PAGE_H = 841.89;

/* With {subset:true} the fontkit subset map of these TTFs breaks Latin glyph
   spacing ("Qudrat Ullah Khan" -> "drat U a a"), so full embedding is default. */
const SUBSET = process.env.CERT_FONT_SUBSET === 'true';

const FONT_FILES = {
  montRegular:  'Montserrat-Regular.ttf',
  montMedium:   'Montserrat-Medium.ttf',
  montSemiBold: 'Montserrat-SemiBold.ttf',
  montBold:     'Montserrat-Bold.ttf',
  garamondBold: 'EBGaramond-Bold.ttf',
  garamondSemi: 'EBGaramond-SemiBold.ttf',
  serifRegular: 'Serif-Regular.ttf',
  serifBold:    'Serif-Bold.ttf',
  serifItalic:  'Serif-Italic.ttf',
  arabic:       'NotoNaskhArabic-Regular.ttf',
  arabicBold:   'NotoNaskhArabic-Bold.ttf',
};

/* Urdu / Arabic names -> Naskh font, text bilkul waisa hi jaisa type hua. */
const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const isArabic = (t) => ARABIC_RE.test(t || '');
const fontFor = (f, text) => {
  if (!isArabic(text)) return f.font;
  return f.font === 'serifBold' || f.font === 'garamondBold' || f.font === 'montBold' ? 'arabicBold' : 'arabic';
};

const TEMPLATES = {
  osheq: {
    key: 'osheq',
    label: 'OSHEQ · First Aid design',
    bg: 'cert-bg-uhd-v3.jpg',
    author: 'OSHEQ',
    /* Serif typography (Times metrics, embedded locally) — same family on every
       line so the certificate reads clean; baselines are the tuned layout bands. */
    /* Typography copied from the reference OSHAS artwork (image 1):
       serif throughout, 26pt name, 14pt course, 15.6pt provider, 11pt meta.
       Only the colours stay as they already were for this design. */
    fields: [
      { key: 'name',     baseline: 334.00, size: 26.00, font: 'serifBold',    color: '#15986A', maxW: 470, min: 12 },
      { key: 'course',   baseline: 462.50, size: 14.00, font: 'serifRegular', color: '#111111', maxW: 480, min: 8 },
      { key: 'provider', baseline: 529.28, size: 15.60, font: 'serifRegular', color: '#111111', maxW: 460, min: 9 },
      { key: 'dated',    baseline: 575.34, size: 11.00, font: 'serifRegular', color: '#111111', maxW: 460, min: 7, prefix: 'DATED : ' },
      { key: 'certno',   baseline: 611.66, size: 11.00, font: 'serifRegular', color: '#111111', maxW: 460, min: 7, prefix: 'CERTIFICATE NO : ' },
    ],
    rule: { x1: 0.150, x2: 0.850, top: 341.60, thickness: 0.9, color: '#93A29F' },
    /* QR sits exactly inside the green frame printed in the artwork. */
    qr: { left: 38.40, top: 697.30, size: 76.80, pad: 2.60,
          plate: { fill: '#FFFFFF' } },
  },
  oshas: {
    key: 'oshas',
    label: 'OSHEQ / OSHAS · Standard design (all other courses)',
    bg: 'oshas-bg-uhd-v3.jpg',
    author: 'OSHEQ',
    /* Same serif scale as the reference artwork — colours unchanged. */
    fields: [
      { key: 'name',     baseline: 335.00, size: 26.00, font: 'serifBold',    color: '#15986A', maxW: 470, min: 12 },
      { key: 'course',   baseline: 470.00, size: 14.00, font: 'serifRegular', color: '#15986A', maxW: 470, min: 8 },
      { key: 'provider', baseline: 535.00, size: 15.60, font: 'serifRegular', color: '#000000', maxW: 450, min: 9 },
      { key: 'dated',    baseline: 579.00, size: 11.00, font: 'serifRegular', color: '#000000', maxW: 450, min: 7, prefix: 'DATED : ' },
      { key: 'certno',   baseline: 615.50, size: 11.00, font: 'serifRegular', color: '#000000', maxW: 450, min: 7, prefix: 'CERTIFICATE NO : ' },
    ],
    rule: { x1: 0.150, x2: 0.850, top: 343.00, thickness: 0.9, color: '#93A29F' },
    /* Exact box of the QR that was printed in the artwork; the artwork copy is
       erased in the v3 background, so this is a clean, unclipped square. */
    qr: { left: 42.01, top: 703.65, size: 68.64, pad: 2.20,
          plate: { fill: '#FFFFFF' } },
  },
};

const templateOf = (name) => TEMPLATES[name] || TEMPLATES.osheq;
const FIELDS = TEMPLATES.osheq.fields;   // backward compatibility

const hex = (h) => rgb(
  parseInt(h.slice(1, 3), 16) / 255,
  parseInt(h.slice(3, 5), 16) / 255,
  parseInt(h.slice(5, 7), 16) / 255,
);

/* Verbatim: student ke apne characters. Sirf trim + space collapse. */
const literal = (v) => (v == null ? '' : String(v)).replace(/\s+/g, ' ').trim();

const values = (d) => ({
  name: literal(d.name),
  course: literal(d.course),
  provider: literal(d.provider) || 'Safety Solution Pvt Ltd.',
  dated: literal(d.dateText) || '00-Apr-0000',
  certno: literal(d.certNo),
});

function fieldText(f, v) {
  const raw = v[f.key] || '';
  if (!raw) return '';
  return (f.prefix ? f.prefix : '') + raw;
}

function fit(size, width, maxW, min) {
  if (!width || width <= maxW) return size;
  return Math.max(min, size * (maxW / width));
}

/* ------------------------------------------------------------------ PDF ---- */

const fontBuf = {};
function buf(file) {
  if (!fontBuf[file]) fontBuf[file] = fs.readFileSync(path.join(FONT_DIR, file));
  return fontBuf[file];
}

/* Fonts per-document embed hotay hain: pdf-lib subset tags document se bandhe
   hote hain, warna ToUnicode mapping kharab ho jati hai. */
async function pdfFonts(doc) {
  doc.registerFontkit(fontkit);
  const out = {};
  for (const [key, file] of Object.entries(FONT_FILES)) {
    out[key] = await doc.embedFont(buf(file), { subset: SUBSET });
  }
  return out;
}

async function buildPdf(data) {
  const tpl = templateOf(data.template);
  const doc = await PDFDocument.create();
  doc.setTitle(`${tpl.author} Certificate ${data.certNo || ''}`.trim());
  doc.setAuthor(`${tpl.author} · ${data.provider || 'Safety Solution Pvt Ltd.'}`);
  doc.setSubject(data.course || 'Certificate of Completion');
  doc.setCreator('OSHEQ Certificate Service');
  doc.setProducer('OSHEQ');

  const page = doc.addPage([PAGE_W, PAGE_H]);
  const fonts = await pdfFonts(doc);

  // 1. template artwork — exactly the approved design
  const bg = await doc.embedJpg(fs.readFileSync(path.join(ASSETS, tpl.bg)));
  page.drawImage(bg, { x: 0, y: 0, width: PAGE_W, height: PAGE_H });

  // 2. dynamic text
  const v = values(data);

  /* Academy certificate: "Safety Solution Pvt Ltd." ki jagah academy ka naam,
     serif face me (data.providerSerif = true). */
  const fields = tpl.fields.map(f => (
    data.providerSerif && f.key === 'provider' ? { ...f, font: 'serifRegular' } : f
  ));

  if (tpl.rule && typeof page !== 'undefined') {
    page.drawLine({
      start: { x: tpl.rule.x1 * PAGE_W, y: PAGE_H - tpl.rule.top },
      end: { x: tpl.rule.x2 * PAGE_W, y: PAGE_H - tpl.rule.top },
      thickness: tpl.rule.thickness,
      color: hex(tpl.rule.color),
    });
  }

  for (const f of fields) {
    const text = fieldText(f, v);
    if (!text) continue;
    const fnt = fonts[fontFor(f, text)] || fonts[f.font];
    let size = f.size;
    let w = fnt.widthOfTextAtSize(text, size);
    if (w > f.maxW) {
      size = fit(size, w, f.maxW, f.min);
      w = fnt.widthOfTextAtSize(text, size);
    }
    page.drawText(text, {
      x: (PAGE_W - w) / 2,
      y: PAGE_H - f.baseline,
      size,
      font: fnt,
      color: hex(f.color),
    });
  }

  // 3. QR inside the template's own frame
  /* QR plate: plain white square + thin frame drawn here, so nothing of the
     background image shows behind the code (no white rectangle in the artwork). */
  if (tpl.qr && tpl.qr.plate) {
    const pl = tpl.qr.plate;
    const px = tpl.qr.left, py = PAGE_H - (tpl.qr.top + tpl.qr.size);
    const border = pl.border && pl.width ? { borderColor: hex(pl.border), borderWidth: pl.width } : {};
    page.drawRectangle({
      x: px, y: py, width: tpl.qr.size, height: tpl.qr.size,
      color: hex(pl.fill), ...border,
    });
  }

  if (data.qrDataUrl) {
    const b64 = String(data.qrDataUrl).replace(/^data:image\/png;base64,/, '');
    const qr = await doc.embedPng(Buffer.from(b64, 'base64'));
    const q = tpl.qr;
    page.drawRectangle({
      x: q.left, y: PAGE_H - (q.top + q.size),
      width: q.size, height: q.size, color: rgb(1, 1, 1),
    });
    page.drawImage(qr, {
      x: q.left + q.pad,
      y: PAGE_H - (q.top + q.size - q.pad),
      width: q.size - q.pad * 2,
      height: q.size - q.pad * 2,
    });
  }

  return Buffer.from(await doc.save());
}

/* ------------------------------------------------------------------ PNG ---- */

/* A4 at 300 dpi = 2480 x 3508 px — print-sharp, never upscaled. */
const PNG_SCALE = Number(process.env.CERT_PNG_SCALE || 4.1667);
let pngReady = null;

function pngFonts() {
  if (pngReady) return pngReady;
  const reg = (file, family) => {
    const f = PImage.registerFont(path.join(FONT_DIR, file), family).loadSync();
    if (f && f.font) f.font.getKerningValue = function () { return 0; };
    return f;
  };
  reg(FONT_FILES.montRegular, 'MontRegular');
  reg(FONT_FILES.montMedium, 'MontMedium');
  reg(FONT_FILES.montSemiBold, 'MontSemiBold');
  reg(FONT_FILES.montBold, 'MontBold');
  reg(FONT_FILES.garamondBold, 'GaramondBold');
  reg(FONT_FILES.garamondSemi, 'GaramondSemi');
  reg(FONT_FILES.serifRegular, 'SerifRegular');
  reg(FONT_FILES.serifBold, 'SerifBold');
  reg(FONT_FILES.serifItalic, 'SerifItalic');
  reg(FONT_FILES.arabic, 'ArabicRegular');
  reg(FONT_FILES.arabicBold, 'ArabicBold');
  pngReady = {
    arabic: 'ArabicRegular', arabicBold: 'ArabicBold',
    montRegular: 'MontRegular', montMedium: 'MontMedium', montSemiBold: 'MontSemiBold',
    montBold: 'MontBold', garamondBold: 'GaramondBold', garamondSemi: 'GaramondSemi',
    serifRegular: 'SerifRegular', serifBold: 'SerifBold', serifItalic: 'SerifItalic',
  };
  return pngReady;
}

async function buildPng(data) {
  const tpl = templateOf(data.template);
  const fams = pngFonts();
  const S = PNG_SCALE;
  const img = PImage.make(Math.round(PAGE_W * S), Math.round(PAGE_H * S));
  const ctx = img.getContext('2d');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, img.width, img.height);
  const bg = await PImage.decodeJPEGFromStream(fs.createReadStream(path.join(ASSETS, tpl.bg)));
  ctx.drawImage(bg, 0, 0, img.width, img.height);

  const v = values(data);

  /* Academy certificate: "Safety Solution Pvt Ltd." ki jagah academy ka naam,
     serif face me (data.providerSerif = true). */
  const fields = tpl.fields.map(f => (
    data.providerSerif && f.key === 'provider' ? { ...f, font: 'serifRegular' } : f
  ));

  if (tpl.rule) {
    ctx.strokeStyle = tpl.rule.color;
    ctx.lineWidth = Math.max(1, tpl.rule.thickness * S);
    ctx.beginPath();
    ctx.moveTo(tpl.rule.x1 * PAGE_W * S, tpl.rule.top * S);
    ctx.lineTo(tpl.rule.x2 * PAGE_W * S, tpl.rule.top * S);
    ctx.stroke();
  }

  for (const f of fields) {
    const text = fieldText(f, v);
    if (!text) continue;
    const family = fams[fontFor(f, text)] || fams[f.font];
    let size = f.size * (4 / 3);          // pt -> px at 96 dpi
    let w = 0;
    try { ctx.font = `${size}px "${family}"`; w = ctx.measureText(text).width; } catch { w = 0; }
    const maxW = f.maxW * S;
    if (w && w > maxW) {
      size = Math.max(f.min * (4 / 3), size * (maxW / w));
    }
    ctx.font = `${size}px "${family}"`;
    ctx.fillStyle = f.color;
    ctx.textAlign = 'center';
    ctx.fillText(text, (PAGE_W * S) / 2, f.baseline * S);
  }

  if (data.qrDataUrl) {
    const b64 = String(data.qrDataUrl).replace(/^data:image\/png;base64,/, '');
    const qrf = await PImage.decodePNGFromStream(require('stream').Readable.from(Buffer.from(b64, 'base64')));
    const q = tpl.qr;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(q.left * S, q.top * S, q.size * S, q.size * S);
    if (q.plate && q.plate.border) {
      ctx.strokeStyle = q.plate.border; ctx.lineWidth = Math.max(1, (q.plate.width || 0.6) * S);
      ctx.strokeRect(q.left * S, q.top * S, q.size * S, q.size * S);
    }
    /* contain-fit inside the box so nothing is ever clipped, then a 1-module
       quiet zone of pure white all round — the scan target the artwork framed. */
    const inner = q.size - q.pad * 2 + 0;
    const qz = Math.max(1.6, inner * 0.035);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect((q.left + q.pad) * S, (q.top + q.pad) * S, inner * S, inner * S);
    ctx.drawImage(qrf, (q.left + q.pad + qz) * S, (q.top + q.pad + qz) * S, (inner - qz * 2) * S, (inner - qz * 2) * S);
  }

  const { PassThrough } = require('stream');
  const out = new PassThrough();
  const chunks = [];
  out.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve, reject) => { out.on('end', resolve); out.on('error', reject); });
  await PImage.encodePNGToStream(img, out);
  await done;
  return Buffer.concat(chunks);
}

async function renderCertificate(data, { pdfPath, pngPath } = {}) {
  const tpl = templateOf(data.template);
  const pdfBytes = await buildPdf(data);
  let pngBytes = null;
  if (pngPath) pngBytes = await buildPng(data);
  if (pdfPath) { fs.mkdirSync(path.dirname(pdfPath), { recursive: true }); fs.writeFileSync(pdfPath, pdfBytes); }
  if (pngPath && pngBytes) { fs.mkdirSync(path.dirname(pngPath), { recursive: true }); fs.writeFileSync(pngPath, pngBytes); }
  return { engine: 'pdf-lib+pureimage', template: tpl.key, pdfBytes, pngBytes };
}

function browserDiagnostics() {
  return {
    mode: 'pure-js',
    engine: 'pdf-lib + @pdf-lib/fontkit + pureimage',
    templates: Object.keys(TEMPLATES),
    browserRequired: false,
    note: 'PDF and PNG are built in plain JavaScript; no external process is run.',
    nodeVersion: process.version,
  };
}

module.exports = { renderCertificate, buildPdf, buildPng, browserDiagnostics, FIELDS, TEMPLATES, templateOf };
