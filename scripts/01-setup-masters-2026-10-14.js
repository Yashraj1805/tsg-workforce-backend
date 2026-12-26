// Step 1 of 2 for the manpower lists Harpreet shared on 2026-10-14 (Q Plus Security,
// Delhi Facilities, Bhadrakali, Hawkeye). Creates the vendors, sites and job types these
// ~179 people need. Run THIS one first, as a System Admin login (masters.write) — then
// run 02-import-people-2026-10-14.js (Q Plus/Delhi Facilities/Bhadrakali, 79 people) and
// 03-import-hawkeye-2026-10-14.js (Hawkeye, 100 people) as a Central HR login to create
// the actual workers. (Split by permission — no single role holds both; see rbac.js.)
//
// Uses the live HTTPS API only (never touches the database file directly), so every
// insert goes through the same validation the app itself enforces. Credentials never
// get hardcoded or logged:
//
//   ADMIN_EMAIL=you@thesachdevgroup.com ADMIN_PASSWORD=yourpassword \
//   API_BASE=https://tsg-workforce-backend-production.up.railway.app \
//   node scripts/01-setup-masters-2026-10-14.js
//
// Site coordinates below are NEIGHBOURHOOD-LEVEL APPROXIMATIONS (Harpreet confirmed
// "approximate for now, fix later" on 2026-10-14) with a generous 500m radius — correct
// them from Setup > Locations once real addresses/pins are available. Two sites have no
// coordinates at all and are skipped here, pending Harpreet: the lone "ACR" (Delhi
// Facilities, no area given) and "Hans Hyundai Metro" (Hawkeye, "Metro" isn't a locality).

const API_BASE = process.env.API_BASE || 'https://tsg-workforce-backend-production.up.railway.app';
const EMAIL = process.env.ADMIN_EMAIL;
const PASSWORD = process.env.ADMIN_PASSWORD;
if (!EMAIL || !PASSWORD) {
  console.error('Set ADMIN_EMAIL and ADMIN_PASSWORD env vars (your own HR login) before running this.');
  process.exit(1);
}

let TOKEN = null;
async function api(method, path, body) {
  const res = await fetch(API_BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || `${method} ${path} -> ${res.status}`); e.status = res.status; throw e; }
  return data;
}

const VENDORS = ['Q Plus Security', 'Delhi Facilities', 'Bhadrakali', 'Hawkeye Security'];

// name -> { lat, lng, radius, note }. Shared neighbourhood approximations where several
// sources name the same area — these may well be the SAME physical gate; merge them in
// the Locations screen once confirmed instead of keeping duplicates.
const LOCATIONS = {
  'Vasant Kunj': { lat: 28.5244, lng: 77.1588 },
  'Okhla Phase II': { lat: 28.5355, lng: 77.2822 },
  'Gokulpuri': { lat: 28.6947, lng: 77.2805 },
  'Jahangirpuri': { lat: 28.7277, lng: 77.1636 },
  'Moti Nagar': { lat: 28.6586, lng: 77.1437 },
  'Satguru Ram Singh': { lat: 28.6625, lng: 77.1550 },
  'Shivaji Park': { lat: 28.6677, lng: 77.1312 },
  'Mundka': { lat: 28.6815, lng: 77.0298 },
  'Gurgaon Sector 35': { lat: 28.4382, lng: 77.0266 },
  'F 84 (Okhla)': { lat: 28.5355, lng: 77.2822 },
  'F 84 Sales': { lat: 28.5355, lng: 77.2822 },
  'ACR': null, // unresolved — see header note
  'Chattarpur': { lat: 28.4937, lng: 77.1696 },
  'Lajpat Nagar': { lat: 28.5677, lng: 77.2431 },
  'Bam Doli (Stock Guard)': { lat: 28.5586, lng: 77.0453 },
  'Narela Showroom': { lat: 28.8553, lng: 77.0921 },
  'Narela Work Shop': { lat: 28.8553, lng: 77.0921 },
  'Moti Nagar KLJ Complex': { lat: 28.6586, lng: 77.1437 },
  'Najafgarh Showroom': { lat: 28.6096, lng: 76.9807 },
  'Nitibagh B-106': { lat: 28.5440, lng: 77.2130 },
  'Okhla D189': { lat: 28.5355, lng: 77.2822 },
  'Okhla F-84': { lat: 28.5355, lng: 77.2822 },

  // ---- Hawkeye sites (added when Hawkeye's data was confirmed, 2026-10-14) ----
  'Galaxy Toyota Moti Nagar': { lat: 28.6586, lng: 77.1437 },
  'Galaxy Toyota Body Shop Moti Nagar': { lat: 28.6586, lng: 77.1437 },
  'Hans Hyundai Metro': null, // "Metro" alone isn't a locality — needs an address from Harpreet
  'Hans Hyundai Naraina': { lat: 28.6468, lng: 77.1403 },
  'Hans Hyundai Zakhira': { lat: 28.6611, lng: 77.1554 },
  'ACR 33 Rama Road': { lat: 28.6690, lng: 77.1370 },
  'ACR 59 Rama Road': { lat: 28.6690, lng: 77.1370 },
  'H.Ford 60 Rama Road': { lat: 28.6690, lng: 77.1370 },
  'ACR 60 Rama Road': { lat: 28.6690, lng: 77.1370 },
  'Galaxy Toyota Raja Puri': { lat: 28.6219, lng: 77.0583 },
  'Hans Hyundai Badli': { lat: 28.7191, lng: 77.1286 },
  'Galaxy Toyota (Showroom Haiderpur)': { lat: 28.7074, lng: 77.1527 },
  'Stock yard Haiderpur': { lat: 28.7074, lng: 77.1527 },
  'Galaxy Toyota Nangli Puna': { lat: 28.6833, lng: 77.0680 },
  'Galaxy Toyota Jhangirpuri': { lat: 28.7277, lng: 77.1636 },
  'Galaxy Toyota Chhattarpur': { lat: 28.4937, lng: 77.1696 },
  'Galaxy Toyota Lajpat nagar': { lat: 28.5677, lng: 77.2431 },
  'D-29 South EX': { lat: 28.5729, lng: 77.2294 },
  'ACR Okhla': { lat: 28.5355, lng: 77.2822 },
  'H ford Sahibabaad': { lat: 28.6692, lng: 77.3417 },
  'ACR Sector 63 Noida': { lat: 28.6141, lng: 77.3716 },
  'H Ford Sector 34 Gurugram': { lat: 28.4425, lng: 77.0266 },
  'ACR Sector 34 Gurugram': { lat: 28.4425, lng: 77.0266 },
  'Stock yard Bijwasan': { lat: 28.5398, lng: 77.0387 },
  'Galaxy Toyota Bamnoli': { lat: 28.5586, lng: 77.0453 },
  'Galaxy Toyota Dwarka': { lat: 28.5921, lng: 77.0460 },
};

const JOBS = ['Security guard', 'Housekeeping', 'Driver', 'Security supervisor', 'Housekeeping supervisor', 'Car cleaner', 'Pantry boy', 'Accessories store', 'Gunman'];

async function ensureVendors() {
  const existing = await api('GET', '/api/vendors');
  const byName = new Map(existing.map(v => [v.name.trim().toLowerCase(), v]));
  const ids = {};
  for (const name of VENDORS) {
    const found = byName.get(name.toLowerCase());
    if (found) { ids[name] = found.id; console.log(`vendor exists: ${name}`); continue; }
    const created = await api('POST', '/api/vendors', { name });
    ids[name] = created.id;
    console.log(`vendor created: ${name}`);
  }
  return ids;
}

async function ensureLocations() {
  const existing = await api('GET', '/api/locations');
  const byName = new Map(existing.map(l => [l.name.trim().toLowerCase(), l]));
  const ids = {};
  for (const [name, coords] of Object.entries(LOCATIONS)) {
    if (!coords) { console.log(`site skipped (no coordinates yet): ${name}`); continue; }
    const found = byName.get(name.toLowerCase());
    if (found) { ids[name] = found.id; console.log(`site exists: ${name}`); continue; }
    const created = await api('POST', '/api/locations', { name, lat: coords.lat, lng: coords.lng, radius: 500 });
    ids[name] = created.id;
    console.log(`site created (approx coords, 500m radius): ${name}`);
  }
  return ids;
}

async function ensureJobs() {
  const existing = await api('GET', '/api/jobs');
  const byName = new Map(existing.map(j => [j.name.trim().toLowerCase(), j]));
  const ids = {};
  for (const name of JOBS) {
    const found = byName.get(name.toLowerCase());
    if (found) { ids[name] = found.id; console.log(`job exists: ${name}`); continue; }
    const created = await api('POST', '/api/jobs', { name });
    ids[name] = created.id;
    console.log(`job created: ${name}`);
  }
  return ids;
}

(async () => {
  console.log(`Logging in as ${EMAIL} ...`);
  const login = await api('POST', '/api/auth/hr/login', { email: EMAIL, password: PASSWORD });
  TOKEN = login.token;
  console.log(`Signed in as ${login.hrUser.name} (${login.hrUser.role})\n`);

  console.log('--- Vendors ---');
  await ensureVendors();
  console.log('\n--- Sites ---');
  await ensureLocations();
  console.log('\n--- Jobs ---');
  await ensureJobs();
  console.log('\nDone. Now run 02-import-people-2026-10-14.js as a Central HR login.');
})().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
