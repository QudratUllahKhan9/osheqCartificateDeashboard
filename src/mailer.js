/**
 * mailer.js — all outgoing mail for the registration flow.
 *
 * With SMTP_* env vars it uses nodemailer. Without them every message is
 * appended to data/mail-outbox.json so the approval flow stays testable
 * in development (the generated password is also returned by the API once).
 */
const fs = require('fs');
const path = require('path');

/* Vercel's filesystem is read-only except /tmp. */
const DATA_DIR = process.env.DATA_DIR || (process.env.VERCEL ? '/tmp/osheq-data' : path.join(__dirname, '..', 'data'));
const OUTBOX = path.join(DATA_DIR, 'mail-outbox.json');

/* Real delivery needs all three values. Nothing is ever faked: if they are
   missing the message is parked in the outbox and the API reports
   delivered:false so the admin sees the truth. */
const configured = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

/* Accepts: the address saved on the registration row, or "Name <addr>". */
const cleanAddr = (v) => {
  const s = String(v || '').trim();
  const m = s.match(/<([^>]+)>/);
  return (m ? m[1] : s).trim().toLowerCase();
};
const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanAddr(v));

function outboxWrite(entry) {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    let rows = [];
    try { rows = JSON.parse(fs.readFileSync(OUTBOX, 'utf8')); } catch { rows = []; }
    rows.push(entry);
    fs.writeFileSync(OUTBOX, JSON.stringify(rows.slice(-500), null, 2));
  } catch (e) {
    /* read-only disk (Vercel without SMTP): the password is still returned by
       the approve API once, so the flow is never blocked by the outbox. */
    console.warn('[mailer] outbox unavailable:', e.message);
  }
}

const shell = (title, body) => `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:580px;color:#2b2118">
  <div style="background:linear-gradient(135deg,#ae5536,#b58c5d);padding:22px 26px;border-radius:12px 12px 0 0">
    <h1 style="margin:0;color:#fff8ef;font-size:19px;letter-spacing:.02em">OSHEQ Certification</h1>
  </div>
  <div style="border:1px solid #e6d6c0;border-top:0;border-radius:0 0 12px 12px;padding:26px;background:#fffaf2">
    <h2 style="margin:0 0 10px;color:#8b4a2f;font-size:17px">${title}</h2>
    ${body}
    <p style="color:#9c8066;font-size:12px;margin-top:22px">This email was sent from the OSHEQ ATP portal.</p>
  </div>
</div>`;

const row = (label, value) =>
  `<tr><td style="padding:8px 14px;background:#f5e9d8;font-size:13px;color:#78573f;border-bottom:1px solid #fffaf2">${label}</td>
   <td style="padding:8px 14px;font-size:13px;border-bottom:1px solid #f0e3d1">${value}</td></tr>`;

/* ------------------------------------------------ registration approved */
function credentialsEmail({ name, course, email, password, loginUrl, academy }) {
  const subject = 'OSHEQ registration approved — your login details';
  const text = `Hello ${name},

Your OSHEQ registration has been approved.

Portal: ${loginUrl}
Email: ${email}
Password: ${password}
Course: ${course || '—'}

Please sign in and change your password after the first login.

— OSHEQ Certification`;
  const html = shell('Registration approved', `
    <p style="font-size:14px;line-height:1.6">Hello <b>${name}</b>,</p>
    <p style="font-size:14px;line-height:1.6">Your registration is approved. Sign in to the portal with the details below.</p>
    <table style="border-collapse:collapse;width:100%;margin:16px 0">
      ${row('Portal', `<a href="${loginUrl}" style="color:#ae5536">${loginUrl}</a>`)}
      ${row('Email', email)}
      ${row('Password', `<code style="background:#f5e9d8;padding:2px 8px;border-radius:4px">${password}</code>`)}
      ${row('Course', course || '—')}
      ${academy ? row('Academy', academy) : ''}
    </table>
    <p style="font-size:13px;color:#9c8066">Pehli login ke baad password zaroor change do.</p>
    <p style="margin-top:18px"><a href="${loginUrl}" style="background:#ae5536;color:#fff8ef;padding:11px 20px;border-radius:8px;text-decoration:none;font-size:13px">Open portal</a></p>`);
  return { subject, text, html };
}

/* ------------------------------------------------ registration rejected */
function rejectedEmail({ name, email, reason }) {
  const subject = 'OSHEQ registration update';
  const text = `Hello ${name},\n\nYour registration was not approved.\n${reason ? `Reason: ${reason}` : ''}\n\n— OSHEQ Certification`;
  const html = shell('Registration update', `
    <p style="font-size:14px;line-height:1.6">Hello <b>${name}</b>,</p>
    <p style="font-size:14px;line-height:1.6">Your registration could not be approved at this time.</p>
    ${reason ? `<p style="font-size:13px;color:#8b4a2f"><b>Reason:</b> ${reason}</p>` : ''}
    <p style="font-size:13px;color:#9c8066">Mazeed maloomat ke liye academy se rabta do.</p>`);
  return { subject, text, html };
}

/* ------------------------------------------------ certificate ready */
function certificateReadyEmail({ name, course, certNo, downloadUrl, verifyUrl }) {
  const subject = `Your OSHEQ certificate is ready — ${certNo}`;
  const text = `Hello ${name},\n\nYour certificate for "${course}" has been approved.\nCertificate No: ${certNo}\nDownload: ${downloadUrl}\nVerify: ${verifyUrl}\n\n— OSHEQ Certification`;
  const html = shell('Certificate approved', `
    <p style="font-size:14px;line-height:1.6">Hello <b>${name}</b>,</p>
    <p style="font-size:14px;line-height:1.6">Aapke <b>${course || 'course'}</b> certificate is approved. You can download it now.</p>
    <table style="border-collapse:collapse;width:100%;margin:16px 0">
      ${row('Certificate No', `<b>${certNo}</b>`)}
      ${row('Course', course || '—')}
      ${row('Verify link', `<a href="${verifyUrl}" style="color:#ae5536">${verifyUrl}</a>`)}
    </table>
    <p style="margin-top:18px"><a href="${downloadUrl}" style="background:#ae5536;color:#fff8ef;padding:11px 20px;border-radius:8px;text-decoration:none;font-size:13px">Download PDF</a></p>`);
  return { subject, text, html };
}


/* ------------------------------------------------ application received */
function pendingEmail({ name, course, email }) {
  const subject = 'OSHEQ application received — pending review';
  const text = `Hello ${name},\n\nWe received your application for "${course || 'your course'}".\nIt is now with our team for review. You will get another email with your\npassword as soon as it is approved.\n\n— OSHEQ Certification`;
  const html = shell('Application received', `
    <p style="font-size:14px;line-height:1.6">Hello <b>${name}</b>,</p>
    <p style="font-size:14px;line-height:1.6">Your application for <b>${course || 'your course'}</b> has been received and is now <b>pending review</b>.</p>
    <p style="font-size:14px;line-height:1.6">As soon as it is approved you will receive another email at <b>${email}</b> with your password and the sign-in link.</p>`);
  return { subject, text, html };
}

/* ------------------------------------------------ transport */
async function send({ to, subject, text, html }) {
  const addr = cleanAddr(to);
  const entry = { to: addr, subject, text, html, at: new Date().toISOString() };
  if (!isEmail(addr)) {
    console.warn('[mail] skipped — not a real address:', JSON.stringify(to));
    outboxWrite({ ...entry, delivered: false, reason: 'invalid recipient' });
    return { delivered: false, error: 'invalid recipient', to: addr };
  }
  if (!configured()) {
    entry.delivered = false;
    entry.reason = 'SMTP not configured — written to data/mail-outbox.json';
    outboxWrite(entry);
    console.log('[mail] SMTP not configured, outbox entry saved for', to);
    return { delivered: false, outbox: true };
  }
  const nodemailer = require('nodemailer');
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  const info = await transport.sendMail({
    from: process.env.MAIL_FROM || 'OSHEQ Certification <no-reply@osheq.us>',
    to: addr,
    replyTo: process.env.REPLY_TO || undefined,
    subject, text, html,
  });
  entry.delivered = true;
  entry.messageId = info.messageId;
  entry.accepted = info.accepted || [];
  outboxWrite(entry);
  console.log('[mail] sent to', addr, '| id', info.messageId, '| accepted', (info.accepted || []).join(','));
  return { delivered: true, messageId: info.messageId, accepted: info.accepted, to: addr };
}

/** Fire-and-forget wrapper — mail failure must never break an approval. */
async function safeSend(args) {
  try { return await send(args); }
  catch (e) {
    console.error('[mail] send failed:', e.message);
    outboxWrite({ ...args, delivered: false, error: e.message, at: new Date().toISOString() });
    return { delivered: false, error: e.message };
  }
}

module.exports = { send, safeSend, configured, credentialsEmail, rejectedEmail, certificateReadyEmail, pendingEmail };
