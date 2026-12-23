/**
 * render-pdf.js — certificate renderer (poora VECTOR, koi background photo nahi).
 *
 * Ek hi "display list" se PDF (pdf-lib) aur PNG (resvg) dono bante hain, is liye
 * dono bilkul same dikhte hain aur PDF kitna bhi zoom karein blur nahi hota.
 *
 * Coordinates reference artwork ke pixels (1034 x 1462) me hain.
 * Font sizes (pt) reference certificate "1.png" se naape gaye hain.
 *   template "osheq" -> green design   |   template "oshas" -> teal design
 */
const fs = require('fs');
const path = require('path');
const { PDFDocument, rgb } = require('pdf-lib');
const fontkit = require('@pdf-lib/fontkit');
const QRCode = require('qrcode');
const { Resvg } = require('@resvg/resvg-js');

const ASSETS = path.join(__dirname, '..', 'assets');
const VEC = JSON.parse(fs.readFileSync(path.join(ASSETS, 'cert-vectors.json'), 'utf8'));

const PAGE_W = 595.276;
const PAGE_H = 841.89;
const REF_W = 1034;
const K = PAGE_W / REF_W;                 // reference px -> pt
const PNG_W = Math.round(REF_W * Number(process.env.CERT_PNG_SCALE || 2.4));

const FONT_FILES = {
  serif: 'Serif-Regular.ttf', serifBold: 'Serif-Bold.ttf',
  mont: 'Montserrat-Regular.ttf', montMedium: 'Montserrat-Medium.ttf',
  montSemi: 'Montserrat-SemiBold.ttf', montBold: 'Montserrat-Bold.ttf',
  sans: 'Sans-Regular.ttf',
  arabic: 'NotoNaskhArabic-Regular.ttf', arabicBold: 'NotoNaskhArabic-Bold.ttf',
};
const bytes = {}, parsed = {};
const fontBytes = (k) => bytes[k] || (bytes[k] = fs.readFileSync(path.join(ASSETS, 'fonts', FONT_FILES[k])));
const fk = (k) => parsed[k] || (parsed[k] = fontkit.create(fontBytes(k)));
const widthPt = (k, text, size) => fk(k).layout(text).advanceWidth * size / fk(k).unitsPerEm;

const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const literal = (v) => (v == null ? '' : String(v)).replace(/\s+/g, ' ').trim();

const TEMPLATES = {
  osheq: {
    key: 'osheq', label: 'OSHEQ · Green design', 
    dark: '#199768', light: '#74C06C', logo: '#16395C', leafD: '#1C9566', leafL: '#6DBB5E',
    title: '#10476C', name: '#15986A', course: '#111111', meta: '#111111', frame: '#76C073', mark: '#2E9A72', markAlpha: 0.055,
  },
  oshas: {
    key: 'oshas', label: 'OSHEQ · Teal design', 
    dark: '#164652', light: '#23696C', logo: '#163F4E', leafD: '#1B565C', leafL: '#2F7A72',
    title: '#17505A', name: '#1C5A5E', course: '#1C5A5E', meta: '#1C5A5E', frame: '#22696C', mark: '#2A6B66', markAlpha: 0.1,
  },
};
const templateOf = (n) => TEMPLATES[n] || TEMPLATES.osheq;

/* watermark: reference artwork ke teen patte (same shape, smooth curves) */
const MARK = [
  'M628 398C540 446 420 512 300 586C180 660 82 810 82 955C82 1055 112 1140 144 1208H188C184 1120 188 1040 226 950C262 866 320 800 400 740C460 692 520 648 578 606Z',
  'M814 568C720 636 600 716 500 776C400 840 330 930 300 1030C284 1085 280 1145 282 1212C305 1130 345 1050 410 985C490 905 590 870 670 815C710 788 750 756 772 728L813 700C814 660 814 615 814 568Z',
  'M812 718L780 746C735 810 650 860 560 915C470 972 400 1040 360 1110C320 1180 300 1240 290 1290L272 1352C280 1365 292 1368 300 1362C330 1320 400 1280 470 1240C580 1175 680 1090 740 995C790 915 808 830 812 718Z',
];

function layout(data) {
  const t = templateOf(data.template);
  const ops = [];
  const shape = (d, fill, opacity = 1) => d && ops.push({ d, fill, opacity });
  const rect = (x, y, w, h, fill) => shape(`M${x} ${y}H${x + w}V${y + h}H${x}Z`, fill);
  /* size = pt, x/y = reference px */
  const text = (value, { font, size, color, y, x = 517, align = 'center', maxW = 850, min = 7 }) => {
    const s = literal(value);
    if (!s) return 0;
    let f = font;
    if (ARABIC_RE.test(s)) f = /Bold|Semi/.test(font) ? 'arabicBold' : 'arabic';
    let pt = size;
    let w = widthPt(f, s, pt);
    if (w > maxW * K) { pt = Math.max(min, pt * (maxW * K) / w); w = widthPt(f, s, pt); }
    const left = x * K - (align === 'center' ? w / 2 : align === 'right' ? w : 0);
    ops.push({ text: s, font: f, size: pt, color, left, base: y * K });
    return w / K;
  };

  rect(0, 0, 1034, 1462, '#FFFFFF');
  MARK.forEach((d) => shape(d, t.mark, t.markAlpha));

  /* corner artwork: smooth Bezier curves */
  shape('M764 0H1034V254C968 150 876 68 764 0Z', t.dark);
  shape('M648 0H764C846 46 908 98 948 157C884 118 826 108 765 83C718 62 678 34 648 0Z', t.light);
  shape('M765 83C884 122 972 182 1034 262V355C964 236 880 148 765 83Z', t.light);
  rect(290, 1420, 744, 42, t.dark);
  shape('M0 1170C62 1256 142 1318 250 1384C292 1409 318 1420 352 1420V1462H0Z', t.dark);
  shape('M0 1062C38 1132 92 1196 170 1254L96 1270C62 1242 28 1207 0 1170Z', t.light);
  shape('M190 1302C276 1326 338 1360 378 1400C408 1430 428 1448 446 1462H386C344 1418 276 1382 190 1350Z', t.light);

  /* logo */
  shape(VEC.logoNavy, t.logo);
  shape(VEC.leafDark, t.leafD);
  shape(VEC.leafLight, t.leafL);
  rect(203, 108, 2.4, 89, t.logo);
  ['Occupational Safety', 'Health Environment', '& Quality'].forEach((line, i) =>
    text(line, { font: 'mont', size: 7.6, color: '#111111', x: 216, y: 139.5 + i * 17.3, align: 'left' }));
  const osh = widthPt('montBold', 'OSH', 15.5) / K, eq = widthPt('montBold', 'EQ', 15.5) / K;
  const lx = 144.5 - (osh + eq) / 2;
  text('OSH', { font: 'montBold', size: 15.5, color: t.logo, x: lx, y: 228, align: 'left' });
  text('EQ', { font: 'montBold', size: 15.5, color: t.leafD, x: lx + osh, y: 228, align: 'left' });

  /* body */
  text('CERTIFICATE OF COMPLETION', { font: 'serifBold', size: 15.65, color: t.title, y: 380 });
  text('THIS CERTIFICATE IS PROUDLY PRESENTED TO', { font: 'mont', size: 13, color: '#111111', y: 461 });
  text(data.name, { font: 'serifBold', size: 27.75, color: t.name, y: 578, maxW: 840, min: 12 });
  rect(81, 593, 872, 1.6, '#333333');
  [
    'The participant has met all the learning objectives and has demonstrated dedication,',
    'responsibility, and competence throughout the training program. This certification',
    "reflects the participant's commitment to maintaining safety standards and responding",
    'effectively in relevant situations.',
  ].forEach((line, i) => text(line, { font: 'montMedium', size: 11, color: '#111111', y: 644 + i * 30 }));
  text(data.course, { font: 'serif', size: 15.05, color: t.course, y: 803, maxW: 820, min: 9 });
  text('IN ASSOCIATION WITH OSHEQ-APPROVED TRAINING PROVIDER', { font: 'mont', size: 13, color: '#111111', y: 865 });
  text(literal(data.provider) || 'Safety Solution Pvt Ltd.', { font: 'serif', size: 17.5, color: '#111111', y: 920, maxW: 800, min: 9 });
  text(`DATED : ${literal(data.dateText) || '00-Apr-0000'}`, { font: 'serif', size: 13.1, color: t.meta, y: 999 });
  if (literal(data.certNo)) text(`CERTIFICATE NO : ${literal(data.certNo)}`, { font: 'serif', size: 13.1, color: t.meta, y: 1062 });

  /* signature */
  shape(VEC.sign, '#2B2B2B');
  rect(379, 1183, 276, 1.8, '#111111');
  text('EDWARD COLLINS WRIGHT', { font: 'montSemi', size: 10.2, color: '#111111', y: 1212 });
  text('DIRECTOR TRAINING', { font: 'sans', size: 7.2, color: '#111111', y: 1235 });

  /* footer */
  ['Certificate can be', 'validated by scanning the', 'barcode or by visiting', 'www.osheq.us'].forEach((line, i) =>
    text(line, { font: 'sans', size: 6.9, color: '#FFFFFF', x: 132, y: 1378 + i * 15.6 }));
  text('This certificate remains the property of OSHEQ and must be returned upon request.',
    { font: 'mont', size: 7.6, color: '#FFFFFF', x: 955, y: 1445, align: 'right', maxW: 525, min: 5 });

  /* QR: vector squares, poore khane me, 1-module safed kinara */
  rect(59, 1205, 146, 146, t.frame);
  rect(60.5, 1206.5, 143, 143, '#FFFFFF');
  if (data.verifyUrl) {
    const { modules } = QRCode.create(String(data.verifyUrl), { errorCorrectionLevel: 'M' });
    const n = modules.size, cell = 142 / (n + 2);
    let d = '';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (!modules.get(r, c)) continue;
        let e = c;
        while (e + 1 < n && modules.get(r, e + 1)) e++;
        const x = 61 + (c + 1) * cell, y = 1207 + (r + 1) * cell, w = (e - c + 1) * cell;
        d += `M${x.toFixed(2)} ${y.toFixed(2)}h${w.toFixed(2)}v${cell.toFixed(2)}h${(-w).toFixed(2)}Z`;
        c = e;
      }
    }
    shape(d, '#000000');
  }
  return { t, ops };
}

const hex = (h) => rgb(...[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255));

async function buildPdf(data) {
  const { ops } = layout(data);
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(`OSHEQ Certificate ${data.certNo || ''}`.trim());
  doc.setAuthor(`OSHEQ · ${data.provider || 'Safety Solution Pvt Ltd.'}`);
  doc.setSubject(data.course || 'Certificate of Completion');
  doc.setCreator('OSHEQ Certificate Service');

  const page = doc.addPage([PAGE_W, PAGE_H]);
  const fonts = {};
  for (const o of ops) {
    if (o.d) {
      page.drawSvgPath(o.d, { x: 0, y: PAGE_H, scale: K, color: hex(o.fill), opacity: o.opacity, borderWidth: 0 });
    } else {
      /* sirf istemal hone wale fonts, poore embed (subset se spacing kharab hoti thi) */
      if (!fonts[o.font]) fonts[o.font] = await doc.embedFont(fontBytes(o.font), { subset: false });
      page.drawText(o.text, { x: o.left, y: PAGE_H - o.base, size: o.size, font: fonts[o.font], color: hex(o.fill || o.color) });
    }
  }
  return Buffer.from(await doc.save());
}

/* text -> glyph outlines, taake server par fonts install hona zaroori na ho */
function toSvg(data) {
  const { ops } = layout(data);
  const body = ops.map((o) => {
    if (o.d) return `<path transform="scale(${K})" d="${o.d}" fill="${o.fill}" fill-opacity="${o.opacity}"/>`;
    const font = fk(o.font);
    const s = o.size / font.unitsPerEm;
    const run = font.layout(o.text);
    let x = 0;
    return run.glyphs.map((g, i) => {
      const p = run.positions[i];
      const out = `<path transform="matrix(${s} 0 0 ${-s} ${o.left + (x + p.xOffset) * s} ${o.base - p.yOffset * s})" d="${g.path.toSVG()}" fill="${o.color}"/>`;
      x += p.xAdvance;
      return out;
    }).join('');
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PAGE_W} ${PAGE_H}" width="${PAGE_W}" height="${PAGE_H}">${body}</svg>`;
}

async function buildPng(data) {
  return new Resvg(toSvg(data), { fitTo: { mode: 'width', value: PNG_W } }).render().asPng();
}

async function renderCertificate(data, { pdfPath, pngPath } = {}) {
  const pdfBytes = await buildPdf(data);
  const pngBytes = pngPath ? await buildPng(data) : null;
  if (pdfPath) { fs.mkdirSync(path.dirname(pdfPath), { recursive: true }); fs.writeFileSync(pdfPath, pdfBytes); }
  if (pngPath) { fs.mkdirSync(path.dirname(pngPath), { recursive: true }); fs.writeFileSync(pngPath, pngBytes); }
  return { engine: 'pdf-lib+resvg', template: templateOf(data.template).key, pdfBytes, pngBytes };
}

function browserDiagnostics() {
  return { mode: 'vector', engine: 'pdf-lib + resvg', templates: Object.keys(TEMPLATES), browserRequired: false, nodeVersion: process.version };
}

module.exports = { renderCertificate, buildPdf, buildPng, toSvg, browserDiagnostics, FIELDS: [], TEMPLATES, templateOf };
