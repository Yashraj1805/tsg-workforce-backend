// Exports two sheets into one Excel file: every worker (across all 4 imported vendors +
// anyone else already in the system) and every admin-portal login (HR/Finance/MIS/etc).
// No passwords are included anywhere - the API never returns password hashes, and this
// script doesn't ask for or store any password beyond what's needed to log in and fetch.
//
// Needs TWO logins again (same reason as run-all-2026-10-15.js - workers.read and
// users.manage belong to different roles by design):
//
//   $env:CENTRAL_HR_EMAIL="hr@thesachdevgroup.com"; $env:CENTRAL_HR_PASSWORD="..."
//   $env:SYSTEM_ADMIN_EMAIL="you@thesachdevgroup.com"; $env:SYSTEM_ADMIN_PASSWORD="..."
//   node scripts/export-excel-2026-10-15.js
//
// Writes TSG_Workforce_Export_<date>.xlsx to the Desktop.

const path = require('node:path');
const os = require('node:os');
const ExcelJS = require('exceljs');

// Mirrors rbac.js ROLES — the API returns the raw role slug (e.g. "site_hr"), not the
// display name, so this maps it for a sheet a person actually reads.
const ROLE_LABEL = {
  reporting_manager: 'Reporting Manager', site_hr: 'Team Lead', central_hr: 'Central HR',
  location_head: 'Location Head', vendor_coordinator: 'Vendor Coordinator',
  mis_finance: 'MIS / Finance', security: 'Security', system_admin: 'System Admin',
};

const API_BASE = process.env.API_BASE || 'https://tsg-workforce-backend-production.up.railway.app';
const need = ['CENTRAL_HR_EMAIL', 'CENTRAL_HR_PASSWORD', 'SYSTEM_ADMIN_EMAIL', 'SYSTEM_ADMIN_PASSWORD'];
const missing = need.filter(k => !process.env[k]);
if (missing.length) { console.error(`Set these env vars first: ${missing.join(', ')}`); process.exit(1); }

async function login(email, password) {
  const res = await fetch(`${API_BASE}/api/auth/hr/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Login failed for ${email}: ${data.error || res.status}`);
  return data.token;
}
async function apiGet(token, path) {
  const res = await fetch(API_BASE + path, { headers: { Authorization: 'Bearer ' + token } });
  const data = await res.json();
  if (!res.ok) throw new Error(`${path} -> ${data.error || res.status}`);
  return data;
}

(async () => {
  console.log('Logging in...');
  const hrToken = await login(process.env.CENTRAL_HR_EMAIL, process.env.CENTRAL_HR_PASSWORD);
  const adminToken = await login(process.env.SYSTEM_ADMIN_EMAIL, process.env.SYSTEM_ADMIN_PASSWORD);

  console.log('Fetching workers...');
  const workers = await apiGet(hrToken, '/api/workers');
  console.log(`  ${workers.length} workers`);

  console.log('Fetching admin logins...');
  const adminUsers = await apiGet(adminToken, '/api/admin-users');
  console.log(`  ${adminUsers.length} admin logins`);

  const wb = new ExcelJS.Workbook();

  const ws1 = wb.addWorksheet('Workers');
  ws1.columns = [
    { header: 'Name', key: 'name', width: 24 },
    { header: 'Mobile', key: 'mobile', width: 14 },
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Designation', key: 'designation', width: 20 },
    { header: 'Vendor', key: 'vendor_name', width: 20 },
    { header: 'Site', key: 'location_name', width: 26 },
    { header: 'Aadhaar Verified', key: 'aadhaar_verified', width: 16 },
    { header: 'PAN Verified', key: 'pan_verified', width: 14 },
    { header: 'Created', key: 'created', width: 20 },
  ];
  ws1.getRow(1).font = { bold: true };
  for (const w of workers) {
    ws1.addRow({
      name: w.name || '(not registered yet)', mobile: w.mobile, status: w.status,
      designation: w.designation || '', vendor_name: w.vendor_name || '', location_name: w.location_name || '(no fixed site)',
      aadhaar_verified: w.aadhaar_verified ? 'Yes' : 'No', pan_verified: w.pan_verified ? 'Yes' : 'No',
      created: new Date(w.created_at).toLocaleString('en-IN'),
    });
  }

  const ws2 = wb.addWorksheet('Admin Logins');
  ws2.columns = [
    { header: 'Name', key: 'name', width: 24 },
    { header: 'Email', key: 'email', width: 32 },
    { header: 'Role', key: 'role', width: 20 },
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Must Change Password', key: 'must_change_password', width: 20 },
    { header: 'Phone', key: 'phone', width: 16 },
    { header: 'Created', key: 'created', width: 20 },
  ];
  ws2.getRow(1).font = { bold: true };
  for (const u of adminUsers) {
    ws2.addRow({
      name: u.name, email: u.email, role: ROLE_LABEL[u.role] || u.role, status: u.status,
      must_change_password: u.must_change_password ? 'Yes (temp password)' : 'No',
      phone: u.phone || '', created: new Date(u.created_at).toLocaleString('en-IN'),
    });
  }

  const dateStr = new Date().toISOString().slice(0, 10);
  const outPath = path.join(os.homedir(), 'Desktop', `TSG_Workforce_Export_${dateStr}.xlsx`);
  await wb.xlsx.writeFile(outPath);
  console.log(`\nSaved: ${outPath}`);
})().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
