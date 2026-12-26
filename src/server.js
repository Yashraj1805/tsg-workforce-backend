require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { db, DATA_DIR } = require('./db'); // initialise schema on boot
const gemini = require('./services/geminiClient');
const backupSvc = require('./services/backup');
const pkg = require('../package.json');

const app = express();
app.set('trust proxy', 1); // Railway/any reverse proxy: rate limits and logs see the real client IP
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      // The admin portal's site-location map (Leaflet, vendored locally - script-src/
      // style-src stay 'self') needs real street tiles - CARTO's free basemap tier (see
      // credentials.env), after tile.openstreetmap.org started blocking this app's direct
      // requests on 2026-11-21 (their usage policy doesn't allow production apps
      // hotlinking it) - everything else stays on helmet's secure same-origin defaults.
      'img-src': ["'self'", 'data:', 'https://basemaps.cartocdn.com'],
      // Same map's address search calls Nominatim (OpenStreetMap's free geocoder)
      // directly from the browser via fetch(), which CSP governs under connect-src.
      'connect-src': ["'self'", 'https://nominatim.openstreetmap.org'],
    },
  },
}));
// Everything here is Bearer-token auth (never cookies), so CORS isn't a CSRF vector -
// but an open `*` still lets any website's JS hit the public, unauthenticated endpoints
// (worker OTP request, vehicle lookup, etc.) directly from a visitor's browser. The
// admin portal is served from this same origin (/admin) so it needs no CORS at all; the
// Capacitor app and server-to-server calls (website backend, Setu, etc.) aren't browsers
// and are never subject to CORS either way. Default is "no cross-origin browser access"
// - set ALLOWED_ORIGINS (comma-separated) only if a browser-based caller on another
// origin genuinely needs it.
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
app.use(cors(allowedOrigins.length ? { origin: allowedOrigins } : { origin: false }));

// ---- Request log: one line per request with an id, so a worker's "it didn't work at
// 9:03" can be found. Bodies are never logged (they carry photos and ID numbers).
app.use((req, res, next) => {
  req.id = crypto.randomBytes(6).toString('hex');
  res.setHeader('X-Request-Id', req.id);
  const t0 = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    const who = req.user ? req.user.role : req.kiosk ? 'kiosk' : req.auth ? req.auth.role : '-';
    if (req.path !== '/health') console.log(`${req.id} ${req.method} ${req.originalUrl.split('?')[0]} ${res.statusCode} ${ms.toFixed(0)}ms ${who} ${req.ip}`);
  });
  next();
});

// ---- Body limits + rate limits. Login/OTP/pairing bodies are tiny; only image routes
// may carry megabytes. These small parsers run first so the 8 MB one never sees them.
const small = express.json({ limit: '16kb' });
const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 40, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many attempts from this network — try again in 15 minutes' } });
const otpLimit = rateLimit({ windowMs: 10 * 60 * 1000, limit: 12, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many OTP requests from this network — try again in 10 minutes' } });
const pairLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many pairing attempts — ask HR for a new code in 15 minutes' } });
app.use('/api/auth', small, authLimit);
app.use(['/api/auth/worker/otp/request', '/api/assisted/otp/request'], otpLimit);
app.use('/api/assisted/otp', small);
app.use('/api/kiosk/pair', small, pairLimit);
// Website vehicle lookup: tiny bodies, strict per-IP limit (each uncached call is billed).
const vehicleLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: Number(process.env.VEHICLE_LOOKUPS_PER_HOUR || 20), standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many lookups from this network - try again in an hour' } });
app.use('/api/public/vehicle', small, vehicleLimit);
// Punch submission and the AI assistant both trigger real OpenAI calls (cost per call)
// on top of being the security-critical path (face-match, geofence) — neither had any
// limit before. 30/15min is generous for a legitimate worker's retries (bad GPS, face
// didn't lock) but stops a scripted hammer; the assistant is a desk tool, not something
// anyone taps dozens of times a minute.
const punchLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many punch attempts from this network — wait a few minutes and try again' } });
app.use('/api/punches', (req, res, next) => (req.method === 'POST' ? punchLimit(req, res, next) : next())); // prefix match also covers /api/punches/offline
const assistantLimit = rateLimit({ windowMs: 10 * 60 * 1000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many AI assistant questions — wait a few minutes and try again' } });
app.use('/api/assistant', assistantLimit);
app.use(express.json({ limit: '8mb' })); // selfies/photos travel as base64 data URLs for now

// ---- Health: deep enough that a monitor notices a broken DB, a full disk or a missed
// backup, not just a process that answers.
app.get('/health', (req, res) => {
  const out = { ok: true, version: pkg.version, time: new Date().toISOString(), env: process.env.NODE_ENV || 'development' };
  try { db.prepare('SELECT 1').get(); out.db = 'ok'; } catch (e) { out.ok = false; out.db = e.message; }
  try {
    const s = fs.statfsSync(DATA_DIR);
    out.diskFreeMb = Math.round(s.bavail * s.bsize / 1048576);
    if (out.diskFreeMb < 500) out.ok = false;
  } catch (e) { /* statfs unsupported */ }
  try { out.dbMb = Math.round(fs.statSync(require('node:path').join(DATA_DIR, 'tsg_workforce.sqlite')).size / 1048576); } catch (e) { /* ignore */ }
  out.lastBackupDay = backupSvc.lastBackupDay();
  out.openai = gemini.isConfigured();
  out.devBypass = process.env.NODE_ENV !== 'production' && process.env.DEV_BYPASS === '1';
  res.status(out.ok ? 200 : 503).json(out);
});

// ---- Admin Portal (HR / Finance / MIS / managers / System Admin): a plain static site,
// not the Capacitor phone app — those roles are mostly laptop users, so they sign in here
// (same /api/auth/hr/login the HR screens in the phone app already used) instead of on a
// phone app built for workers. See admin/app.js.
const ADMIN_DIR = path.join(__dirname, '../admin');
// manpower.thesachdevgroup.com's only job is this portal, so the bare domain should land
// people on it rather than the API's JSON 404.
app.get('/', (req, res) => res.redirect('/admin/'));
app.use('/admin', express.static(ADMIN_DIR));
app.get(/^\/admin\/.*/, (req, res) => res.sendFile(path.join(ADMIN_DIR, 'index.html')));

// Worker PWA: the exact same Capacitor web bundle as the phone app (synced in by
// scripts/sync-worker-web.js from tsg-workforce-pilot/www), served so an iPhone can use
// it straight from Safari - "Add to Home Screen" - with no App Store, code signing, or
// Mac involved (Harpreet, 2026-12-01: no budget for iOS signing/devices). Same-origin,
// so it needs no CORS either.
// Its UI is built on inline onclick="..." attributes throughout (fine inside the native
// app, which loads from a capacitor:// origin with no HTTP response headers at all - only
// the page's own <meta> CSP applies there). Served over plain HTTP here, the global
// helmet() above also sends a Content-Security-Policy *header*, and a page under two CSPs
// (header + meta) is held to their intersection - helmet's secure default blocks inline
// handlers via script-src-attr 'none' regardless of what the meta tag allows, breaking
// every onclick in the app. This override replaces that header, for this path only, with
// the same policy the page's own <meta> tag already declares (www/index.html) - matching
// the native app's effective security posture instead of weakening the rest of the site.
const WORKER_WEB_DIR = path.join(__dirname, '../worker-web');
const workerCsp = helmet({
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      'script-src': ["'self'", "'unsafe-inline'"],
      'script-src-attr': ["'self'", "'unsafe-inline'"],
      'style-src': ["'self'", "'unsafe-inline'"],
      'img-src': ["'self'", 'data:', 'blob:', 'https://basemaps.cartocdn.com'],
      'media-src': ["'self'", 'blob:', 'data:'],
      'connect-src': ['*'],
    },
  },
});
app.use('/worker', workerCsp, express.static(WORKER_WEB_DIR));
app.get(/^\/worker\/.*/, workerCsp, (req, res) => res.sendFile(path.join(WORKER_WEB_DIR, 'index.html')));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/workers', require('./routes/workers'));
app.use('/api/kyc', require('./routes/kyc'));
app.use('/api/punches', require('./routes/punches'));
app.use('/api', require('./routes/masters')); // /api/vendors, /api/locations
app.use('/api/regularisations', require('./routes/regularisations'));
app.use('/api/audit', require('./routes/audit'));
app.use('/api/admin-users', require('./routes/users'));
app.use('/api/reports', require('./routes/reports'));
app.use('/api/assisted', require('./routes/assisted'));
app.use('/api/email-reports', require('./routes/emailReports'));
app.use('/api', require('./routes/kiosk')); // /api/kiosks (admin), /api/kiosk/* (gate tablet)
app.use('/api/system', require('./routes/system'));
app.use('/api/worker-requests', require('./routes/workerRequests'));
app.use('/api/assistant', require('./routes/assistant'));
app.use('/api/public', require('./routes/vehicle')); // website: /api/public/vehicle (Meon Vahan RC lookup)
app.use('/api/app/ota', require('./routes/appOta')); // self-hosted OTA updates for the Capacitor app's web bundle

app.use((req, res) => res.status(404).json({ error: 'Not found' }));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(`${req.id || '-'} ${req.method} ${req.path} 500:`, err);
  const msg = err.type === 'entity.too.large' ? 'Upload too large — retake the photo (the app should send a smaller one)'
    : err.type === 'entity.parse.failed' ? 'Malformed request body'
    : status >= 500 ? 'Internal server error' : (err.message || 'Request failed');
  res.status(status).json({ error: msg, requestId: req.id });
});

process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e));
process.on('uncaughtException', (e) => { console.error('[uncaughtException]', e); process.exit(1); });

const PORT = process.env.PORT || 4000;
const server = app.listen(PORT, () => console.log(`TSG Workforce backend ${pkg.version} listening on http://localhost:${PORT} (${process.env.NODE_ENV || 'development'}${process.env.DEV_BYPASS === '1' ? ', DEV_BYPASS on' : ''})`));
if (process.env.NODE_ENV === 'production' && process.env.DEV_BYPASS === '1') console.warn('[config] DEV_BYPASS is ignored in production');
if (process.env.NODE_ENV === 'production' && !process.env.WHATSAPP_ACCESS_TOKEN && !process.env.SMS_WEBHOOK_URL) console.warn('[config] production with no WhatsApp/SMS gateway — no worker can receive an OTP');
if (process.env.SKIP_WORKER_OTP === '1') console.warn('[config] SKIP_WORKER_OTP is on — worker login skips phone-ownership verification (temporary, until the OTP gateway is configured)');
require('./services/emailReports').startScheduler(); // R15 automatic emails
backupSvc.startBackupScheduler(); // BRD 9 daily backup (+ nightly data retention)

// Graceful stop on deploy: finish in-flight requests, flush the WAL, exit.
function shutdown(sig) {
  console.log(`[${sig}] shutting down`);
  server.close(() => { try { db.close(); } catch (e) { /* already closed */ } process.exit(0); });
  setTimeout(() => process.exit(0), 8000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
