const express = require('express');
const crypto = require('node:crypto');
const { db, addAudit } = require('../db');
const { requireAuth, requirePermission, requireAnyPermission } = require('../middleware/auth');
const { endSession } = require('../services/sessions');
const { workerScopeSql, ROLE_SCOPE } = require('../rbac');
const time = require('../services/time');
const { namesMatch } = require('../services/nameMatch');
const { checkDocument, checkFace, checkRegistrationPhoto } = require('../services/identityChecks');
const { haversineMeters } = require('../services/geo');
const { EDUCATION, EXPERIENCE, CONSENT } = require('../registrationOptions');
const { notifyWorker } = require('../services/notify');
const gemini = require('../services/geminiClient');
const { can } = require('../rbac');
const { checkImages } = require('../services/images');
const { makeThumb } = require('../services/thumbs');
const ExcelJS = require('exceljs');
const reports = require('../services/reports');

// ---- What leaves the server about a worker, by who is asking (data minimisation).
// Lists: the 192 px thumbnail stands in for the photo, identity-document images and the
// Aadhaar key never go out, PAN is masked. Detail: full photo; the PAN card / passbook
// images and full PAN only for roles that approve registrations (they review them).
const KYC_IMAGE_COLS = ['pan_photo_data_url', 'bank_passbook_data_url', 'reference_photo_url'];
const SECRET_COLS = ['aadhaar_qr_signature', 'aadhaar_key', 'device_id'];
const maskPan = (p) => (p && /^[A-Z]{5}\d{4}[A-Z]$/i.test(p)) ? p.slice(0, 2) + 'XXX' + 'XXXX' + p.slice(-1) : p ? 'XXXXXXXXXX' : p;
function publicWorker(w, user, { detail = false } = {}) {
  if (!w) return w;
  const o = { ...w };
  // Either approval stage gets the full detail view (PAN image/number, KYC docs) - Admin
  // department needs to see these to confirm identity just as much as Central HR does.
  const approver = user && (can(user.role, 'workers.approve') || can(user.role, 'workers.first_approve'));
  for (const c of SECRET_COLS) delete o[c];
  if (!detail) { o.photo_data_url = (w.photo_thumb && w.photo_thumb !== 'none') ? w.photo_thumb : w.photo_data_url; for (const c of KYC_IMAGE_COLS) delete o[c]; }
  else if (!approver) for (const c of KYC_IMAGE_COLS) delete o[c];
  delete o.photo_thumb;
  if (!approver) o.pan_number = maskPan(o.pan_number);
  return o;
}

const router = express.Router();

function getWorker(id) { return db.prepare('SELECT * FROM workers WHERE id = ?').get(id); }

// ---- Worker: view / edit own profile ----
router.get('/me', requireAuth('worker'), (req, res) => {
  const w = getWorker(req.auth.sub);
  if (!w) return res.status(404).json({ error: 'Worker not found' });
  // Include the assigned location's coordinates/radius so the app can show a
  // pre-punch GPS/geofence check without needing a separate HR-only endpoint.
  const location = w.location_id ? db.prepare('SELECT id, name, brand, lat, lng, radius, accuracy_limit, weekly_off FROM locations WHERE id = ?').get(w.location_id) : null;
  const vendor = w.vendor_id ? db.prepare('SELECT id, name, phone FROM vendors WHERE id = ?').get(w.vendor_id) : null;
  // BRD §11 screen 10: "Missed punch — worker cannot edit. Button calls Team Lead."
  const siteHr = w.location_id ? db.prepare("SELECT name, phone FROM hr_users WHERE role = 'site_hr' AND status = 'active' AND location_id = ? AND phone IS NOT NULL ORDER BY created_at LIMIT 1").get(w.location_id) : null;
  res.json({ ...w, location, vendor, siteHr: siteHr || null });
});

router.put('/me', requireAuth('worker'), async (req, res) => {
  const w = getWorker(req.auth.sub);
  if (!w) return res.status(404).json({ error: 'Worker not found' });
  if (w.status === 'approved') return res.status(400).json({ error: 'Approved profile cannot be self-edited — contact HR' });

  // location_id is NOT editable here: BRD §10 screen 9 "Site is set by GPS" — see
  // POST /me/site-from-gps (or the Team Lead's site, for assisted registration).
  // designation follows job_id (screen 8: one choice from the admin's job list).
  const fields = ['name', 'father_name', 'dob', 'gender', 'address', 'emergency_contact',
    'vendor_id', 'vendor_code', 'job_id', 'doj', 'qualification', 'experience', 'photo_data_url', 'bank_passbook_data_url'];
  const body = req.body || {};
  const updates = fields.filter(f => body[toCamel(f)] !== undefined);
  const extra = {}; // derived columns written alongside

  // vendor_id is a foreign key — an empty string from an empty <select> isn't a valid
  // reference and must not reach the database as one. Treat '' as "not set yet" (null),
  // and if a real id is given, confirm it exists so a bad reference fails clearly.
  if (updates.includes('vendor_id')) {
    const val = body.vendorId || null;
    const vendor = val && db.prepare('SELECT * FROM vendors WHERE id = ?').get(val);
    if (val && !vendor) {
      return res.status(400).json({ error: 'Selected vendor does not exist — ask HR to add it first' });
    }
    // R01: no new registrations under a vendor that's deactivated or out of contract.
    const today = time.today();
    if (vendor && vendor.id !== w.vendor_id && (vendor.status !== 'active' || (vendor.contract_end && vendor.contract_end < today) || (vendor.contract_start && vendor.contract_start > today))) {
      return res.status(400).json({ error: `${vendor.name} has no active contract — choose another vendor or ask HR` });
    }
    body.vendorId = val;
  }
  if (updates.includes('job_id')) {
    const job = body.jobId && db.prepare('SELECT * FROM jobs WHERE id = ? AND active = 1').get(body.jobId);
    if (body.jobId && !job) return res.status(400).json({ error: 'Pick a job from the list' });
    body.jobId = job ? job.id : null;
    extra.designation = job ? job.name : null;
  }
  if (updates.includes('qualification') && body.qualification && !EDUCATION.some(e => e.id === body.qualification)) {
    return res.status(400).json({ error: 'Pick education from the list' });
  }
  if (updates.includes('experience') && body.experience && !EXPERIENCE.some(e => e.id === body.experience)) {
    return res.status(400).json({ error: 'Pick experience from the list' });
  }
  if (updates.includes('emergency_contact') && body.emergencyContact && !/^\d{10}$/.test(body.emergencyContact)) {
    return res.status(400).json({ error: 'Emergency contact must be a 10-digit mobile number' });
  }
  // Screen 5: "Live check, one face only." A photo of a photo/screen, no face, or a group
  // photo is refused; if the check can't run (no OpenAI key / outage) the photo is kept
  // and the note tells HR it wasn't checked.
  const badImg = checkImages(body, { photoDataUrl: 'photo', bankPassbookDataUrl: 'document' });
  if (badImg) return res.status(badImg.status).json({ error: badImg.error });
  if (updates.includes('photo_data_url') && body.photoDataUrl) {
    const check = await checkRegistrationPhoto(body.photoDataUrl);
    if (!check.ok) return res.status(422).json({ error: check.error, photoCheck: true });
    extra.photo_check_note = check.note;
    extra.photo_thumb = (await makeThumb(body.photoDataUrl)) || 'none';
  }

  const cols = [...updates, ...Object.keys(extra)];
  if (cols.length) {
    const values = [...updates.map(f => body[toCamel(f)]), ...Object.values(extra)];
    db.prepare(`UPDATE workers SET ${cols.map(f => `${f} = ?`).join(', ')} WHERE id = ?`).run(...values, w.id);
  }
  res.json(getWorker(w.id));
});

// BRD §10 screen 9: "Site is set by GPS". The phone sends its position; the server picks
// the TSG site whose geofence contains it (same distance + accuracy rules as punching),
// so a worker can only be registered at a site they're actually standing at.
router.post('/me/site-from-gps', requireAuth('worker'), (req, res) => {
  const w = getWorker(req.auth.sub);
  if (!w) return res.status(404).json({ error: 'Worker not found' });
  if (w.status === 'approved') return res.status(400).json({ error: 'Approved profile cannot be self-edited — contact HR' });
  if (req.auth.assistedBy) return res.status(400).json({ error: 'Registered by Team Lead — the site is the Team Lead\'s own location' });
  const { lat, lng, accuracy } = req.body || {};
  if (typeof lat !== 'number' || typeof lng !== 'number') return res.status(400).json({ error: 'lat/lng are required' });
  const inside = db.prepare('SELECT * FROM locations').all()
    .map(l => ({ ...l, distanceM: Math.round(haversineMeters(lat, lng, l.lat, l.lng)) }))
    .filter(l => l.distanceM <= l.radius)
    .sort((a, b) => a.distanceM - b.distanceM);
  if (!inside.length) return res.status(422).json({ error: 'You are not at a TSG site — register while you are at your work site' });
  const site = inside[0];
  if (accuracy != null && accuracy > site.accuracy_limit) {
    return res.status(422).json({ error: `GPS accuracy too low (${Math.round(accuracy)} m) — move to an open area and try again` });
  }
  db.prepare('UPDATE workers SET location_id = ? WHERE id = ?').run(site.id, w.id);
  res.json({ location: { id: site.id, name: site.name, brand: site.brand, distanceM: site.distanceM }, worker: getWorker(w.id) });
});

// BRD §10 screen 4: consent saved with date, time and version.
router.post('/me/consent', requireAuth('worker'), (req, res) => {
  const { version, language } = req.body || {};
  if (version !== CONSENT.version) return res.status(400).json({ error: 'The consent text has changed — please read it again', currentVersion: CONSENT.version });
  const now = Date.now();
  db.prepare('INSERT INTO consents (id, worker_id, version, language, accepted_at, device_id, assisted_by) VALUES (?,?,?,?,?,?,?)')
    .run(crypto.randomUUID(), req.auth.sub, version, language || null, now, (req.body || {}).deviceId || null, req.auth.assistedByEmail || null);
  db.prepare('UPDATE workers SET consent_version = ?, consent_at = ? WHERE id = ?').run(version, now, req.auth.sub);
  addAudit(req.auth.mobile, 'consent_given', `Consent ${version} (${language || '?'})${req.auth.assistedByEmail ? `, with Team Lead ${req.auth.assistedByEmail}` : ''}`);
  res.json(getWorker(req.auth.sub));
});

function toCamel(snake) { return snake.replace(/_([a-z])/g, (_, c) => c.toUpperCase()); }

router.post('/me/submit', requireAuth('worker'), async (req, res) => {
  const w = getWorker(req.auth.sub);
  if (!w) return res.status(404).json({ error: 'Worker not found' });
  // PAN has no automated standalone check (Harpreet, 2026-11-28: "setu hata do" — see
  // kycProvider.js) unless DigiLocker's own name match already verified it (routes/kyc.js).
  // A captured number is still required so HR has a photographed card to review; the hard
  // pan_verified gate moves to /approve below, after HR has looked at it.
  if (!w.aadhaar_verified) {
    return res.status(400).json({ error: 'Aadhaar must be verified before submitting for HR approval' });
  }
  if (!w.pan_number) {
    return res.status(400).json({ error: 'PAN must be captured (photo or typed) before submitting for HR approval' });
  }
  // R05, re-checked at submit: the profile name can still be edited after KYC, so the
  // match done at verification time alone isn't enough.
  for (const [doc, docName] of [['Aadhaar', w.aadhaar_name], ['PAN', w.pan_name]]) {
    if (w.name && docName && !namesMatch(w.name, docName)) {
      return res.status(400).json({ error: `Your name "${w.name}" does not match the name on your ${doc} ("${docName}") — correct it before submitting (R05)` });
    }
  }
  // BRD §10 screen 7: "Name must match Aadhaar" — PAN against Aadhaar directly, not only
  // each against the typed name.
  if (w.aadhaar_name && w.pan_name && !namesMatch(w.aadhaar_name, w.pan_name)) {
    return res.status(400).json({ error: `PAN name "${w.pan_name}" does not match Aadhaar name "${w.aadhaar_name}" (R05)` });
  }
  if (!w.name || !w.location_id || !w.vendor_id) {
    return res.status(400).json({ error: 'Complete your profile (name, vendor, site) before submitting' });
  }
  if (!w.job_id) return res.status(400).json({ error: 'Choose your job before submitting' });
  if (!w.photo_data_url) return res.status(400).json({ error: 'No photo on file yet — complete Aadhaar verification through DigiLocker first, that\'s where the photo comes from' });
  if (w.consent_version !== CONSENT.version) return res.status(400).json({ error: 'Read and accept the consent before submitting', consentVersion: CONSENT.version });
  // R06 / blacklist, re-checked at submit: documents may have been registered by
  // someone else since they were verified, and the face can only be checked now that
  // the registration photo is final.
  for (const [field, value] of [['aadhaar_key', w.aadhaar_key], ['pan_number', w.pan_number]]) {
    const hit = checkDocument(field, value, w.id);
    if (hit) return refuseSubmit(res, w, hit);
  }
  const face = await checkFace(w);
  db.prepare('UPDATE workers SET face_check_note = ?, face_check_status = ? WHERE id = ?').run(face.note, face.verdict, w.id);
  if (!face.ok) return refuseSubmit(res, w, { ...face, audit: face.note });

  // Two-step approval (Harpreet, 2026-11-13): Admin department's first check comes
  // before Central HR's final approval - see rbac.js.
  db.prepare("UPDATE workers SET status = 'pending_admin' WHERE id = ?").run(w.id);
  addAudit(w.mobile, 'submit_registration', `Worker ${w.name} submitted for admin department's first check (${face.note})`);
  res.json(getWorker(w.id));
});

function refuseSubmit(res, w, hit) {
  addAudit(w.mobile, hit.kind === 'blacklisted' ? 'blacklist_hit' : 'duplicate_blocked', hit.audit);
  return res.status(hit.status).json({ error: hit.error, blocked: hit.kind });
}

// ---- Team lead / HR: create a worker's login directly (no worker-present OTP step —
// that's what workers.register_assisted is for). Name, mobile, vendor, site and job are
// filled in now; the worker still has to log in themselves, clear KYC (Aadhaar + PAN) and
// be approved before they can punch in — this only replaces the blank self-registration
// form with one that already knows who they are.
router.post('/', requirePermission('workers.create_direct'), (req, res) => {
  const { mobile, name, jobId, vendorId, locationId } = req.body || {};
  if (!/^\d{10}$/.test(mobile || '')) return res.status(400).json({ error: 'Valid 10-digit mobile number required' });
  if (!(name || '').trim()) return res.status(400).json({ error: 'Name is required' });

  const existing = db.prepare('SELECT status, blacklisted FROM workers WHERE mobile = ?').get(mobile);
  if (existing && existing.blacklisted) return res.status(403).json({ error: 'This mobile belongs to a blacklisted worker and cannot be added again' });
  if (existing) return res.status(409).json({ error: `This mobile is already registered (status: ${existing.status})` });

  const scope = ROLE_SCOPE[req.user.role];
  let location_id = null;
  if (scope === 'location') {
    if (!req.user.location_id) return res.status(400).json({ error: 'Your account has no site assigned — ask a System Admin to set your location first' });
    location_id = req.user.location_id;
  } else if (locationId) {
    if (!db.prepare('SELECT 1 FROM locations WHERE id = ?').get(locationId)) return res.status(400).json({ error: 'Selected site does not exist' });
    location_id = locationId;
  }

  let job_id = null, designation = null;
  if (jobId) {
    const job = db.prepare('SELECT * FROM jobs WHERE id = ? AND active = 1').get(jobId);
    if (!job) return res.status(400).json({ error: 'Pick a job from the list' });
    job_id = job.id; designation = job.name;
  }

  let vendor_id = null;
  if (vendorId) {
    const vendor = db.prepare('SELECT * FROM vendors WHERE id = ?').get(vendorId);
    if (!vendor) return res.status(400).json({ error: 'Selected vendor does not exist' });
    const today = time.today();
    if (vendor.status !== 'active' || (vendor.contract_end && vendor.contract_end < today) || (vendor.contract_start && vendor.contract_start > today)) {
      return res.status(400).json({ error: `${vendor.name} has no active contract — choose another vendor or ask a System Admin` });
    }
    vendor_id = vendor.id;
  }

  const id = crypto.randomUUID();
  db.prepare(`INSERT INTO workers (id, mobile, name, job_id, designation, vendor_id, location_id, status, kyc_status, registered_by, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run(id, mobile, name.trim(), job_id, designation, vendor_id, location_id, 'draft', 'pending', req.auth.email, Date.now());
  addAudit(req.auth.email, 'worker_direct_create', `${name.trim()} (${mobile}) added directly by ${req.user.role}${vendor_id ? `, vendor ${vendorId}` : ''}${location_id ? `, site ${location_id}` : ''}`);
  res.status(201).json(publicWorker(getWorker(id), req.user, { detail: true }));
});

// ---- Bulk import (Excel) — the bulk version of the direct-add above: HR fills a
// spreadsheet with many workers' basic details (name, mobile, vendor, site, job), each
// still only reaches 'draft' status and still has to clear Aadhaar+PAN themselves on
// their own phone — this only saves the one-by-one retyping, never the KYC step.
// Two-step (preview, then commit) so HR sees exactly what will be created — which rows
// are new, which mobiles already exist, which names/sites don't match anything — before
// anything is written.
router.get('/bulk-import/template.xlsx', requirePermission('workers.bulk_import'), async (req, res) => {
  const buf = await reports.toXlsx([{
    name: 'Workers',
    columns: [
      { header: 'Name', key: 'name', width: 24 },
      { header: 'Mobile', key: 'mobile', width: 14 },
      { header: 'Vendor', key: 'vendor', width: 24 },
      { header: 'Site', key: 'site', width: 24 },
      { header: 'Job / Department', key: 'job', width: 22 },
      { header: 'Date of Joining', key: 'doj', width: 16 },
      { header: 'Qualification', key: 'qualification', width: 20 },
      { header: 'Experience', key: 'experience', width: 18 },
      { header: 'Emergency Contact', key: 'emergencyContact', width: 18 },
      { header: 'Vendor Code', key: 'vendorCode', width: 14 },
      { header: 'Aadhaar Last 4 Digits', key: 'aadhaarLast4', width: 20 },
    ],
    rows: [
      { name: 'Ramesh Kumar (example — delete this row)', mobile: '9876543210', vendor: 'Exact vendor name, as in Vendors / Sites / Jobs', site: 'Exact site name, as in Vendors / Sites / Jobs', job: 'Exact job name, as in Vendors / Sites / Jobs', doj: '2026-11-01', qualification: EDUCATION.map(e => e.en).join(' / '), experience: EXPERIENCE.map(e => e.en).join(' / '), emergencyContact: '9876500000', vendorCode: 'optional', aadhaarLast4: 'optional, last 4 digits only — never the full number' },
    ],
  }]);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="worker-bulk-import-template.xlsx"');
  res.send(buf);
});

async function parseBulkExcel(fileBase64) {
  const buf = Buffer.from(fileBase64, 'base64');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const sheet = wb.worksheets[0];
  if (!sheet) throw new Error('No sheet found in the file');
  const rows = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return; // header row
    const cell = (c) => { const v = row.getCell(c).value; return v == null ? '' : v; };
    const str = (c) => { const v = cell(c); return v instanceof Date ? v : String(v).trim(); };
    const name = str(1), mobile = str(2), vendor = str(3), location = str(4), job = str(5),
      doj = str(6), qualification = str(7), experience = str(8), emergencyContact = str(9), vendorCode = str(10), aadhaarLast4 = str(11);
    if (!name && !mobile && !vendor && !location && !job) return; // fully blank row
    rows.push({ rowNumber, name, mobile, vendor, location, job, doj, qualification, experience, emergencyContact, vendorCode, aadhaarLast4 });
  });
  return rows;
}

// Matches free-typed Excel text against a registrationOptions list by id ("graduate") or
// its friendly label ("Graduate or above") - HR fills what reads naturally, not the code.
function matchOption(list, raw) {
  if (!raw) return { value: null, error: null };
  const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '');
  const n = norm(raw);
  const hit = list.find(o => norm(o.id) === n || norm(o.en) === n || norm(o.hi) === n);
  return hit ? { value: hit.id, error: null } : { value: null, error: `"${raw}" not recognised — use one of: ${list.map(o => o.en).join(', ')}` };
}
function parseDojCell(raw) {
  if (!raw) return { value: null, error: null };
  if (raw instanceof Date) return { value: raw.toISOString().slice(0, 10), error: null };
  const s = String(raw).trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return { value: `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`, error: null };
  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (m) return { value: `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`, error: null }; // DD/MM/YYYY
  return { value: null, error: `Date of joining "${s}" not recognised — use YYYY-MM-DD` };
}

router.post('/bulk-import/preview', requirePermission('workers.bulk_import'), async (req, res) => {
  const { fileBase64 } = req.body || {};
  if (!fileBase64) return res.status(400).json({ error: 'fileBase64 is required' });
  let rawRows;
  try { rawRows = await parseBulkExcel(fileBase64); }
  catch (e) { return res.status(400).json({ error: `Could not read that file — use the template (.xlsx) and don't change the header row (${e.message})` }); }
  if (!rawRows.length) return res.status(400).json({ error: 'No data rows found — fill at least one row below the header' });
  if (rawRows.length > 500) return res.status(400).json({ error: 'At most 500 rows at a time' });

  const byName = (list) => { const m = new Map(); list.forEach(x => m.set(x.name.toLowerCase(), x)); return m; };
  const vMap = byName(db.prepare('SELECT id, name FROM vendors').all());
  const lMap = byName(db.prepare('SELECT id, name FROM locations').all());
  const jMap = byName(db.prepare('SELECT id, name FROM jobs WHERE active = 1').all());

  const seenMobiles = new Set();
  const rows = rawRows.map(r => {
    const errors = [];
    const name = String(r.name || '');
    const mobile = String(r.mobile || '');
    if (!name) errors.push('Name is missing');
    if (!/^\d{10}$/.test(mobile)) errors.push('Mobile must be a 10-digit number');
    let vendorId = null, locationId = null, jobId = null;
    if (r.vendor) { const v = vMap.get(String(r.vendor).toLowerCase()); if (!v) errors.push(`Vendor "${r.vendor}" not found — add it in Vendors / Sites / Jobs first`); else vendorId = v.id; }
    if (r.location) { const l = lMap.get(String(r.location).toLowerCase()); if (!l) errors.push(`Site "${r.location}" not found — a new site needs GPS set up in Vendors / Sites / Jobs first, it can't be created from a name alone`); else locationId = l.id; }
    if (r.job) { const j = jMap.get(String(r.job).toLowerCase()); if (!j) errors.push(`Job "${r.job}" not found — add it in Vendors / Sites / Jobs first`); else jobId = j.id; }
    const doj = parseDojCell(r.doj); if (doj.error) errors.push(doj.error);
    const qualification = matchOption(EDUCATION, r.qualification); if (qualification.error) errors.push(qualification.error);
    const experience = matchOption(EXPERIENCE, r.experience); if (experience.error) errors.push(experience.error);
    const emergencyContact = String(r.emergencyContact || '');
    if (emergencyContact && !/^\d{10}$/.test(emergencyContact)) errors.push('Emergency contact must be a 10-digit number');
    const vendorCode = String(r.vendorCode || '') || null;
    const aadhaarLast4 = String(r.aadhaarLast4 || '');
    if (aadhaarLast4 && !/^\d{4}$/.test(aadhaarLast4)) errors.push('Aadhaar last-4 must be exactly 4 digits (never the full number)');
    let status = 'ok';
    if (/^\d{10}$/.test(mobile)) {
      const existing = db.prepare('SELECT status, blacklisted FROM workers WHERE mobile = ?').get(mobile);
      if (existing) { status = 'duplicate'; errors.push(existing.blacklisted ? 'This mobile is blacklisted' : `Already registered (status: ${existing.status})`); }
      else if (seenMobiles.has(mobile)) { status = 'error'; errors.push('Duplicate mobile within this file'); }
      seenMobiles.add(mobile);
    }
    if (errors.length && status === 'ok') status = 'error';
    return {
      rowNumber: r.rowNumber, name, mobile, vendor: r.vendor, location: r.location, job: r.job, vendorId, locationId, jobId,
      doj: doj.value, qualification: qualification.value, experience: experience.value,
      emergencyContact: emergencyContact || null, vendorCode, aadhaarLast4: aadhaarLast4 || null,
      status, errors,
    };
  });
  res.json({ rows, counts: { total: rows.length, ok: rows.filter(r => r.status === 'ok').length, duplicate: rows.filter(r => r.status === 'duplicate').length, error: rows.filter(r => r.status === 'error').length } });
});

router.post('/bulk-import/commit', requirePermission('workers.bulk_import'), (req, res) => {
  const rows = (req.body || {}).rows;
  if (!Array.isArray(rows) || !rows.length) return res.status(400).json({ error: 'rows is required' });
  if (rows.length > 500) return res.status(400).json({ error: 'At most 500 rows at a time' });
  const scope = ROLE_SCOPE[req.user.role];
  let created = 0;
  const failures = [];
  for (const r of rows) {
    try {
      if (!/^\d{10}$/.test(r.mobile || '')) throw new Error('Invalid mobile');
      if (!(r.name || '').trim()) throw new Error('Name is required');
      if (db.prepare('SELECT 1 FROM workers WHERE mobile = ?').get(r.mobile)) throw new Error('Already registered');
      const location_id = scope === 'location' ? (req.user.location_id || null) : (r.locationId || null);
      let job_id = null, designation = null;
      if (r.jobId) { const job = db.prepare('SELECT * FROM jobs WHERE id = ? AND active = 1').get(r.jobId); if (job) { job_id = job.id; designation = job.name; } }
      const vendor_id = r.vendorId && db.prepare('SELECT 1 FROM vendors WHERE id = ?').get(r.vendorId) ? r.vendorId : null;
      const id = crypto.randomUUID();
      db.prepare(`INSERT INTO workers (id, mobile, name, job_id, designation, vendor_id, location_id, status, kyc_status, registered_by, created_at,
          doj, qualification, experience, emergency_contact, vendor_code, expected_aadhaar_last4)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id, r.mobile, r.name.trim(), job_id, designation, vendor_id, location_id, 'draft', 'pending', req.auth.email, Date.now(),
          r.doj || null, r.qualification || null, r.experience || null, r.emergencyContact || null, r.vendorCode || null, r.aadhaarLast4 || null);
      created++;
    } catch (e) { failures.push({ rowNumber: r.rowNumber, name: r.name, mobile: r.mobile, error: e.message }); }
  }
  addAudit(req.auth.email, 'worker_bulk_import', `${created} worker(s) added via bulk Excel import${failures.length ? `, ${failures.length} failed` : ''}`);
  res.json({ created, failures });
});

// ---- HR: review and manage workers ----
// ---- Gate check (proposal: "No HR approval, no entry. Security at the gate checks the
// portal.") Search by mobile or name; returns only what a guard needs to decide entry —
// photo, name, vendor, site and whether they're allowed in — never KYC details. Each
// lookup is audited. Defined before '/:id' so the path isn't read as a worker id.
router.get('/gate-check', requirePermission('workers.gatecheck'), (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 3) return res.status(400).json({ error: 'Enter at least 3 characters of the mobile number or name' });
  const scope = workerScopeSql(req.user, 'w');
  const rows = db.prepare(`SELECT w.id, w.name, w.mobile, w.photo_data_url, w.status, w.blacklisted, w.designation, w.exit_date,
        v.name AS vendor_name, l.name AS location_name
      FROM workers w LEFT JOIN vendors v ON v.id = w.vendor_id LEFT JOIN locations l ON l.id = w.location_id
      WHERE ${scope.sql} AND (w.mobile LIKE ? OR lower(w.name) LIKE ?) ORDER BY w.name LIMIT 10`)
    .all(...scope.args, `%${q}%`, `%${q.toLowerCase()}%`);
  addAudit(req.user.email, 'gate_check', `Searched "${q}": ${rows.length} result(s)`);
  res.json(rows.map(r => ({
    id: r.id, name: r.name, mobileLast4: (r.mobile || '').slice(-4), photo: r.photo_data_url, designation: r.designation,
    vendor: r.vendor_name, location: r.location_name, status: r.status, blacklisted: !!r.blacklisted,
    entryAllowed: r.status === 'approved' && !r.blacklisted,
  })));
});

// Every admin read goes through the caller's scope (rbac.js) — e.g. a Team Lead only
// ever sees their own location's workers, a vendor coordinator only their vendor's.
// vendor_name / location_name are joined in so a list can say which agency each
// worker came from without a lookup per row.
router.get('/', requirePermission('workers.read'), (req, res) => {
  const { status } = req.query;
  const scope = workerScopeSql(req.user, 'workers');
  let sql = `SELECT workers.*, v.name AS vendor_name, l.name AS location_name FROM workers
    LEFT JOIN vendors v ON v.id = workers.vendor_id LEFT JOIN locations l ON l.id = workers.location_id WHERE ${scope.sql}`;
  const args = [...scope.args];
  if (status) { sql += ' AND workers.status = ?'; args.push(status); }
  res.json(db.prepare(sql + ' ORDER BY workers.created_at DESC').all(...args).map(w => publicWorker(w, req.user)));
});

// Same list + same filters as the Workers screen (status, and the on-screen Location/
// Vendor/Job dropdowns, matched by exact name like the dropdowns use) — as an Excel
// download, so HR can line up "who's actually registered" against an external vendor
// roster/PDF instead of scrolling the on-screen table.
router.get('/export.xlsx', requirePermission('workers.read'), async (req, res) => {
  const { status, location, vendor, job, q } = req.query;
  const scope = workerScopeSql(req.user, 'workers');
  let sql = `SELECT workers.*, v.name AS vendor_name, l.name AS location_name FROM workers
    LEFT JOIN vendors v ON v.id = workers.vendor_id LEFT JOIN locations l ON l.id = workers.location_id WHERE ${scope.sql}`;
  const args = [...scope.args];
  if (status) { sql += ' AND workers.status = ?'; args.push(status); }
  if (location) { sql += ' AND l.name = ?'; args.push(location); }
  if (vendor) { sql += ' AND v.name = ?'; args.push(vendor); }
  if (job) { sql += ' AND workers.designation = ?'; args.push(job); }
  if (q) { sql += ' AND (workers.mobile LIKE ? OR lower(workers.name) LIKE ?)'; args.push(`%${q}%`, `%${String(q).toLowerCase()}%`); }
  const rows = db.prepare(sql + ' ORDER BY workers.created_at DESC').all(...args).map(w => publicWorker(w, req.user));
  const buf = await reports.toXlsx([{
    name: 'Workers',
    columns: [
      { header: 'Name', key: 'name', width: 24 }, { header: 'Mobile', key: 'mobile', width: 14 },
      { header: 'Vendor', key: 'vendor', width: 24 }, { header: 'Site', key: 'location', width: 24 },
      { header: 'Department', key: 'job', width: 18 }, { header: 'Status', key: 'status', width: 16 },
      { header: 'Added on', key: 'added', width: 14 },
    ],
    rows: rows.map(w => ({
      name: w.name || '', mobile: w.mobile || '', vendor: w.vendor_name || '', location: w.location_name || '',
      job: w.designation || '', status: w.status, added: w.created_at ? new Date(w.created_at).toISOString().slice(0, 10) : '',
    })),
  }]);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="workers-export.xlsx"');
  res.send(buf);
});

// Out-of-scope workers 404 rather than 403, so the response doesn't confirm they exist.
function getScopedWorker(user, id) {
  const scope = workerScopeSql(user);
  return db.prepare(`SELECT * FROM workers WHERE id = ? AND ${scope.sql}`).get(id, ...scope.args);
}

router.get('/:id', requirePermission('workers.read'), (req, res) => {
  const w = getScopedWorker(req.user, req.params.id);
  if (!w) return res.status(404).json({ error: 'Not found' });
  const location = w.location_id ? db.prepare('SELECT id, name, brand, lat, lng, radius, accuracy_limit FROM locations WHERE id = ?').get(w.location_id) : null;
  const vendor = w.vendor_id ? db.prepare('SELECT id, name, phone FROM vendors WHERE id = ?').get(w.vendor_id) : null;
  res.json({ ...publicWorker(w, req.user, { detail: true }), location, vendor });
});

// AI absenteeism-risk read (on demand, not computed automatically for every worker —
// costs an OpenAI call, so it only runs when HR actually opens it for one worker). No
// training data or model needed: the last 30 days of present/absent is handed straight
// to OpenAI to read for a trend/pattern/cluster, same technique as the other AI checks
// in this app (risk score aside, which is a cheap deterministic rule, not this).
router.get('/:id/absenteeism-risk', requirePermission('workers.read'), async (req, res) => {
  const w = getScopedWorker(req.user, req.params.id);
  if (!w) return res.status(404).json({ error: 'Not found' });
  if (!gemini.isConfigured()) return res.status(503).json({ error: 'AI risk check needs OPENAI_API_KEY configured' });
  const since = Date.now() - 30 * 86400000;
  const presentDays = db.prepare(`SELECT DISTINCT ${time.sqlDay('ts')} AS d FROM punches WHERE worker_id = ? AND type = 'in' AND result = 'ok' AND ts >= ?`).all(w.id, since).map(r => r.d);
  const presentSet = new Set(presentDays);
  const days = [];
  for (let i = 29; i >= 0; i--) {
    const d = time.dayOf(Date.now() - i * 86400000);
    days.push({ date: d, weekday: new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }), present: presentSet.has(d) });
  }
  const presentCount = days.filter(x => x.present).length;
  try {
    const r = await gemini.ask(
      `A worker's attendance over the last 30 days at a workplace-attendance system (JSON, oldest to newest; "present" means they punched in that day — weekly offs aren't distinguished here, so judge patterns loosely, not as if every gap were an unexcused absence): ${JSON.stringify(days)}\n` +
      `Present ${presentCount} of 30 days. Assess absenteeism risk going forward: is there a worsening trend (more recent absences than earlier in the window), a repeating pattern (e.g. always absent the same weekday), or a cluster that looks likely to continue — versus an isolated blip that is not a concern. This is reading the pattern given, not a statistical prediction, so say so plainly rather than sounding more certain than the data supports.`,
      { type: 'object', properties: {
          level: { type: 'string', enum: ['low', 'medium', 'high'] },
          reason: { type: 'string', description: 'one or two short sentences, citing what in the pattern supports the level' },
        }, required: ['level', 'reason'] },
      10000
    );
    if (!r.ok) return res.status(502).json({ error: r.error });
    res.json({ level: r.level, reason: r.reason, presentDays: presentCount, totalDays: 30 });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

// R08: every approved worker is linked to one reporting manager (TSG employee) with an
// email — that email is also what scopes the reporting_manager role (rbac.js) and who
// gets the daily team email.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function readManager(body) {
  const name = (body.reportingManagerName || '').trim();
  const email = (body.reportingManagerEmail || '').trim().toLowerCase();
  if (!name || !EMAIL_RE.test(email)) return { error: 'Reporting manager name and a valid email are required (R08)' };
  return { name, email };
}

// Admin department's first check (Harpreet, 2026-11-13): confirms this is genuinely the
// person who showed up/joined, before Central HR's final KYC review below. Deliberately
// no Aadhaar/PAN/face-check gating here - those are Central HR's job at the final step;
// this stage is about recognising the person, not re-verifying documents.
router.post('/:id/first-approve', requirePermission('workers.first_approve'), (req, res) => {
  const w = getScopedWorker(req.user, req.params.id);
  if (!w) return res.status(404).json({ error: 'Not found' });
  if (w.status !== 'pending_admin') return res.status(400).json({ error: `Cannot first-approve a worker with status "${w.status}"` });
  db.prepare("UPDATE workers SET status = 'pending' WHERE id = ?").run(w.id);
  addAudit(req.auth.email, 'first_approve_registration', `${w.name} (${w.id}): admin department confirmed first check — now awaiting Central HR's final approval`);
  res.json(getWorker(w.id));
});

router.post('/:id/approve', requirePermission('workers.approve'), (req, res) => {
  const w = getScopedWorker(req.user, req.params.id);
  if (!w) return res.status(404).json({ error: 'Not found' });
  if (w.status !== 'pending') return res.status(400).json({ error: `Cannot approve a worker with status "${w.status}"` });
  // BRD §12: "Approve is enabled only when Aadhaar, PAN, face match and duplicate checks
  // all pass." Duplicates/blacklist already stop a worker at submit; a face check that
  // flagged a possible match or couldn't run needs HR to confirm they compared the
  // photos, with a note that goes in the audit log.
  if (!w.aadhaar_verified || !w.pan_verified) return res.status(400).json({ error: 'Aadhaar and PAN are not both verified — cannot approve' });
  if (w.face_check_status === 'blocked') return res.status(400).json({ error: 'Face check matched another worker — cannot approve' });
  const faceReviewNote = ((req.body || {}).faceReviewNote || '').trim();
  if (w.face_check_status !== 'clear' && !faceReviewNote) {
    return res.status(400).json({ error: `Face check needs HR review (${w.face_check_note || 'not run'}) — compare the photos and add a note`, needsFaceReview: true });
  }
  // Bulk-import Aadhaar cross-check (see routes/kyc.js) flagged a mismatch between what
  // HR entered at import and what DigiLocker actually verified — same maker-reviews-the-
  // flag pattern as the face check above, not a hard block (could be an HR typo).
  const aadhaarMismatchNote = ((req.body || {}).aadhaarMismatchNote || '').trim();
  if (w.aadhaar_last4_mismatch && !aadhaarMismatchNote) {
    return res.status(400).json({ error: `Aadhaar last-4 entered at import doesn't match the DigiLocker-verified Aadhaar — review and add a note before approving`, needsAadhaarReview: true });
  }
  const mgr = readManager(req.body || {});
  if (mgr.error) return res.status(400).json({ error: mgr.error });
  db.prepare("UPDATE workers SET status = 'approved', send_back_reason = NULL, reporting_manager_name = ?, reporting_manager_email = ? WHERE id = ?")
    .run(mgr.name, mgr.email, w.id);
  addAudit(req.auth.email, 'approve_registration', `Approved ${w.name} (${w.id}), reporting manager ${mgr.name} <${mgr.email}>${faceReviewNote ? `; face reviewed by HR: ${faceReviewNote}` : ''}${aadhaarMismatchNote ? `; Aadhaar last-4 mismatch reviewed by HR: ${aadhaarMismatchNote}` : ''}`);
  notifyWorker(w, 'TSG Workforce: your registration is approved. You can now punch in at your site.');
  res.json(getWorker(w.id));
});

// HR-confirmed reference photo for punch-in face match (see db.js comment) — for when the
// Aadhaar photo is too old to match the worker's current face, which a photo check alone
// can't tell apart from fraud. HR picks one of the worker's own blocked-punch selfies
// (reviewed on the Exceptions screen), confirms it's genuinely them, and that selfie
// replaces the Aadhaar photo for every future face-match comparison.
router.post('/:id/reference-photo', requirePermission('workers.approve'), (req, res) => {
  const w = getScopedWorker(req.user, req.params.id);
  if (!w) return res.status(404).json({ error: 'Not found' });
  const { punchId } = req.body || {};
  if (!punchId) return res.status(400).json({ error: 'punchId is required' });
  const punch = db.prepare('SELECT selfie_data_url FROM punches WHERE id = ? AND worker_id = ?').get(punchId, w.id);
  if (!punch || !punch.selfie_data_url) return res.status(404).json({ error: 'That punch has no selfie on file' });
  db.prepare('UPDATE workers SET reference_photo_url = ?, reference_photo_set_by = ?, reference_photo_set_at = ? WHERE id = ?')
    .run(punch.selfie_data_url, req.auth.email, Date.now(), w.id);
  logEvent(w.id, req.user, 'reference_photo_confirmed', `Confirmed by ${req.auth.email} from punch ${punchId}`, null);
  addAudit(req.auth.email, 'reference_photo_confirmed', `${w.name} (${w.id}): reference photo set from punch ${punchId} — future punches compare against this, not the Aadhaar photo`);
  res.json(getWorker(w.id));
});

router.put('/:id/reporting-manager', requirePermission('workers.manage'), (req, res) => {
  const w = getScopedWorker(req.user, req.params.id);
  if (!w) return res.status(404).json({ error: 'Not found' });
  const mgr = readManager(req.body || {});
  if (mgr.error) return res.status(400).json({ error: mgr.error });
  db.prepare('UPDATE workers SET reporting_manager_name = ?, reporting_manager_email = ? WHERE id = ?').run(mgr.name, mgr.email, w.id);
  logEvent(w.id, req.user, 'manager_change', `Reporting manager ${w.reporting_manager_email || '-'} -> ${mgr.name} <${mgr.email}>`, null);
  addAudit(req.auth.email, 'change_reporting_manager', `${w.name}: ${w.reporting_manager_email || '-'} -> ${mgr.email}`);
  res.json(getWorker(w.id));
});

// Previously-used managers, so HR can pick instead of retyping the same email.
router.get('/meta/reporting-managers', requirePermission('workers.approve'), (req, res) => {
  res.json(db.prepare(`SELECT reporting_manager_name AS name, reporting_manager_email AS email, COUNT(*) AS workers
    FROM workers WHERE reporting_manager_email IS NOT NULL GROUP BY reporting_manager_email ORDER BY name`).all());
});

// Either approval stage can send a bad registration back or reject it outright, not
// just Central HR's final stage.
router.post('/:id/send-back', requireAnyPermission('workers.approve', 'workers.first_approve'), (req, res) => {
  const { reason } = req.body || {};
  if (!reason) return res.status(400).json({ error: 'reason is required' });
  const w = getScopedWorker(req.user, req.params.id);
  if (!w) return res.status(404).json({ error: 'Not found' });
  db.prepare("UPDATE workers SET status = 'sent_back', send_back_reason = ? WHERE id = ?").run(reason, w.id);
  addAudit(req.auth.email, 'sendback_registration', `Sent back ${w.name}: ${reason}`);
  notifyWorker(w, `TSG Workforce: your registration was sent back — ${reason}. Open the app to fix it.`);
  res.json(getWorker(w.id));
});

router.post('/:id/reject', requireAnyPermission('workers.approve', 'workers.first_approve'), (req, res) => {
  const w = getScopedWorker(req.user, req.params.id);
  if (!w) return res.status(404).json({ error: 'Not found' });
  // A rejection the worker never hears about means they keep turning up at the gate.
  const reason = String((req.body || {}).reason || '').trim();
  if (reason.length < 3) return res.status(400).json({ error: 'Give the reason for rejecting — the worker is told this' });
  db.prepare("UPDATE workers SET status = 'rejected', reject_reason = ? WHERE id = ?").run(reason.slice(0, 300), w.id);
  addAudit(req.auth.email, 'reject_registration', `Rejected ${w.name}: ${reason}`);
  notifyWorker(w, `TSG Workforce: your registration was not approved. Reason: ${reason}. Contact your Team Lead for help.`);
  res.json(getWorker(w.id));
});

// ---- R14: transfer, exit, blacklist (+ R03 device change) ----
// BRD §8 "Records are never overwritten. Every change is logged with name and reason":
// every action here needs a reason and leaves a worker_events row (shown on the
// worker's history in the HR app) as well as the global audit log.
function logEvent(workerId, user, type, detail, reason) {
  db.prepare('INSERT INTO worker_events (id, worker_id, ts, by_user, type, detail, reason) VALUES (?,?,?,?,?,?,?)')
    .run(crypto.randomUUID(), workerId, Date.now(), user.email, type, detail, reason);
}
function needReason(body) { return (body.reason || '').trim() || null; }

router.get('/:id/history', requirePermission('workers.read'), (req, res) => {
  const w = getScopedWorker(req.user, req.params.id);
  if (!w) return res.status(404).json({ error: 'Not found' });
  res.json(db.prepare('SELECT * FROM worker_events WHERE worker_id = ? ORDER BY ts DESC').all(w.id));
});

// Shared by the HR routes below and by change requests (routes/workerRequests.js).
// Return { error } or { worker }.
function performExit(w, user, { exitDate, reason, blacklist }) {
  if (!reason) return { error: 'reason is required' };
  if (w.status === 'exited') return { error: 'Worker has already exited' };
  const date = exitDate || time.today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: 'exitDate must be YYYY-MM-DD' };
  db.prepare("UPDATE workers SET status = 'exited', blacklisted = ?, exit_date = ?, exit_reason = ? WHERE id = ?").run(blacklist ? 1 : 0, date, reason, w.id);
  logEvent(w.id, user, blacklist ? 'exit_blacklisted' : 'exit', `Exited on ${date}${blacklist ? ', blacklisted (Aadhaar, PAN and face can never register again)' : ''}`, reason);
  addAudit(user.email, 'exit_worker', `Exited ${w.name}${blacklist ? ' (blacklisted)' : ''}: ${reason}`);
  return { worker: getWorker(w.id) };
}
function performTransfer(w, user, { locationId, vendorId, reason }) {
  if (!reason) return { error: 'reason is required' };
  if (w.status !== 'approved') return { error: `Only an approved worker can be transferred (status is "${w.status}")` };
  const toLoc = locationId || w.location_id, toVen = vendorId || w.vendor_id;
  const loc = db.prepare('SELECT id, name FROM locations WHERE id = ?').get(toLoc);
  const ven = db.prepare('SELECT id, name FROM vendors WHERE id = ?').get(toVen);
  if (!loc || !ven) return { error: 'Selected location or vendor does not exist' };
  if (toLoc === w.location_id && toVen === w.vendor_id) return { error: 'Nothing to change — pick a different location or vendor' };
  const before = { loc: db.prepare('SELECT name FROM locations WHERE id = ?').get(w.location_id), ven: db.prepare('SELECT name FROM vendors WHERE id = ?').get(w.vendor_id) };
  db.prepare('UPDATE workers SET location_id = ?, vendor_id = ? WHERE id = ?').run(toLoc, toVen, w.id);
  const detail = `Location ${before.loc ? before.loc.name : '-'} -> ${loc.name}; vendor ${before.ven ? before.ven.name : '-'} -> ${ven.name}`;
  logEvent(w.id, user, 'transfer', detail, reason);
  addAudit(user.email, 'transfer_worker', `Transferred ${w.name}: ${detail} (${reason})`);
  return { worker: getWorker(w.id) };
}

// Erase a worker record completely (DPDP erasure / wrong or test registration). Allowed
// for anything not approved; an approved worker needs ?force=1 and a reason, and loses
// their punches too — use exit for a real leaver. Every table that carries a worker_id
// is cleared, so no photo/selfie/consent survives to match a future registration.
router.delete('/:id', requirePermission('workers.manage'), (req, res) => {
  const w = getScopedWorker(req.user, req.params.id);
  if (!w) return res.status(404).json({ error: 'Not found' });
  const reason = String((req.body || {}).reason || req.query.reason || '').trim();
  if (w.status === 'approved' && req.query.force !== '1') return res.status(400).json({ error: 'This worker is approved - use Exit instead, or delete with ?force=1 and a reason' });
  if (w.status === 'approved' && reason.length < 3) return res.status(400).json({ error: 'A reason is required to delete an approved worker' });
  if (w.blacklisted) return res.status(400).json({ error: 'A blacklisted worker is kept so they cannot register again' });
  const tables = db.prepare("SELECT m.name FROM sqlite_master m WHERE m.type = 'table' AND m.name != 'workers' AND EXISTS (SELECT 1 FROM pragma_table_info(m.name) p WHERE p.name = 'worker_id')").all().map(r => r.name);
  const removed = {};
  db.exec('BEGIN');
  try {
    for (const t of tables) removed[t] = db.prepare(`DELETE FROM ${t} WHERE worker_id = ?`).run(w.id).changes;
    removed.sessions = db.prepare("DELETE FROM sessions WHERE user_id = ? AND kind = 'worker'").run(w.id).changes;
    db.prepare('DELETE FROM workers WHERE id = ?').run(w.id);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  addAudit(req.auth.email, 'delete_worker', `${w.name || '(no name)'} ${String(w.mobile || '').replace(/.(?=.{4})/g, 'x')} (${w.status}) erased${reason ? `: ${reason}` : ''}; rows: ${Object.entries(removed).filter(([, n]) => n).map(([t, n]) => `${t}=${n}`).join(', ') || 'none'}`);
  res.json({ ok: true, removed });
});

router.post('/:id/exit', requirePermission('workers.manage'), (req, res) => {
  const body = req.body || {};
  const w = getScopedWorker(req.user, req.params.id);
  if (!w) return res.status(404).json({ error: 'Not found' });
  const r = performExit(w, req.user, { exitDate: body.exitDate, reason: needReason(body), blacklist: !!body.blacklist });
  if (r.error) return res.status(400).json({ error: r.error });
  res.json(r.worker);
});

router.post('/:id/transfer', requirePermission('workers.manage'), (req, res) => {
  const body = req.body || {};
  const w = getScopedWorker(req.user, req.params.id);
  if (!w) return res.status(404).json({ error: 'Not found' });
  const r = performTransfer(w, req.user, { locationId: body.locationId, vendorId: body.vendorId, reason: needReason(body) });
  if (r.error) return res.status(400).json({ error: r.error });
  res.json(r.worker);
});

// R03: one phone per worker; a change needs HR approval. Clearing the bound device lets
// the worker's next punch bind their new phone (punches.js binds on first use).
router.post('/:id/reset-device', requirePermission('workers.manage'), (req, res) => {
  const reason = needReason(req.body || {});
  if (!reason) return res.status(400).json({ error: 'reason is required' });
  const w = getScopedWorker(req.user, req.params.id);
  if (!w) return res.status(404).json({ error: 'Not found' });
  if (!w.device_id) return res.status(400).json({ error: 'No phone is registered for this worker yet' });
  db.prepare('UPDATE workers SET device_id = NULL WHERE id = ?').run(w.id);
  logEvent(w.id, req.user, 'device_reset', 'Registered phone cleared — next punch binds the new phone', reason);
  addAudit(req.auth.email, 'reset_device', `${w.name}: ${reason}`);
  res.json(getWorker(w.id));
});

// Reversible login block (Harpreet, 2026-11-21) - unlike Exit/blacklist, this doesn't
// close the worker's record; it just stops them signing in, e.g. a conduct review in
// progress. Blocks future /auth/worker/otp/verify logins (routes/auth.js) and, so it
// takes effect immediately rather than at the worker's next login, ends any session
// they're already signed into right now.
router.post('/:id/access', requirePermission('workers.manage'), (req, res) => {
  const { blocked } = req.body || {};
  if (typeof blocked !== 'boolean') return res.status(400).json({ error: 'blocked (true or false) is required' });
  const w = getScopedWorker(req.user, req.params.id);
  if (!w) return res.status(404).json({ error: 'Not found' });
  if (!!w.access_blocked === blocked) return res.status(400).json({ error: blocked ? 'Access is already blocked' : 'Access is already allowed' });
  const reason = needReason(req.body || {});
  if (blocked && !reason) return res.status(400).json({ error: 'reason is required to block access' });
  db.prepare('UPDATE workers SET access_blocked = ?, access_blocked_reason = ? WHERE id = ?').run(blocked ? 1 : 0, blocked ? reason : null, w.id);
  if (blocked) {
    const live = db.prepare("SELECT id FROM sessions WHERE kind = 'worker' AND user_id = ? AND ended_at IS NULL").all(w.id);
    for (const s of live) endSession(s.id, 'access_blocked');
  }
  logEvent(w.id, req.user, blocked ? 'access_blocked' : 'access_restored', blocked ? `Login access blocked, signed out of the app: ${reason}` : 'Login access restored', reason);
  addAudit(req.auth.email, blocked ? 'block_worker_access' : 'restore_worker_access', blocked ? `${w.name}: ${reason}` : `${w.name}: access restored`);
  res.json(getWorker(w.id));
});

// Roaming (Harpreet, 2026-12-04): IT staff — and any other worker HR marks this way —
// work across every TSG site, not one fixed one, so their punch-in is checked against
// whichever registered location they're actually at (routes/punches.js), not just the
// one location on their worker record.
router.post('/:id/roaming', requirePermission('workers.manage'), (req, res) => {
  const { roaming } = req.body || {};
  if (typeof roaming !== 'boolean') return res.status(400).json({ error: 'roaming (true or false) is required' });
  const w = getScopedWorker(req.user, req.params.id);
  if (!w) return res.status(404).json({ error: 'Not found' });
  if (!!w.roaming === roaming) return res.status(400).json({ error: roaming ? 'Roaming is already on' : 'Roaming is already off' });
  db.prepare('UPDATE workers SET roaming = ? WHERE id = ?').run(roaming ? 1 : 0, w.id);
  logEvent(w.id, req.user, roaming ? 'roaming_enabled' : 'roaming_disabled', roaming ? 'Can now punch in at any registered location, not just the assigned one' : 'Restricted back to the assigned location only', null);
  addAudit(req.auth.email, roaming ? 'enable_worker_roaming' : 'disable_worker_roaming', w.name);
  res.json(getWorker(w.id));
});

// No automated provider can check a standalone PAN (Harpreet, 2026-11-28: "setu hata do,
// meon se hi karna h proper, HR manually verify kare" — see kycProvider.js). HR looks at
// the photographed PAN card (pan_photo_data_url) and OCR'd name against the worker's
// Aadhaar name, then confirms it here — this is what actually sets pan_verified, which
// /approve below still hard-requires. Not needed when DigiLocker's own name match already
// verified it (routes/kyc.js), so this 400s if it's already verified.
router.post('/:id/verify-pan', requirePermission('workers.manage'), (req, res) => {
  const w = getScopedWorker(req.user, req.params.id);
  if (!w) return res.status(404).json({ error: 'Not found' });
  if (!w.pan_number) return res.status(400).json({ error: 'No PAN number on file to verify' });
  if (w.pan_verified) return res.status(400).json({ error: 'PAN is already verified' });
  const reason = needReason(req.body || {});
  if (!reason) return res.status(400).json({ error: 'reason is required' });
  db.prepare('UPDATE workers SET pan_verified = 1, pan_name = COALESCE(pan_name, pan_ocr_name) WHERE id = ?').run(w.id);
  const updated = getWorker(w.id);
  if (updated.aadhaar_verified && updated.pan_verified) db.prepare("UPDATE workers SET kyc_status = 'verified' WHERE id = ?").run(w.id);
  logEvent(w.id, req.user, 'pan_manually_verified', `PAN ${w.pan_number.slice(0, 5)}XXXX${w.pan_number.slice(-1)} manually verified by HR: ${reason}`, reason);
  addAudit(req.auth.email, 'pan_manually_verified', `${w.name}: PAN manually verified — ${reason}`);
  res.json(getWorker(w.id));
});

module.exports = router;
Object.assign(module.exports, { performExit, performTransfer, getScopedWorker, logEvent });
