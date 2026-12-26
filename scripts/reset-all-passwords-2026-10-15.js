// Resets every admin-portal login's password to a fresh, random temporary one (each
// forced to be changed on next login). Needs a System Admin login (users.manage).
// Harpreet's own account is reset LAST, so the session token used for every other
// reset call stays valid throughout the run.
//
//   ADMIN_EMAIL=you@thesachdevgroup.com ADMIN_PASSWORD=yourpassword \
//   node scripts/reset-all-passwords-2026-10-15.js
//
// Writes TSG_Workforce_Password_Reset_<date>.xlsx to the Desktop with every new
// temporary password — this file is sensitive, store/share it carefully and delete it
// once everyone has set their own password.

const path = require('node:path');
const os = require('node:os');
const ExcelJS = require('exceljs');

const API_BASE = process.env.API_BASE || 'https://tsg-workforce-backend-production.up.railway.app';
const EMAIL = process.env.ADMIN_EMAIL;
const PASSWORD = process.env.ADMIN_PASSWORD;
if (!EMAIL || !PASSWORD) { console.error('Set ADMIN_EMAIL and ADMIN_PASSWORD env vars first.'); process.exit(1); }

const ROLE_LABEL = {
  reporting_manager: 'Reporting Manager', site_hr: 'Team Lead', central_hr: 'Central HR',
  location_head: 'Location Head', vendor_coordinator: 'Vendor Coordinator',
  mis_finance: 'MIS / Finance', security: 'Security', system_admin: 'System Admin',
};

let TOKEN = null;
async function api(method, path, body) {
  const res = await fetch(API_BASE + path, {
    method, headers: { 'Content-Type': 'application/json', ...(TOKEN ? { Authorization: 'Bearer ' + TOKEN } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `${method} ${path} -> ${res.status}`);
  return data;
}

(async () => {
  console.log(`Logging in as ${EMAIL} ...`);
  const login = await api('POST', '/api/auth/hr/login', { email: EMAIL, password: PASSWORD });
  TOKEN = login.token;
  console.log(`Signed in as ${login.hrUser.name} (${login.hrUser.role})`);

  const users = await api('GET', '/api/admin-users');
  // Own account last, so this session's token is still valid for every other reset.
  users.sort((a, b) => (a.email.toLowerCase() === EMAIL.toLowerCase() ? 1 : 0) - (b.email.toLowerCase() === EMAIL.toLowerCase() ? 1 : 0));

  const results = [];
  for (const u of users) {
    try {
      const r = await api('POST', `/api/admin-users/${u.id}/reset-password`);
      results.push({ name: u.name, email: u.email, role: ROLE_LABEL[u.role] || u.role, password: r.password });
      console.log(`+ ${u.email} (${ROLE_LABEL[u.role] || u.role}) reset`);
    } catch (e) {
      console.log(`- SKIPPED ${u.email}: ${e.message}`);
    }
  }

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('New Passwords');
  ws.columns = [
    { header: 'Name', key: 'name', width: 24 },
    { header: 'Email', key: 'email', width: 32 },
    { header: 'Role', key: 'role', width: 20 },
    { header: 'Temporary Password', key: 'password', width: 20 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const r of results) ws.addRow(r);

  const dateStr = new Date().toISOString().slice(0, 10);
  const outPath = path.join(os.homedir(), 'Desktop', `TSG_Workforce_Password_Reset_${dateStr}.xlsx`);
  await wb.xlsx.writeFile(outPath);
  console.log(`\nDone: ${results.length}/${users.length} reset. Saved: ${outPath}`);
})().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
