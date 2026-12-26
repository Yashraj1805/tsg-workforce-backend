// One KYC interface for the routes, whichever provider is configured:
//   Meon (meon.co.in) — the provider TSG is live with (DigiLocker Aadhaar + PAN fetch).
//   Setu — the earlier integration, kept as a fallback if its credentials are ever set.
// Routes call these and never care which one answered.
const meon = require('./meonClient');
const setu = require('./setuClient');

const provider = () => (meon.digilockerConfigured() ? 'meon' : setu.isConfigured() ? 'setu' : null);
const isConfigured = () => provider() !== null;

// → { id, url, clientToken?, provider }. The app opens `url`; `id` is used to complete.
async function createDigilockerRequest(redirectUrl, documents) {
  const p = provider();
  if (p === 'meon') { const r = await meon.createDigilockerLink(redirectUrl, documents); return { ...r, provider: 'meon' }; }
  if (p === 'setu') { const r = await setu.createDigilockerRequest(redirectUrl); return { id: r.id, url: r.url, provider: 'setu' }; }
  throw new Error('No KYC provider configured (MEON_COMPANY_NAME/MEON_SECRET_TOKEN or SETU_*)');
}

// → { status: 'pending' | 'complete', aadhaar: { maskedNumber, last4, name, dateOfBirth, gender, fatherName, address, photoUrl }, pan: { number, name, masked } | null }
async function fetchDigilocker(reqRow) {
  if (reqRow.provider === 'meon' || (!reqRow.provider && meon.digilockerConfigured())) {
    const r = await meon.fetchDigilockerData(reqRow.client_token, reqRow.id);
    if (r.status !== 'complete') return r;
    // The entire-data call masks the PAN number; ask for the full one when PAN was requested.
    if (r.pan && r.pan.masked) {
      try { const p = await meon.fetchPanDetail(reqRow.client_token, reqRow.id); if (p.status === 'complete' && p.number && !/\*/.test(p.number)) r.pan = { number: p.number, name: p.name || r.pan.name, masked: false }; } catch (e) { /* keep masked PAN */ }
    }
    // Meon's photoUrl points at their own server — punch-in face-match (geminiClient.js)
    // needs a data: URL like every other photo in this app, so it's converted once here
    // rather than re-fetched on every punch.
    if (r.aadhaar && r.aadhaar.photoUrl) r.aadhaar.photoUrl = await meon.fetchImageAsDataUrl(r.aadhaar.photoUrl);
    return r;
  }
  const r = await setu.fetchDigilockerAadhaar(reqRow.id);
  if (r.status !== 'complete') return { status: 'pending' };
  const a = r.aadhaar || {};
  const last4 = String(a.maskedNumber || '').replace(/\D/g, '').slice(-4);
  return { status: 'complete', aadhaar: { maskedNumber: a.maskedNumber, last4, name: a.name, dateOfBirth: a.dateOfBirth, gender: a.gender, fatherName: a.careOf || null, address: a.address ? JSON.stringify(a.address) : null, photoUrl: null }, pan: null };
}

// Standalone PAN verification (vendor contact / manual PAN, i.e. a PAN with no DigiLocker
// consent behind it). Meon has no API for this — it only ever returns PAN bundled with an
// Aadhaar DigiLocker consent — and Setu's PAN sandbox was the one standing in for it, but
// proved unreliable in the field (2026-11-27: crashed worker PAN verification with a raw
// HTML/gateway error). Harpreet, 2026-11-28: "setu hata do, meon se hi karna h proper" —
// removed rather than patched again; callers fall back to a human check instead (HR
// reviews the photographed PAN before approving — see routes/kyc.js, routes/workers.js).
async function verifyPan(pan, reason) {
  const e = new Error('Standalone PAN verification is not available — PAN is verified through DigiLocker, or manually by HR before approval'); e.code = 'PAN_API_UNAVAILABLE'; throw e;
}
const panApiConfigured = () => false;

module.exports = { provider, isConfigured, createDigilockerRequest, fetchDigilocker, verifyPan, panApiConfigured };
