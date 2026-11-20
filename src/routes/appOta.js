// Self-hosted OTA updates for the worker/HR Capacitor app (www/* bundled with
// @capgo/capacitor-updater). Every small JS/HTML/CSS fix used to need a fresh APK built
// and reinstalled on every phone (Harpreet, 2026-11-20: "har update pr rebuild karna pad
// raha... har bar sabhi ko app hi deta rahuga?"). Now the native shell (camera/GPS/
// offline punch, all native code) ships once; this just serves the web bundle it loads,
// so a new release only needs `node scripts/release-ota.js` — no reinstall, no app store.
//
// Deliberately NOT using Capgo's own cloud/protocol (getLatest, channels, delta
// manifests) — that needs matching their exact wire format with no visibility into
// mismatches from here. This is a minimal, fully-custom version-check the app's own
// native.js drives by calling CapacitorUpdater.download()/next() directly.
const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { addAudit } = require('../db');
const { requirePermission } = require('../middleware/auth');
const { DATA_DIR } = require('../db');

const router = express.Router();
const OTA_DIR = path.join(DATA_DIR, 'ota');
const LATEST_PATH = path.join(OTA_DIR, 'latest.json');
const KEEP_VERSIONS = 5;
const VERSION_RE = /^[A-Za-z0-9._-]{1,64}$/;

function ensureDir() { fs.mkdirSync(OTA_DIR, { recursive: true }); }

function readLatest() {
  try { return JSON.parse(fs.readFileSync(LATEST_PATH, 'utf8')); } catch (e) { return null; }
}

// Public: the app checks this on every launch/foreground, before any login exists for a
// fresh install, so it can't require a bearer token. Only ever reveals a version string
// and a URL to the same zip anyone could get from the APK itself — no worker data.
router.get('/latest', (req, res) => {
  const latest = readLatest();
  if (!latest) return res.json({ version: null });
  const base = `${req.protocol}://${req.get('host')}`;
  res.json({ version: latest.version, checksum: latest.checksum, publishedAt: latest.publishedAt, url: `${base}/api/app/ota/bundle/${encodeURIComponent(latest.version)}.zip` });
});

router.get('/bundle/:file', (req, res) => {
  const m = /^([A-Za-z0-9._-]{1,64})\.zip$/.exec(req.params.file || '');
  if (!m || !VERSION_RE.test(m[1])) return res.status(400).json({ error: 'Invalid bundle name' });
  const filePath = path.join(OTA_DIR, `${m[1]}.zip`);
  if (!filePath.startsWith(OTA_DIR) || !fs.existsSync(filePath)) return res.status(404).json({ error: 'Bundle not found' });
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); // version is in the filename, content never changes under it
  res.sendFile(filePath);
});

// System Admin only — a release action, not worker data (see rbac.js). Body is the raw
// bundle zip; ?version=<tag> names it. The checksum is always computed here from the
// bytes actually written, never trusted from the client.
router.post('/publish', requirePermission('app.ota_publish'), express.raw({ type: '*/*', limit: '30mb' }), (req, res) => {
  const version = String(req.query.version || '').trim();
  if (!VERSION_RE.test(version)) return res.status(400).json({ error: 'version must match ' + VERSION_RE });
  if (!Buffer.isBuffer(req.body) || req.body.length < 100) return res.status(400).json({ error: 'Request body must be the bundle zip (application/zip)' });
  // A zip starts with "PK" (0x50 0x4B) — catches an accidental non-zip upload early.
  if (req.body[0] !== 0x50 || req.body[1] !== 0x4b) return res.status(400).json({ error: 'Body does not look like a zip file' });

  ensureDir();
  const filePath = path.join(OTA_DIR, `${version}.zip`);
  fs.writeFileSync(filePath, req.body);
  const checksum = crypto.createHash('sha256').update(req.body).digest('hex');
  const latest = { version, checksum, publishedAt: Date.now(), publishedBy: req.user.email };
  fs.writeFileSync(LATEST_PATH, JSON.stringify(latest, null, 2));

  // Prune old bundles, keeping the current + last KEEP_VERSIONS-1 (newest mtime first).
  const files = fs.readdirSync(OTA_DIR).filter(f => f.endsWith('.zip')).map(f => ({ f, t: fs.statSync(path.join(OTA_DIR, f)).mtimeMs })).sort((a, b) => b.t - a.t);
  for (const { f } of files.slice(KEEP_VERSIONS)) { try { fs.unlinkSync(path.join(OTA_DIR, f)); } catch (e) { /* ignore */ } }

  addAudit(req.user.email, 'app_ota_publish', `Published OTA bundle ${version} (${req.body.length} bytes, sha256 ${checksum.slice(0, 12)}…)`);
  res.json({ ok: true, version, checksum, size: req.body.length });
});

module.exports = router;
