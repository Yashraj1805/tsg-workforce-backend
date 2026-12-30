// TSG Workforce — Admin Portal (HR / Finance / MIS / managers / System Admin).
// Plain JS, no build step — same pattern as the worker app's www/app.js, just desktop-first.
// Talks to the same backend (same origin, /api/*) and the same login (POST /api/auth/hr/login)
// the worker app's HR screens already used — nothing new on the server side.

const API_BASE = '/api';
const TOKEN_KEY = 'tsg_admin_token';
let state = { token: localStorage.getItem(TOKEN_KEY) || null, user: null, permissions: [] };

const ROLE_LABELS = {
  reporting_manager: 'Reporting Manager', site_hr: 'Team Lead', central_hr: 'Central HR',
  location_head: 'Location Head', vendor_coordinator: 'Vendor Coordinator', mis_finance: 'MIS / Finance',
  security: 'Security', system_admin: 'System Admin', admin: 'Admin', super_admin: 'Super Admin',
};
function roleLabel(r) { return ROLE_LABELS[r] || r; }

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
// Clickable table rows/cells (muster names, worker rows) only had a mouse click handler -
// keyboard users had no way to activate them even though they now get a visible focus ring.
// tabindex="0" + role="button" belong on the element in markup; this just wires Enter/Space.
function bindActivate(el, handler) { el.onclick = handler; el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handler(); } }; }
function fmtTime(ts) { if (!ts) return '—'; return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }
function fmtDateTime(ts) { if (!ts) return '—'; return new Date(ts).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); }
function minutesOfDay(ts) { const d = new Date(ts); return d.getHours() * 60 + d.getMinutes(); }
function fmtMinutes(min) { const h = Math.floor(min / 60), m = Math.round(min % 60); const d = new Date(); d.setHours(h, m, 0, 0); return fmtTime(d.getTime()); }
function todayStr(ts) { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000, toRad = (x) => x * Math.PI / 180;
  const dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function toast(msg, type) {
  const el = document.createElement('div');
  el.className = 'toast' + (type ? ' ' + type : '');
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

async function api(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (state.token) headers.Authorization = 'Bearer ' + state.token;
  const res = await fetch(API_BASE + path, { method: opts.method || 'GET', headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined });
  let data = null;
  try { data = await res.json(); } catch (e) { /* no body */ }
  if (res.status === 401 && state.token) { doLogout(true); throw new Error('Session expired — please sign in again'); }
  if (!res.ok) throw new Error((data && data.error) || `Request failed (${res.status})`);
  return data;
}
async function apiBlob(path) {
  const res = await fetch(API_BASE + path, { headers: { Authorization: 'Bearer ' + state.token } });
  if (!res.ok) { let d = null; try { d = await res.json(); } catch (e) {} throw new Error((d && d.error) || 'Download failed'); }
  return res.blob();
}
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// ---- Boot ----
async function boot() {
  if (!state.token) return renderLogin();
  try {
    const me = await api('/auth/me');
    state.user = me.hrUser; state.permissions = me.permissions;
    if (me.mustChangePassword) return renderChangePassword(true);
    renderShell();
  } catch (e) {
    renderLogin();
  }
}
function doLogout(silent) {
  if (!silent) api('/auth/logout', { method: 'POST' }).catch(() => {});
  state = { token: null, user: null, permissions: [] };
  localStorage.removeItem(TOKEN_KEY);
  location.hash = '';
  renderLogin();
}

// ---- Login ----
// Decorative panel beside the sign-in / change-password form: a month of attendance squares.
function loginSide() {
  const off = [6, 13, 20, 27], late = [9, 24], open = [32, 33, 34];
  const cells = Array.from({ length: 35 }, (_, i) => {
    const x = (i % 7) * 62, y = Math.floor(i / 7) * 62;
    const fill = open.includes(i) || off.includes(i) ? '#c3dcf3' : late.includes(i) ? '#fbe7a6' : '#fff';
    const tick = fill === '#fff' ? `<path d="m${x + 17} ${y + 27} 7 7 13-14" stroke="#5b9a78"/>` : '';
    return `<rect x="${x}" y="${y}" width="54" height="54" rx="13" fill="${fill}"/>${tick}`;
  }).join('');
  return `<div class="login-side"><p>Attendance, approvals and vendor bills in one place.</p>
    <svg viewBox="0 0 426 302" fill="none" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${cells}</svg></div>`;
}
function renderLogin(err) {
  document.getElementById('app').innerHTML = `
    <div class="login-wrap">
      ${loginSide()}
      <div class="login-card">
        <h1>TSG Workforce</h1>
        <p class="sub">Admin Portal — sign in with your TSG email</p>
        ${err ? `<div class="error-box">${esc(err)}</div>` : ''}
        <form id="loginForm">
          <div class="field"><label>Email</label><input id="f_email" type="email" required autocomplete="username" /></div>
          <div class="field"><label>Password</label><input id="f_password" type="password" required autocomplete="current-password" /></div>
          <button class="btn primary block" type="submit">Sign in</button>
        </form>
        <p class="hint">Workers use the TSG Workforce phone app, not this page.</p>
      </div>
    </div>`;
  document.getElementById('loginForm').onsubmit = async (e) => {
    e.preventDefault();
    const email = document.getElementById('f_email').value.trim();
    const password = document.getElementById('f_password').value;
    const btn = e.target.querySelector('button');
    btn.disabled = true; btn.textContent = 'Signing in…';
    try {
      const r = await api('/auth/hr/login', { method: 'POST', body: { email, password } });
      state.token = r.token; state.user = r.hrUser; state.permissions = r.permissions;
      localStorage.setItem(TOKEN_KEY, r.token);
      if (r.mustChangePassword) renderChangePassword(true);
      else renderShell();
    } catch (err) {
      renderLogin(err.message);
    }
  };
}

function renderChangePassword(forced) {
  document.getElementById('app').innerHTML = `
    <div class="login-wrap">
      ${loginSide()}
      <div class="login-card">
        <h1>Set a new password</h1>
        <p class="sub">${forced ? 'You\'re signed in with a temporary password — set your own to continue.' : 'Change your password'}</p>
        <div id="cpErr"></div>
        <form id="cpForm">
          <div class="field"><label>Current password</label><input id="f_cur" type="password" required /></div>
          <div class="field"><label>New password</label><input id="f_new" type="password" required /></div>
          <button class="btn primary block" type="submit">Save and continue</button>
        </form>
        ${!forced ? `<button class="btn secondary block" style="margin-top:8px" id="cpCancel">Cancel</button>` : ''}
      </div>
    </div>`;
  document.getElementById('cpForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/auth/hr/change-password', { method: 'POST', body: { currentPassword: document.getElementById('f_cur').value, newPassword: document.getElementById('f_new').value } });
      toast('Password updated', 'success');
      renderShell();
    } catch (err) {
      document.getElementById('cpErr').innerHTML = `<div class="error-box">${esc(err.message)}</div>`;
    }
  };
  const cancel = document.getElementById('cpCancel'); if (cancel) cancel.onclick = () => renderRoute((location.hash || '#' + defaultRoute()).replace('#', ''));
}

// ---- Shell / nav ----
// Stroke-based line icons (Feather-style paths), not emoji — emoji render differently
// per OS/browser and look out of place against the dark sidebar (2026-10-29 feedback).
const ICON_PATHS = {
  dashboard: '<path d="M18 20V10M12 20V4M6 20v-6"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  calendar: '<rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4M12 17h.01"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4M9 13h6M9 17h6"/>',
  rupee: '<path d="M6 3h12M6 8h12M9 13c6.667 0 6.667-10 0-10M6 13h3m0 0 8.5 8"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>',
  sparkle: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>',
  building: '<path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2M10 6h4M10 10h4M10 14h4M10 18h4"/>',
  camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
  mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  mapPin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  briefcase: '<rect width="20" height="14" x="2" y="7" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
};
function svgIcon(key) { return `<svg class="nav-icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[key] || ''}</svg>`; }

const NAV = [
  { key: 'dashboard', label: 'Dashboard', perms: ['reports.read'], icon: 'dashboard' },
  { key: 'gate-check', label: 'Gate Check', perms: ['workers.gatecheck'], icon: 'search' },
  { key: 'workers', label: 'Workers', anyPerms: ['workers.read', 'workers.bulk_import'], icon: 'users' },
  { key: 'attendance', label: 'Attendance', perms: ['workers.read', 'punches.read'], icon: 'calendar' },
  { key: 'exceptions', label: 'Exceptions', perms: ['punches.read'], icon: 'alert' },
  { key: 'timeguard', label: 'TimeGuard', perms: ['workers.read', 'punches.read'], icon: 'shield' },
  { key: 'regularisations', label: 'Missed Punch', perms: ['regularisations.read'], icon: 'clock' },
  { key: 'requests', label: 'Transfer & Exit', perms: ['requests.view'], icon: 'file' },
  { key: 'vendor-bill', label: 'Vendor Bill', perms: ['billing.read'], icon: 'rupee' },
  { key: 'reports', label: 'Reports', perms: ['reports.read'], icon: 'download' },
  { key: 'ask-ai', label: 'Ask AI', perms: ['reports.read'], icon: 'sparkle' },
  { key: 'masters', label: 'Vendors / Sites / Jobs', anyPerms: ['masters.write', 'masters.read'], icon: 'building' },
  { key: 'kiosks', label: 'Gate Tablets', perms: ['kiosks.manage'], icon: 'camera' },
  { key: 'emails', label: 'Automatic Emails', perms: ['emails.manage'], icon: 'mail' },
  { key: 'audit', label: 'Audit Log', perms: ['audit.read'], icon: 'list' },
  { key: 'users', label: 'Admin Users', perms: ['users.manage'], icon: 'settings' },
];
// Mirrors src/registrationOptions.js — small and stable enough to keep in sync by hand,
// same as this file already does for the muster-grid legend codes.
const EDUCATION_LABELS = { none: 'No schooling', primary: 'Up to 5th', '8th': '8th pass', '10th': '10th pass', '12th': '12th pass', iti: 'ITI / Diploma', graduate: 'Graduate or above' };
const EXPERIENCE_LABELS = { '0-1': 'New / under 1 year', '1-3': '1 – 3 years', '3-5': '3 – 5 years', '5+': 'More than 5 years' };

// Sidebar headings, shown above the first visible item of each run. Order stays as in NAV.
const NAV_GROUPS = {
  dashboard: 'Overview', 'gate-check': 'Overview',
  workers: 'People', attendance: 'People', exceptions: 'People', timeguard: 'People', regularisations: 'People', requests: 'People',
  'vendor-bill': 'Billing and reports', reports: 'Billing and reports', 'ask-ai': 'Billing and reports',
  masters: 'Setup', kiosks: 'Setup', emails: 'Setup', audit: 'Setup', users: 'Setup',
};
function navGroupLabel(items, i) {
  const g = NAV_GROUPS[items[i].key];
  return g && (i === 0 || NAV_GROUPS[items[i - 1].key] !== g) ? `<div class="nav-group">${g}</div>` : '';
}
function navVisible(n) { return n.anyPerms ? n.anyPerms.some(p => state.permissions.includes(p)) : n.perms.every(p => state.permissions.includes(p)); }
function defaultRoute() { const first = NAV.find(navVisible); return first ? first.key : 'dashboard'; }

function renderShell() {
  const items = NAV.filter(navVisible);
  const current = (location.hash || '#' + defaultRoute()).replace('#', '');
  document.getElementById('app').innerHTML = `
    <div class="sidebar-backdrop" id="backdrop"></div>
    <div class="shell">
      <aside class="sidebar" id="sidebar">
        <div class="brand"><span class="brand-mark">${svgIcon('users')}</span><span>TSG Workforce<span class="sub">Admin Portal</span></span></div>
        <nav>${items.map((n, i) => `${navGroupLabel(items, i)}<a href="#${n.key}" data-key="${n.key}">${svgIcon(n.icon)}<span>${n.label}</span></a>`).join('') || '<p style="padding:10px;color:var(--muted);font-size:13px">No sections available for your role.</p>'}</nav>
        <div class="userbox">
          <div class="user-line">
            <div class="avatar" aria-hidden="true">${esc((state.user.name || state.user.email || '?').trim().charAt(0).toUpperCase())}</div>
            <div>
              <div class="name">${esc(state.user.name || state.user.email)}</div>
              <div class="role">${esc(roleLabel(state.user.role))}</div>
            </div>
          </div>
          <div class="user-actions">
            <button class="btn secondary small" id="changePwBtn">Change password</button>
            <button class="btn secondary small" id="logoutBtn">Sign out</button>
          </div>
        </div>
      </aside>
      <main class="main">
        <div class="topbar"><button class="hamburger" id="hamburger">☰</button><strong>TSG Workforce</strong><span></span></div>
        <div class="content" id="content"></div>
      </main>
    </div>`;
  document.getElementById('logoutBtn').onclick = () => doLogout(false);
  document.getElementById('changePwBtn').onclick = () => renderChangePassword(false);
  document.getElementById('hamburger').onclick = () => { document.getElementById('sidebar').classList.toggle('open'); document.getElementById('backdrop').classList.toggle('open'); };
  document.getElementById('backdrop').onclick = () => { document.getElementById('sidebar').classList.remove('open'); document.getElementById('backdrop').classList.remove('open'); };
  if (!items.find(n => n.key === current)) { renderRoute(items[0] ? items[0].key : null); }
  else renderRoute(current);
}
window.addEventListener('hashchange', () => { if (state.token && state.user) renderRoute(location.hash.replace('#', '')); });

function renderRoute(key) {
  document.querySelectorAll('.sidebar nav a').forEach(a => a.classList.toggle('active', a.dataset.key === key));
  document.getElementById('sidebar').classList.remove('open'); document.getElementById('backdrop').classList.remove('open');
  const content = document.getElementById('content');
  if (!key) { content.innerHTML = '<div class="empty">Nothing to show for your role yet.</div>'; return; }
  content.innerHTML = '<div class="empty">Loading…</div>';
  if (key === 'dashboard') return renderDashboard(content);
  if (key === 'gate-check') return renderGateCheck(content);
  if (key === 'workers') return renderWorkers(content);
  if (key === 'attendance') return renderAttendance(content);
  if (key === 'exceptions') return renderExceptions(content);
  if (key === 'timeguard') return renderTimeGuard(content);
  if (key === 'regularisations') return renderRegularisations(content);
  if (key === 'requests') return renderRequests(content);
  if (key === 'vendor-bill') return renderVendorBill(content);
  if (key === 'reports') return renderReports(content);
  if (key === 'ask-ai') return renderAskAi(content);
  if (key === 'masters') return renderMasters(content);
  if (key === 'kiosks') return renderKiosks(content);
  if (key === 'emails') return renderEmails(content);
  if (key === 'audit') return renderAudit(content);
  if (key === 'users') return renderUsers(content);
  content.innerHTML = '<div class="empty">Not found</div>';
}

function statCard(n, label, icon, variant, list) {
  return `<div class="stat-card${variant ? ' v-' + variant : ''}${list ? ' clickable' : ''}"${list ? ` tabindex="0" role="button" data-list="${list}"` : ''}>
    ${icon ? `<div class="stat-icon">${svgIcon(icon)}</div>` : ''}
    <div class="stat-body"><div class="n">${n}</div><div class="l">${esc(label)}</div></div>
  </div>`;
}
function emptyRow(cols, msg) { return `<tr><td colspan="${cols}" class="empty">${esc(msg || 'No data')}</td></tr>`; }
// ---- Table cells: one look for people, things, dates and row buttons in every table.
const NO_VALUE = '<span class="none">—</span>';
function val(v) { return v == null || v === '' || v === '—' ? NO_VALUE : esc(v); }
function personCell(name, sub, extra) {
  const label = String(name || '(unnamed)');
  const words = label.replace(/@.*/, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const initials = ((words[0] || '?').charAt(0) + (words.length > 1 ? words[words.length - 1].charAt(0) : '')).toUpperCase();
  const tone = [...label].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 997, 7) % 6;
  return `<div class="cell-id"><span class="cell-mark tone-${tone}" aria-hidden="true">${/\p{L}/u.test(initials) && name ? esc(initials) : svgIcon('users')}</span><div><div class="cell-main">${esc(label)}${extra || ''}</div>${sub ? `<div class="cell-sub">${esc(sub)}</div>` : ''}</div></div>`;
}
function thingCell(name, icon, sub) {
  return `<div class="cell-id"><span class="cell-mark square" aria-hidden="true">${svgIcon(icon)}</span><div><div class="cell-main">${esc(name)}</div>${sub ? `<div class="cell-sub">${esc(sub)}</div>` : ''}</div></div>`;
}
function whenCell(ts) {
  if (!ts) return NO_VALUE;
  return `<div class="cell-main">${esc(new Date(ts).toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' }))}</div><div class="cell-sub">${esc(fmtTime(ts))}</div>`;
}
function dayText(s) {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s || '');
  return m ? new Date(+m[1], m[2] - 1, +m[3]).toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' }) : (s || '');
}
// Audit actions are stored as codes (admin_login_failed); show them as words, coloured by kind.
const ACTION_WORDS = { pan: 'PAN', kyc: 'KYC', qr: 'QR', otp: 'OTP', sms: 'SMS', hr: 'HR', ota: 'OTA', db: 'database', gps: 'GPS', digilocker: 'DigiLocker', aadhaar: 'Aadhaar', sendback: 'send back', regularisation: 'missed punch' };
function actionLabel(a) { const t = String(a || '—').split('_').filter(Boolean).map(w => ACTION_WORDS[w] || w).join(' '); return t.charAt(0).toUpperCase() + t.slice(1); }
// Punch reasons can be a code (fake_gps) or a written sentence; only codes are reworded.
function reasonText(s) { return /^[a-z]+(_[a-z]+)*$/.test(s || '') ? actionLabel(s) : s; }
function actionTone(a) {
  if (/fail|block|mismatch|forged|reject|alert|delete|flag/.test(a)) return 'bad';
  if (/login|logout|password/.test(a)) return 'blue';
  if (/^(kiosk_|assisted_)?punch|approve|verified|restore|confirmed|activated/.test(a)) return 'good';
  if (/^(add|edit|change|set|reset|promote|transfer|exit|raise|submit|bootstrap)_|settings|status|lock/.test(a)) return 'violet';
  return 'plain';
}
function actionTag(a) { return `<span class="tag tag-${actionTone(String(a || ''))}" title="${esc(a)}">${esc(actionLabel(a))}</span>`; }
function badge(status) { return `<span class="badge ${esc(status || '')}">${esc((status || '—').replace(/_/g, ' '))}</span>`; }

// ---- Client-side pagination for a table whose rows are already fully loaded in one
// API call (every list here is) - only the current page's <tr>s go into the DOM, plus a
// small Prev/Next footer under the table, instead of dropping hundreds of rows in at once
// (the Workers roster and the Audit log are the two that actually grow unbounded).
// Keyed by the <tbody> element itself (not an id string), so navigating away and back
// to the screen - which creates a brand new <tbody> - naturally forgets the old page
// instead of carrying a stale page number into an unrelated screen visit.
const _pagerPage = new WeakMap();
function resetPager(tbody) { _pagerPage.delete(tbody); }
function pageOf(tbody, rows, pageSize) {
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  let page = _pagerPage.get(tbody) || 1;
  if (page > totalPages) page = totalPages;
  _pagerPage.set(tbody, page);
  return { pageRows: rows.slice((page - 1) * pageSize, page * pageSize), page, totalPages };
}
// `rerender` is the screen's own render function (its existing `load`/`renderRows`) -
// Prev/Next just update the stored page and call it again, so everything that function
// already does (re-binding each row's click handlers etc.) still happens exactly as before.
function renderPager(tbody, total, page, totalPages, pageSize, rerender) {
  const wrap = tbody.closest('.table-wrap');
  if (!wrap) return;
  let footer = wrap.nextElementSibling;
  if (!footer || !footer.classList.contains('pager')) { footer = document.createElement('div'); footer.className = 'pager'; wrap.insertAdjacentElement('afterend', footer); }
  if (total <= pageSize) { footer.innerHTML = ''; return; }
  const start = (page - 1) * pageSize + 1, end = Math.min(page * pageSize, total);
  footer.innerHTML = `<span class="pager-info">${start}–${end} of ${total}</span>
    <button type="button" class="btn secondary small" data-pg="prev" ${page <= 1 ? 'disabled' : ''}>‹ Prev</button>
    <span class="pager-page">Page ${page} of ${totalPages}</span>
    <button type="button" class="btn secondary small" data-pg="next" ${page >= totalPages ? 'disabled' : ''}>Next ›</button>`;
  footer.querySelector('[data-pg="prev"]').onclick = () => { _pagerPage.set(tbody, page - 1); rerender(); };
  footer.querySelector('[data-pg="next"]').onclick = () => { _pagerPage.set(tbody, page + 1); rerender(); };
}

// A nested magnitude bar: the neutral segment is `total` against `max`, the accent
// segment layered on top is `active` against the same `max` — so "how big is this
// vendor/location" and "how much of it is active" read off one shared scale.
function barRow(kind, label, r, max, clickable, vendor) {
  const pct = (n) => Math.max(0, Math.min(100, Math.round(n / max * 100)));
  return `<div class="bar-row${clickable ? ' clickable' : ''}"${clickable ? ` tabindex="0" role="button" data-kind="${esc(kind)}" data-value="${esc(label)}"${vendor != null ? ` data-vendor="${esc(vendor)}"` : ''}` : ''}>
    <div class="bar-row-top">
      <span class="bar-row-label">${esc(label)}</span>
      <span class="bar-row-nums">${r.total != null ? `<b>${r.total}</b> total · ` : ''}${r.active} active${r.punchedIn != null ? ` · ${r.punchedIn} in / ${r.punchedOut} out` : ''}</span>
    </div>
    <div class="bar-track">${r.total != null ? `<div class="bar-fill" style="width:${pct(r.total)}%"></div>` : ''}<div class="bar-fill-active" style="width:${pct(r.active)}%"></div></div>
  </div>`;
}

// ---- Dashboard ----
async function renderDashboard(content) {
  let filterOpts = { brands: [], locations: [], vendors: [], jobs: [] };
  try { filterOpts = await api('/reports/filters'); } catch (e) { /* non-fatal */ }
  content.innerHTML = `
    <div class="dash-hero">
    <h2>Dashboard</h2>
    <p class="page-sub" id="dashDate">Loading…</p>
    <div class="filter-bar">
      <div class="field"><label>Brand</label><select id="dBrand"><option value="">All</option>${filterOpts.brands.map(b => `<option value="${esc(b)}">${esc(b)}</option>`).join('')}</select></div>
      <div class="field"><label>Location</label><select id="dLoc"><option value="">All</option>${filterOpts.locations.map(l => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Vendor</label><select id="dVen"><option value="">All</option>${filterOpts.vendors.map(v => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Job</label><select id="dJob"><option value="">All</option>${filterOpts.jobs.map(j => `<option value="${esc(j.id)}">${esc(j.name)}</option>`).join('')}</select></div>
    </div>
    </div>
    <div id="dashBody"><div class="empty">Loading…</div></div>`;
  function query() {
    const p = {};
    const brand = document.getElementById('dBrand').value; if (brand) p.brand = brand;
    const locationId = document.getElementById('dLoc').value; if (locationId) p.locationId = locationId;
    const vendorId = document.getElementById('dVen').value; if (vendorId) p.vendorId = vendorId;
    const jobId = document.getElementById('dJob').value; if (jobId) p.jobId = jobId;
    return new URLSearchParams(p).toString();
  }
  async function load() {
    const body = document.getElementById('dashBody');
    try {
      const shown = Object.fromEntries(new URLSearchParams(query())); // the filters these numbers were counted with
      const dash = await api('/reports/dashboard' + (query() ? `?${query()}` : ''));
      document.getElementById('dashDate').textContent = dash.date;
      const maxLoc = Math.max(1, ...dash.byLocation.map(r => r.total));
      const maxVen = Math.max(1, ...dash.byVendor.map(r => r.total));
      const maxJob = Math.max(1, ...dash.byJob.map(r => r.active));
      const jobsByVendor = {};
      for (const r of dash.byJob) { (jobsByVendor[r.vendor] = jobsByVendor[r.vendor] || []).push(r); }
      body.innerHTML = `
        <p class="stat-group-label">Today</p>
        <div class="stat-row">
          ${statCard(dash.active, 'Active workers', 'users', '', 'active')}
          ${statCard(dash.punchedIn, 'Punched in today', 'calendar', 'accent', 'punchedIn')}
          ${statCard(dash.stillIn, 'Still on site', 'clock', 'accent', 'stillIn')}
          ${statCard(dash.notPunched, 'Not punched in', 'alert', 'warn', 'notPunched')}
        </div>
        <p class="stat-group-label">Needs attention</p>
        <div class="stat-row">
          ${statCard(dash.pendingApprovals, 'Pending approvals', 'file', 'warn', 'pending')}
          ${statCard(dash.blocked, 'Blocked attempts', 'shield', 'bad', 'blocked')}
        </div>
        <div class="card">
          <div class="section-head"><div class="sec-icon">${svgIcon('mapPin')}</div><div><h3>By location — who's where</h3><p class="page-sub">Click a location to see the worker list</p></div></div>
          ${dash.byLocation.map(r => barRow('location', r.location, r, maxLoc, true)).join('') || '<div class="empty">No data</div>'}
        </div>
        <div class="card">
          <div class="section-head"><div class="sec-icon">${svgIcon('building')}</div><div><h3>By vendor</h3><p class="page-sub">Total = every status (draft, pending, approved, exited); active = approved and not exited</p></div></div>
          ${dash.byVendor.map(r => barRow('vendor', r.vendor, r, maxVen, true)).join('') || '<div class="empty">No data</div>'}
        </div>
        <div class="card">
          <div class="section-head"><div class="sec-icon">${svgIcon('briefcase')}</div><div><h3>By department (vendor-wise)</h3><p class="page-sub">Active outsourced workers, by job/designation within each vendor. Click a department to see the worker list</p></div></div>
          ${Object.keys(jobsByVendor).sort().map(v => `
            <div class="dept-vendor-group">
              <p class="dept-vendor-name">${esc(v)}</p>
              ${jobsByVendor[v].map(r => barRow('job', r.job, r, maxJob, true, v)).join('')}
            </div>`).join('') || '<div class="empty">No data</div>'}
        </div>
        <div class="card">
          <h3>Download reports</h3>
          <div class="actions-row">
            <button class="btn secondary small" id="dlAttendance">Attendance (last 30 days) .xlsx</button>
            <button class="btn secondary small" id="dlMuster">Muster roll (this month) .xlsx</button>
          </div>
        </div>`;
      body.querySelectorAll('[data-kind]').forEach(el => bindActivate(el, () => (el.dataset.kind === 'job'
        ? openDashboardListDrawer('job', dash.date, shown, { job: el.dataset.value, vendor: el.dataset.vendor })
        : openWorkforceListDrawer(el.dataset.kind, el.dataset.value))));
      body.querySelectorAll('[data-list]').forEach(el => bindActivate(el, () => openDashboardListDrawer(el.dataset.list, dash.date, shown)));
      document.getElementById('dlAttendance').onclick = async () => {
        const to = new Date().toISOString().slice(0, 10);
        const from = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
        try { downloadBlob(await apiBlob(`/reports/attendance.xlsx?from=${from}&to=${to}`), `attendance-${from}-to-${to}.xlsx`); }
        catch (e) { toast(e.message, 'error'); }
      };
      document.getElementById('dlMuster').onclick = async () => {
        try { downloadBlob(await apiBlob('/reports/muster.xlsx'), 'muster-roll.xlsx'); }
        catch (e) { toast(e.message, 'error'); }
      };
    } catch (e) { body.innerHTML = `<div class="error-box">${esc(e.message)}</div>`; }
  }
  ['dBrand', 'dLoc', 'dVen', 'dJob'].forEach(id => { document.getElementById(id).onchange = load; });
  load();
}

// ---- Workers ----
async function renderWorkers(content) {
  const canBulkImport = state.permissions.includes('workers.bulk_import');
  // System Admin can import workers in bulk
  // but deliberately not workers.read (no ongoing access to worker data) - so they get
  // only the bulk-import tool here, never the live roster/table.
  if (!state.permissions.includes('workers.read')) {
    content.innerHTML = `
      <h2>Workers</h2>
      <p class="page-sub">Your role sets up worker records but doesn't see the ongoing roster</p>
      ${canBulkImport ? `<div class="actions-row" style="margin-bottom:14px"><button class="btn primary small" id="bulkImportBtn">Bulk import (Excel)</button></div>` : '<div class="empty">Nothing to do here</div>'}`;
    const bulkBtn0 = document.getElementById('bulkImportBtn');
    if (bulkBtn0) bulkBtn0.onclick = () => openBulkImportDrawer(null);
    return;
  }
  let filterOpts = { locations: [], vendors: [], jobs: [] };
  try { filterOpts = await api('/reports/filters'); } catch (e) { /* non-fatal */ }
  content.innerHTML = `
    <h2>Workers</h2>
    <p class="page-sub">Within your scope</p>
    <div class="actions-row" style="margin-bottom:14px">
      ${canBulkImport ? `<button class="btn secondary small" id="bulkImportBtn">Bulk import (Excel)</button>` : ''}
      <button class="btn secondary small" id="workersExportBtn">Export (Excel)</button>
    </div>
    <div class="filter-bar">
      <div class="field"><label>Status</label>
        <select id="statusFilter">
          <option value="">All</option>
          <option value="draft">Draft (incomplete)</option>
          <option value="pending_admin">Pending admin check</option>
          <option value="pending">Pending HR approval</option>
          <option value="sent_back">Sent back</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
          <option value="exited">Exited</option>
        </select>
      </div>
      <div class="field"><label>Location</label><select id="locFilter"><option value="">All</option>${filterOpts.locations.map(l => `<option value="${esc(l.name)}">${esc(l.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Vendor</label><select id="venFilter"><option value="">All</option>${filterOpts.vendors.map(v => `<option value="${esc(v.name)}">${esc(v.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Job</label><select id="jobFilter"><option value="">All</option>${filterOpts.jobs.map(j => `<option value="${esc(j.name)}">${esc(j.name)}</option>`).join('')}</select></div>
      <div class="field" style="flex:1"><label>Search</label><input id="searchBox" placeholder="Name or mobile" /></div>
    </div>
    <div class="table-wrap"><table class="data" id="workersTable"><thead><tr><th>Worker</th><th>Vendor</th><th>Site</th><th>Department</th><th>Status</th></tr></thead><tbody><tr><td colspan="5" class="empty">Loading…</td></tr></tbody></table></div>`;
  let all = [];
  async function load() {
    const status = document.getElementById('statusFilter').value;
    try { all = await api('/workers' + (status ? `?status=${encodeURIComponent(status)}` : '')); resetPager(document.querySelector('#workersTable tbody')); renderRows(); }
    catch (e) { document.querySelector('#workersTable tbody').innerHTML = emptyRow(5, e.message); }
  }
  const WORKERS_PAGE_SIZE = 25;
  function renderRows() {
    const q = document.getElementById('searchBox').value.trim().toLowerCase();
    const loc = document.getElementById('locFilter').value;
    const ven = document.getElementById('venFilter').value;
    const job = document.getElementById('jobFilter').value;
    const rows = all.filter(w =>
      (!q || (w.name || '').toLowerCase().includes(q) || (w.mobile || '').includes(q)) &&
      (!loc || w.location_name === loc) && (!ven || w.vendor_name === ven) && (!job || w.designation === job));
    const tbody = document.querySelector('#workersTable tbody');
    const { pageRows, page, totalPages } = pageOf(tbody, rows, WORKERS_PAGE_SIZE);
    tbody.innerHTML = pageRows.map(w => `<tr class="clickable" tabindex="0" role="button" data-id="${esc(w.id)}"><td>${personCell(w.name, w.mobile, w.access_blocked ? ' 🔒' : '')}</td><td>${val(w.vendor_name)}</td><td>${val(w.location_name)}</td><td>${val(w.designation)}</td><td>${badge(w.status)}</td></tr>`).join('') || emptyRow(5, 'No workers found');
    tbody.querySelectorAll('tr[data-id]').forEach(tr => bindActivate(tr, () => openWorkerDrawer(tr.dataset.id, load)));
    renderPager(tbody, rows.length, page, totalPages, WORKERS_PAGE_SIZE, renderRows);
  }
  document.getElementById('statusFilter').onchange = load;
  ['locFilter', 'venFilter', 'jobFilter'].forEach(id => { document.getElementById(id).onchange = () => { resetPager(document.querySelector('#workersTable tbody')); renderRows(); }; });
  document.getElementById('searchBox').oninput = () => { resetPager(document.querySelector('#workersTable tbody')); renderRows(); };
  const bulkBtn = document.getElementById('bulkImportBtn');
  if (bulkBtn) bulkBtn.onclick = () => openBulkImportDrawer(load);
  // Exports exactly what's on screen right now — same status/location/vendor/job/search
  // filters — so HR can match it against an external vendor roster/PDF.
  document.getElementById('workersExportBtn').onclick = async (e) => {
    const btn = e.currentTarget;
    const params = new URLSearchParams();
    const status = document.getElementById('statusFilter').value; if (status) params.set('status', status);
    const loc = document.getElementById('locFilter').value; if (loc) params.set('location', loc);
    const ven = document.getElementById('venFilter').value; if (ven) params.set('vendor', ven);
    const job = document.getElementById('jobFilter').value; if (job) params.set('job', job);
    const q = document.getElementById('searchBox').value.trim(); if (q) params.set('q', q);
    btn.disabled = true; btn.textContent = 'Exporting…';
    try { downloadBlob(await apiBlob('/workers/export.xlsx' + (params.toString() ? '?' + params.toString() : '')), 'workers-export.xlsx'); }
    catch (err) { toast(err.message, 'error'); }
    finally { btn.disabled = false; btn.textContent = 'Export (Excel)'; }
  };
  load();
}

// Bulk-add many workers from one Excel file: download the template, fill it (name,
// mobile, vendor, site, job — the same fields the one-by-one "add worker" form takes),
// upload it back. Two-step like the rest of the app's risky actions: preview shows
// exactly what will be created/skipped before anything is written, then commit.
async function openBulkImportDrawer(onChange) {
  const overlay = document.createElement('div'); overlay.className = 'overlay';
  overlay.innerHTML = `<div class="drawer drawer-wide"><button class="close">&times;</button>
    <h2>Bulk import workers</h2>
    <p class="page-sub">Name and mobile are required. Vendor, site and job are matched by exact name; date of joining, qualification, experience, emergency contact and vendor code are optional. Aadhaar last-4 (optional, never the full number) is cross-checked once the worker verifies on their own phone — a mismatch doesn't block them, just flags the record for HR to review before approving. Each worker still has to verify their own Aadhaar + PAN themselves.</p>
    <div class="actions-row" style="margin-bottom:16px">
      <button type="button" class="btn secondary small" id="biTemplate">Download template (.xlsx)</button>
      <label class="btn primary small" style="cursor:pointer">Choose file<input type="file" id="biFile" accept=".xlsx" style="display:none" /></label>
    </div>
    <div id="biBody"></div>
  </div>`;
  document.body.appendChild(overlay);
  overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
  overlay.querySelector('.close').onclick = () => overlay.remove();

  document.getElementById('biTemplate').onclick = async () => {
    try { downloadBlob(await apiBlob('/workers/bulk-import/template.xlsx'), 'worker-bulk-import-template.xlsx'); }
    catch (e) { toast(e.message, 'error'); }
  };

  let previewRows = [];
  document.getElementById('biFile').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const body = document.getElementById('biBody');
    body.innerHTML = '<div class="empty">Reading file…</div>';
    try {
      const fileBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
        reader.onerror = () => reject(new Error('Could not read the file'));
        reader.readAsDataURL(file);
      });
      const r = await api('/workers/bulk-import/preview', { method: 'POST', body: { fileBase64 } });
      previewRows = r.rows;
      body.innerHTML = `
        <div class="stat-row" style="margin-bottom:14px">
          ${statCard(r.counts.ok, 'Ready to import', 'users', 'accent')}
          ${statCard(r.counts.duplicate, 'Already registered', 'alert', 'warn')}
          ${statCard(r.counts.error, 'Need fixing', 'alert', 'bad')}
        </div>
        <div class="table-wrap"><table class="data"><thead><tr><th>Row</th><th>Name</th><th>Mobile</th><th>Vendor</th><th>Site</th><th>Job</th><th>Status</th></tr></thead>
        <tbody>${r.rows.map(row => `<tr><td class="cell-sub">${row.rowNumber}</td><td class="cell-main">${val(row.name)}</td><td>${val(row.mobile)}</td><td>${val(row.vendor)}</td><td>${val(row.location)}</td><td>${val(row.job)}</td>
          <td>${row.status === 'ok' ? badge('approved') : row.status === 'duplicate' ? badge('pending') : badge('rejected')}${row.errors.length ? `<div class="muted" style="font-size:11.5px;margin-top:2px">${esc(row.errors.join('; '))}</div>` : ''}</td></tr>`).join('')}</tbody></table></div>
        <div class="actions-row" style="margin-top:16px">
          <button type="button" class="btn primary" id="biCommit" ${r.counts.ok ? '' : 'disabled'}>Import ${r.counts.ok} worker${r.counts.ok === 1 ? '' : 's'}</button>
        </div>`;
      const commitBtn = document.getElementById('biCommit');
      if (commitBtn) commitBtn.onclick = async () => {
        const okRows = previewRows.filter(row => row.status === 'ok');
        if (!await openConfirmDialog(`Import ${okRows.length} worker${okRows.length === 1 ? '' : 's'}? Each one still has to verify Aadhaar + PAN on their own phone before they can punch in.`, { confirmLabel: 'Import' })) return;
        commitBtn.disabled = true; commitBtn.textContent = 'Importing…';
        try {
          const res = await api('/workers/bulk-import/commit', { method: 'POST', body: { rows: okRows } });
          toast(`${res.created} worker(s) imported${res.failures.length ? `, ${res.failures.length} failed` : ''}`, res.failures.length ? 'error' : 'success');
          overlay.remove(); onChange && onChange();
        } catch (err) { toast(err.message, 'error'); commitBtn.disabled = false; commitBtn.textContent = `Import ${okRows.length} worker${okRows.length === 1 ? '' : 's'}`; }
      };
    } catch (err) { body.innerHTML = `<div class="error-box">${esc(err.message)}</div>`; }
  };
}

// "Who's where" drill-down from the Dashboard's by-location / by-vendor tables — every
// worker (any status) matching that location or vendor name, so a total-headcount click
// shows exactly who makes up that number, not just the active ones.
// The people (or blocked attempts) behind one dashboard number. Mirrors the counting rules
// and filters of dashboard() in src/services/reports.js, so list and number agree.
const DASH_LISTS = {
  active: { title: 'Active workers', note: 'approved and not exited', none: 'No active workers' },
  punchedIn: { title: 'Punched in today', note: 'accepted punch-in', none: 'No one has punched in yet' },
  stillIn: { title: 'Still on site', note: 'punched in, not punched out yet', none: 'No one is on site right now' },
  notPunched: { title: 'Not punched in', note: 'active, no accepted punch-in', none: 'Everyone has punched in' },
  pending: { title: 'Pending approvals', note: 'waiting for the admin check or HR approval', none: 'Nothing is waiting for approval' },
  blocked: { title: 'Blocked attempts', note: 'punches the system refused', none: 'No blocked attempts' },
  job: { note: 'active workers', none: 'No active workers' },
};
async function openDashboardListDrawer(list, date, filters, dept) {
  const def = DASH_LISTS[list];
  const overlay = document.createElement('div'); overlay.className = 'overlay';
  overlay.innerHTML = `<div class="drawer drawer-wide"><button class="close">&times;</button>
    <h2 style="margin-bottom:2px">${esc(dept ? (dept.job === '—' ? 'No department set' : dept.job) : def.title)}</h2>
    <div data-body><div class="empty">Loading…</div></div></div>`;
  document.body.appendChild(overlay);
  overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
  overlay.querySelector('.close').onclick = () => overlay.remove();
  const bodyEl = overlay.querySelector('[data-body]');
  try {
    const PUNCH_LIMIT = 1000; // the most the API returns in one call
    const usesPunches = ['punchedIn', 'stillIn', 'notPunched', 'blocked'].includes(list);
    const [all, punches, locations] = await Promise.all([
      api('/workers'),
      usesPunches ? api(`/punches?${new URLSearchParams({ date, result: list === 'blocked' ? 'blocked' : 'ok', limit: PUNCH_LIMIT })}`) : [],
      filters.brand ? api('/reports/filters').then(f => f.locations) : [],
    ]);
    const brandSites = new Set(locations.filter(l => l.brand === filters.brand).map(l => l.id));
    const inFilter = all.filter(w => (!filters.brand || brandSites.has(w.location_id)) && (!filters.locationId || w.location_id === filters.locationId)
      && (!filters.vendorId || w.vendor_id === filters.vendorId) && (!filters.jobId || w.job_id === filters.jobId));
    const active = inFilter.filter(w => w.status === 'approved');
    const ins = new Map(), outs = new Map();
    for (const p of punches) if (p.result === 'ok') (p.type === 'in' ? ins : outs).set(p.worker_id, p.ts);
    let rows;
    if (list === 'pending') rows = inFilter.filter(w => ['pending_admin', 'pending'].includes(w.status));
    else if (list === 'punchedIn') rows = active.filter(w => ins.has(w.id));
    else if (list === 'stillIn') rows = active.filter(w => ins.has(w.id) && !outs.has(w.id));
    else if (list === 'notPunched') rows = active.filter(w => !ins.has(w.id));
    else if (list === 'job') rows = active.filter(w => (w.designation || '—') === dept.job && (w.vendor_name || '—') === dept.vendor);
    else if (list === 'blocked') { const byId = new Map(active.map(w => [w.id, w])); rows = punches.filter(p => byId.has(p.worker_id)).map(p => ({ ...byId.get(p.worker_id), punch: p })); }
    else rows = active;
    if (list !== 'blocked') rows.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    const showTimes = list === 'punchedIn' || list === 'stillIn';
    const cols = list === 'blocked' ? ['Worker', 'Time', 'Punch', 'Reason'] : ['Worker', dept ? 'Site' : 'Vendor and site', ...(dept ? [] : ['Department']), ...(showTimes ? ['In', ...(list === 'punchedIn' ? ['Out'] : [])] : ['Status'])];
    const place = (w) => [dept ? null : w.vendor_name, w.location_name].filter(Boolean).join(' · ');
    const cells = (w) => list === 'blocked'
      ? `<td class="t-nowrap">${esc(fmtTime(w.punch.ts))}</td><td class="t-nowrap">${w.punch.type === 'in' ? 'Punch in' : 'Punch out'}</td><td>${val(reasonText(w.punch.reason || w.punch.face_match_note))}</td>`
      : `<td>${val(place(w))}</td>${dept ? '' : `<td>${val(w.designation)}</td>`}${showTimes ? `<td class="t-nowrap">${esc(fmtTime(ins.get(w.id)))}</td>${list === 'punchedIn' ? `<td class="t-nowrap">${outs.has(w.id) ? esc(fmtTime(outs.get(w.id))) : NO_VALUE}</td>` : ''}` : `<td>${badge(w.status)}</td>`}`;
    const count = `${rows.length} ${list === 'blocked' ? 'attempt' : 'worker'}${rows.length === 1 ? '' : 's'}`;
    bodyEl.innerHTML = `
      <p class="page-sub">${esc([count, dept ? `vendor ${dept.vendor}` : '', def.note, usesPunches ? dayText(date) : ''].filter(Boolean).join(' · '))}</p>
      ${Object.keys(filters).length ? '<p class="hint" style="margin:-12px 0 16px">Only workers matching the dashboard filters.</p>' : ''}
      ${punches.length >= PUNCH_LIMIT ? `<div class="error-box">Only the latest ${PUNCH_LIMIT} punches of the day could be loaded, so this list may not match the dashboard number.</div>` : ''}
      <div class="table-wrap"><table class="data"><thead><tr>${cols.map(c => `<th>${c}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(w => `<tr class="clickable" tabindex="0" role="button" data-id="${esc(w.id)}"><td>${personCell(w.name, w.mobile)}</td>${cells(w)}</tr>`).join('') || emptyRow(cols.length, def.none)}</tbody></table></div>`;
    bodyEl.querySelectorAll('tr[data-id]').forEach(tr => bindActivate(tr, () => openWorkerDrawer(tr.dataset.id)));
  } catch (e) { bodyEl.innerHTML = `<div class="error-box" style="margin-top:14px">${esc(e.message)}</div>`; }
}

async function openWorkforceListDrawer(kind, value) {
  const overlay = document.createElement('div'); overlay.className = 'overlay';
  overlay.innerHTML = `<div class="drawer drawer-wide"><button class="close">&times;</button><div class="empty">Loading…</div></div>`;
  document.body.appendChild(overlay);
  overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
  overlay.querySelector('.close').onclick = () => overlay.remove();
  try {
    const all = await api('/workers');
    const field = kind === 'vendor' ? 'vendor_name' : 'location_name';
    const rows = all.filter(w => (w[field] || '—') === value).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    overlay.querySelector('.drawer').innerHTML = `
      <button class="close">&times;</button>
      <h2 style="margin-bottom:2px">${esc(value)}</h2>
      <p class="page-sub">${rows.length} worker${rows.length === 1 ? '' : 's'} — ${kind === 'vendor' ? 'this vendor' : 'this location'}</p>
      <div class="table-wrap"><table class="data"><thead><tr><th>Worker</th><th>${kind === 'vendor' ? 'Location' : 'Vendor'}</th><th>Department</th><th>Status</th></tr></thead>
      <tbody>${rows.map(w => `<tr class="clickable" tabindex="0" role="button" data-id="${esc(w.id)}"><td>${personCell(w.name, w.mobile)}</td><td>${val(kind === 'vendor' ? w.location_name : w.vendor_name)}</td><td>${val(w.designation)}</td><td>${badge(w.status)}</td></tr>`).join('') || emptyRow(4, 'No workers found')}</tbody></table></div>`;
    overlay.querySelector('.close').onclick = () => overlay.remove();
    overlay.querySelectorAll('tr[data-id]').forEach(tr => bindActivate(tr, () => openWorkerDrawer(tr.dataset.id)));
  } catch (e) { overlay.querySelector('.drawer').innerHTML = `<button class="close">&times;</button><div class="error-box">${esc(e.message)}</div>`; overlay.querySelector('.close').onclick = () => overlay.remove(); }
}

async function openWorkerDrawer(id, onChange) {
  const overlay = document.createElement('div'); overlay.className = 'overlay';
  overlay.innerHTML = `<div class="drawer"><button class="close">&times;</button><div class="empty">Loading…</div></div>`;
  document.body.appendChild(overlay);
  overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
  overlay.querySelector('.close').onclick = () => overlay.remove();
  try {
    const w = await api(`/workers/${id}`);
    const canApprove = state.permissions.includes('workers.approve');
    const canFirstApprove = state.permissions.includes('workers.first_approve');
    const canManage = state.permissions.includes('workers.manage');
    const canAssistIn = state.permissions.includes('punches.assist_in') && w.status === 'approved' && !w.access_blocked && !w.blacklisted;
    const canSendBackOrReject = (canApprove && w.status === 'pending') || (canFirstApprove && w.status === 'pending_admin');
    const docs = [
      { label: 'Photo', url: w.photo_data_url },
      { label: 'Aadhaar photo', url: w.aadhaar_photo_url },
      { label: 'Reference photo', url: w.reference_photo_url },
      { label: 'PAN card', url: w.pan_photo_data_url },
      { label: 'Bank passbook', url: w.bank_passbook_data_url },
    ].filter(d => d.url);
    const docsHtml = docs.length ? `<div class="doc-grid">${docs.map(d => `<a class="doc-thumb" href="${esc(d.url)}" target="_blank" rel="noopener" title="Open full size"><img src="${esc(d.url)}" alt="${esc(d.label)}" /><span class="doc-label">${esc(d.label)}</span></a>`).join('')}</div>` : '';
    overlay.querySelector('.drawer').innerHTML = `
      <button class="close">&times;</button>
      <h2 style="margin-bottom:6px">${esc(w.name || 'Worker')}</h2>
      ${badge(w.status)}
      ${w.aadhaar_last4_mismatch ? `<div class="error-box" style="margin-top:10px">⚠️ Aadhaar last-4 entered at bulk import doesn't match the Aadhaar verified via DigiLocker — compare and resolve before approving.</div>` : ''}
      ${w.access_blocked ? `<div class="error-box" style="margin-top:10px">🔒 Access blocked — can't log in from the app${w.access_blocked_reason ? `: ${esc(w.access_blocked_reason)}` : ''}</div>` : ''}
      ${w.pan_number && !w.pan_verified ? `<div class="error-box" style="margin-top:10px">🪪 PAN not yet verified — no automated check is available (DigiLocker didn't confirm it). Compare the PAN card photo above against the Aadhaar name, then use "Verify PAN" below.${w.pan_ocr_name ? ` OCR read: <b>${esc(w.pan_ocr_name)}</b>.` : ''}${w.pan_tamper_note ? ` ⚠️ Tamper flag: ${esc(w.pan_tamper_note)}` : ''}</div>` : ''}
      ${docsHtml}
      <dl class="kv">
        <dt>Mobile</dt><dd>${esc(w.mobile || '—')}</dd>
        <dt>Vendor</dt><dd>${esc(w.vendor ? w.vendor.name : '—')}${w.vendor_code ? ` (code: ${esc(w.vendor_code)})` : ''}</dd>
        <dt>Site</dt><dd>${esc(w.location ? w.location.name : '—')}${w.roaming ? ' <span class="muted">(roaming — can punch in at any site)</span>' : ''}</dd>
        <dt>Designation</dt><dd>${esc(w.designation || '—')}</dd>
        <dt>Date of joining</dt><dd>${esc(w.doj || '—')}</dd>
        <dt>Qualification</dt><dd>${esc(EDUCATION_LABELS[w.qualification] || w.qualification || '—')}</dd>
        <dt>Experience</dt><dd>${esc(EXPERIENCE_LABELS[w.experience] || w.experience || '—')}</dd>
        <dt>Emergency contact</dt><dd>${esc(w.emergency_contact || '—')}</dd>
        <dt>Aadhaar</dt><dd>${esc(w.aadhaar_masked || (w.aadhaar_verified ? 'verified' : 'not verified'))}${w.expected_aadhaar_last4 ? ` <span class="muted">(HR entered at import: …${esc(w.expected_aadhaar_last4)})</span>` : ''}</dd>
        <dt>PAN</dt><dd>${esc(w.pan_number || (w.pan_verified ? 'verified' : 'not verified'))}</dd>
        <dt>Reporting mgr</dt><dd>${esc(w.reporting_manager_name || '—')}${w.reporting_manager_email ? ` (${esc(w.reporting_manager_email)})` : ''}</dd>
        ${w.send_back_reason ? `<dt>Sent back</dt><dd>${esc(w.send_back_reason)}</dd>` : ''}
        ${w.reject_reason ? `<dt>Rejected</dt><dd>${esc(w.reject_reason)}</dd>` : ''}
      </dl>
      <div class="actions-row">
        ${canAssistIn ? '<button class="btn primary small" id="actAssistIn">Assist punch-in</button>' : ''}
        ${canFirstApprove && w.status === 'pending_admin' ? `<button class="btn primary small" id="actFirstApprove">First approve</button>` : ''}
        ${canApprove && w.status === 'pending' ? `<button class="btn primary small" id="actApprove">Approve</button>` : ''}
        ${canSendBackOrReject ? `<button class="btn secondary small" id="actSendBack">Send back</button><button class="btn danger small" id="actReject">Reject</button>` : ''}
        ${canManage && w.status === 'approved' ? `<button class="btn secondary small" id="actTransfer">Transfer</button><button class="btn secondary small" id="actResetDevice">Reset device</button><button class="btn danger small" id="actExit">Mark exited</button>` : ''}
        ${canManage && w.status === 'approved' ? (w.roaming ? `<button class="btn secondary small" id="actDisableRoaming">Disable roaming</button>` : `<button class="btn secondary small" id="actEnableRoaming">Enable roaming</button>`) : ''}
        ${canManage && w.pan_number && !w.pan_verified ? `<button class="btn secondary small" id="actVerifyPan">Verify PAN</button>` : ''}
        ${canManage && !w.blacklisted ? (w.access_blocked ? `<button class="btn secondary small" id="actAllowAccess">Allow access</button>` : `<button class="btn danger small" id="actBlockAccess">Block access</button>`) : ''}
        ${canManage && ['draft', 'sent_back', 'rejected', 'exited'].includes(w.status) && !w.blacklisted ? `<button class="btn danger small" id="actDelete">Delete ${esc(w.status === 'draft' ? 'draft' : 'record')}</button>` : ''}
      </div>`;
    overlay.querySelector('.close').onclick = () => overlay.remove();

    if (canAssistIn) overlay.querySelector('#actAssistIn').onclick = () => openAssistedPunch(w);

    const act = async (path, body) => {
      try { await api(`/workers/${id}/${path}`, { method: 'POST', body: body || {} }); toast('Done', 'success'); overlay.remove(); onChange && onChange(); }
      catch (e) { toast(e.message, 'error'); }
    };
    const firstApproveBtn = overlay.querySelector('#actFirstApprove');
    if (firstApproveBtn) firstApproveBtn.onclick = async () => {
      if (!await openConfirmDialog(`Confirm ${w.name || 'this worker'} is who they say they are and actually joined — send on to Central HR for final approval?`, { confirmLabel: 'First approve' })) return;
      await act('first-approve');
    };
    const approveBtn = overlay.querySelector('#actApprove');
    if (approveBtn) approveBtn.onclick = () => openFormDialog('Approve ' + (w.name || 'worker'), [
      { id: 'name', label: 'Reporting manager name', type: 'text', value: w.reporting_manager_name, required: true },
      { id: 'email', label: 'Reporting manager email', type: 'text', value: w.reporting_manager_email, required: true },
    ], async (v) => {
      try {
        await api(`/workers/${id}/approve`, { method: 'POST', body: { reportingManagerName: v.name, reportingManagerEmail: v.email } });
        toast('Approved', 'success'); overlay.remove(); onChange && onChange();
      } catch (e) {
        if (/needs hr review/i.test(e.message)) {
          openFormDialog(e.message, [{ id: 'note', label: 'Note confirming you compared the photos', type: 'text', required: true }], async (v2) => {
            await api(`/workers/${id}/approve`, { method: 'POST', body: { reportingManagerName: v.name, reportingManagerEmail: v.email, faceReviewNote: v2.note } });
            toast('Approved', 'success'); overlay.remove(); onChange && onChange();
          }, 'Approve');
        } else if (/aadhaar last-4/i.test(e.message)) {
          openFormDialog(e.message, [{ id: 'note', label: 'Note confirming you checked the Aadhaar mismatch', type: 'text', required: true }], async (v2) => {
            await api(`/workers/${id}/approve`, { method: 'POST', body: { reportingManagerName: v.name, reportingManagerEmail: v.email, aadhaarMismatchNote: v2.note } });
            toast('Approved', 'success'); overlay.remove(); onChange && onChange();
          }, 'Approve');
        } else throw e;
      }
    }, 'Approve');
    const sb = overlay.querySelector('#actSendBack'); if (sb) sb.onclick = () => openReasonPrompt('Reason to send back to the worker', (reason) => act('send-back', { reason }));
    const rj = overlay.querySelector('#actReject'); if (rj) rj.onclick = () => openReasonPrompt('Reason for rejecting (the worker is told this)', (reason) => act('reject', { reason }));
    const ex = overlay.querySelector('#actExit'); if (ex) ex.onclick = () => openFormDialog(`Mark ${w.name || 'worker'} as exited`, [{ id: 'reason', label: 'Reason', type: 'text', required: true }], async (v) => {
      if (!await openConfirmDialog(`Mark ${w.name} as exited today?`, { danger: true, confirmLabel: 'Mark exited' })) return;
      await act('exit', { exitDate: new Date().toISOString().slice(0, 10), reason: v.reason });
    }, 'Mark exited');
    const rd = overlay.querySelector('#actResetDevice'); if (rd) rd.onclick = () => openReasonPrompt('Reason for resetting this worker\'s bound device (lets them bind a new phone)', (reason) => act('reset-device', { reason }));
    const vp = overlay.querySelector('#actVerifyPan'); if (vp) vp.onclick = () => openReasonPrompt('Note confirming you compared the PAN card photo against the Aadhaar name', (reason) => act('verify-pan', { reason }));
    const blockAcc = overlay.querySelector('#actBlockAccess'); if (blockAcc) blockAcc.onclick = () => openReasonPrompt(`Reason for blocking ${w.name || 'this worker'}'s access — they'll be signed out right away and can't log in until you allow access again`, (reason) => act('access', { blocked: true, reason }));
    const allowAcc = overlay.querySelector('#actAllowAccess'); if (allowAcc) allowAcc.onclick = async () => { if (!await openConfirmDialog(`Allow ${w.name || 'this worker'} to log in again?`, { confirmLabel: 'Allow access' })) return; await act('access', { blocked: false }); };
    const tr = overlay.querySelector('#actTransfer'); if (tr) tr.onclick = () => openTransferForm(id, w, () => { overlay.remove(); onChange && onChange(); });
    const enRoam = overlay.querySelector('#actEnableRoaming'); if (enRoam) enRoam.onclick = async () => { if (!await openConfirmDialog(`Let ${w.name || 'this worker'} punch in from any registered site, not just ${w.location ? w.location.name : 'their assigned one'}?`, { confirmLabel: 'Enable roaming' })) return; await act('roaming', { roaming: true }); };
    const disRoam = overlay.querySelector('#actDisableRoaming'); if (disRoam) disRoam.onclick = async () => { if (!await openConfirmDialog(`Restrict ${w.name || 'this worker'} back to punching in only at ${w.location ? w.location.name : 'their assigned site'}?`, { confirmLabel: 'Disable roaming' })) return; await act('roaming', { roaming: false }); };
    const del = overlay.querySelector('#actDelete'); if (del) del.onclick = () => openFormDialog(`Delete ${esc(w.name || 'this record')}?`, [{ id: 'reason', label: 'Reason (optional)', type: 'text' }], async (v) => {
      if (!await openConfirmDialog(`Permanently delete ${w.name || 'this record'}? This cannot be undone.`, { danger: true, confirmLabel: 'Delete permanently' })) return;
      await api(`/workers/${id}`, { method: 'DELETE', body: { reason: v.reason } });
      toast('Deleted', 'success'); overlay.remove(); onChange && onChange();
    }, 'Delete permanently');
  } catch (e) {
    overlay.querySelector('.drawer').innerHTML = `<button class="close">&times;</button><div class="error-box">${esc(e.message)}</div>`;
    overlay.querySelector('.close').onclick = () => overlay.remove();
  }
}

function openAssistedRoster(onSaved) {
  const dialog = document.createElement('dialog');
  dialog.className = 'assisted-punch-dialog assisted-roster-dialog';
  dialog.setAttribute('aria-labelledby', 'assistedRosterTitle');
  dialog.innerHTML = `
    <div class="assisted-roster-header">
      <h2 id="assistedRosterTitle">Assist punch-in</h2>
      <button type="button" class="btn secondary small" data-close>Close</button>
    </div>
    <div class="field"><label for="assistedSearch">Find a worker</label>
      <input type="search" id="assistedSearch" placeholder="Name, mobile last 4, vendor or site" disabled />
    </div>
    <p class="assisted-roster-status" role="status">Loading your workers…</p>
    <ul class="assisted-roster-list"></ul>`;
  document.body.appendChild(dialog);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  const search = dialog.querySelector('input');
  const list = dialog.querySelector('ul');
  const status = dialog.querySelector('[role="status"]');
  const istTime = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
  dialog.showModal();
  api('/punches/assisted-in/roster').then(roster => {
    if (!dialog.open) return;
    const renderRows = () => {
      const query = search.value.trim().toLowerCase();
      const matching = roster.filter(w => [w.name, w.mobile_last4, w.vendor, w.site].some(value => (value || '').toLowerCase().includes(query)));
      status.textContent = matching.length ? `${matching.length} worker${matching.length === 1 ? '' : 's'} found` : query ? 'No workers match your search.' : 'No approved workers in your team.';
      list.innerHTML = matching.map((w, index) => {
        const detail = [w.site, w.vendor, w.mobile_last4 && `••${w.mobile_last4}`].filter(Boolean).join(' · ');
        const reason = w.punched_in_at ? `Punched in at ${istTime.format(w.punched_in_at)} IST` : !w.site ? 'Site assignment needed' : !w.face_ready ? 'Verified photo needed' : '';
        return `<li>
          <div><strong>${esc(w.name || 'Unnamed worker')}</strong><span>${esc(detail)}</span></div>
          ${reason ? `<span class="assisted-roster-state">${esc(reason)}</span>` : `<button class="btn secondary small" data-worker="${index}" aria-label="Punch in ${esc(w.name || 'worker')}">Punch in</button>`}
        </li>`;
      }).join('');
      list.querySelectorAll('[data-worker]').forEach(button => {
        button.onclick = () => {
          const worker = matching[Number(button.dataset.worker)];
          dialog.close();
          openAssistedPunch(worker, onSaved);
        };
      });
    };
    search.disabled = false;
    search.oninput = renderRows;
    renderRows();
  }).catch(error => { status.textContent = `Could not load workers. ${error.message}`; });
}

function openAssistedPunch(worker, onSaved) {
  const dialog = document.createElement('dialog');
  dialog.className = 'assisted-punch-dialog';
  dialog.innerHTML = `
    <h2 id="assistedPunchTitle">Punch in ${esc(worker.name)}</h2>
    ${worker.site || worker.vendor ? `<p class="assisted-punch-meta">${esc([worker.site, worker.vendor].filter(Boolean).join(' · '))}</p>` : ''}
    <p>At the work site, turn the camera toward the worker and capture their live selfie.</p>
    <video autoplay muted playsinline aria-label="Live camera preview"></video>
    <p role="status">Waiting for camera permission…</p>
    <div class="actions-row">
      <button class="btn primary" type="button" data-submit disabled>Capture and punch in</button>
      <button class="btn secondary" type="button" data-close>Cancel</button>
    </div>`;
  dialog.setAttribute('aria-labelledby', 'assistedPunchTitle');
  document.body.appendChild(dialog);
  dialog.showModal();
  const video = dialog.querySelector('video');
  const status = dialog.querySelector('[role="status"]');
  const submit = dialog.querySelector('[data-submit]');
  const close = dialog.querySelector('[data-close]');
  let stream;
  let saving = false;
  dialog.addEventListener('close', () => {
    stream?.getTracks().forEach(track => track.stop());
    dialog.remove();
  }, { once: true });
  dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
  close.onclick = () => dialog.close();
  video.onplaying = () => {
    submit.disabled = false;
    status.textContent = 'Camera ready.';
  };
  if (!navigator.mediaDevices?.getUserMedia || !navigator.geolocation) {
    status.textContent = 'Open the HTTPS admin portal on a device with camera and location access.';
    return;
  }
  navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false }).then(result => {
    if (!dialog.open) { result.getTracks().forEach(track => track.stop()); return; }
    stream = result;
    video.srcObject = stream;
  }).catch(() => { status.textContent = 'Camera unavailable. Allow camera access and reopen this screen.'; });
  submit.onclick = async () => {
    if (saving || !video.videoWidth) return;
    saving = true;
    submit.disabled = close.disabled = true;
    status.textContent = 'Checking site location…';
    try {
      const { coords } = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }));
      const frame = document.createElement('canvas');
      const scale = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight));
      frame.width = Math.round(video.videoWidth * scale);
      frame.height = Math.round(video.videoHeight * scale);
      frame.getContext('2d').drawImage(video, 0, 0, frame.width, frame.height);
      status.textContent = 'Verifying worker and recording punch…';
      const result = await api('/punches/assisted-in', { method: 'POST', body: {
        workerId: worker.id, lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy, selfieDataUrl: frame.toDataURL('image/jpeg', 0.85),
      } });
      dialog.close();
      toast(`Punch-in saved at ${result.location}`, 'success');
      onSaved?.();
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'Location unavailable. Check permissions and try again at the site.';
      submit.disabled = close.disabled = false;
    } finally {
      saving = false;
    }
  };
}

async function openTransferForm(workerId, worker, onDone) {
  const overlay = document.createElement('div'); overlay.className = 'overlay';
  overlay.innerHTML = `<div class="drawer"><div class="empty">Loading…</div></div>`;
  document.body.appendChild(overlay);
  overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
  const [locations, vendors] = await Promise.all([api('/locations').catch(() => []), api('/vendors').catch(() => [])]);
  const curLoc = worker.location ? worker.location.id : '';
  const curVen = worker.vendor ? worker.vendor.id : '';
  overlay.querySelector('.drawer').innerHTML = `
    <button class="close">&times;</button>
    <h2>Transfer ${esc(worker.name || 'worker')}</h2>
    <form id="trForm">
      <div class="field"><label>Site</label>
        <select id="tr_location">${locations.map(l => `<option value="${esc(l.id)}" ${l.id === curLoc ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>
      </div>
      <div class="field"><label>Vendor</label>
        <select id="tr_vendor">${vendors.map(v => `<option value="${esc(v.id)}" ${v.id === curVen ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select>
      </div>
      <div class="field"><label>Reason</label><input id="tr_reason" required /></div>
      <button class="btn primary block" type="submit">Transfer</button>
    </form>`;
  overlay.querySelector('.close').onclick = () => overlay.remove();
  document.getElementById('trForm').onsubmit = async (e) => {
    e.preventDefault();
    const locationId = document.getElementById('tr_location').value;
    const vendorId = document.getElementById('tr_vendor').value;
    const reason = document.getElementById('tr_reason').value;
    if (locationId === curLoc && vendorId === curVen) { toast('Pick a different site or vendor — nothing to change', 'error'); return; }
    try {
      await api(`/workers/${workerId}/transfer`, { method: 'POST', body: { locationId, vendorId, reason } });
      toast('Transferred', 'success'); overlay.remove(); onDone && onDone();
    } catch (err) { toast(err.message, 'error'); }
  };
}

// ---- Regularisations (missed punch) ----
async function renderRegularisations(content) {
  const canDecide = state.permissions.includes('regularisations.decide');
  let filterOpts = { locations: [], vendors: [] };
  try { filterOpts = await api('/reports/filters'); } catch (e) { /* non-fatal */ }
  content.innerHTML = `
    <h2>Missed Punch Requests</h2>
    <div class="filter-bar">
      <div class="field"><label>Status</label>
        <select id="regStatus"><option value="pending">Pending</option><option value="">All</option><option value="approved">Approved</option><option value="rejected">Rejected</option></select>
      </div>
      <div class="field"><label>Location</label><select id="regLoc"><option value="">All</option>${filterOpts.locations.map(l => `<option value="${esc(l.name)}">${esc(l.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Vendor</label><select id="regVen"><option value="">All</option>${filterOpts.vendors.map(v => `<option value="${esc(v.name)}">${esc(v.name)}</option>`).join('')}</select></div>
    </div>
    ${canDecide ? `<div id="regBulkBar" class="bulk-bar" style="display:none">
      <span id="regBulkCount"></span>
      <button type="button" class="btn primary small" id="regBulkApprove">Approve selected</button>
      <button type="button" class="btn danger small" id="regBulkReject">Reject selected</button>
    </div>` : ''}
    <div class="table-wrap"><table class="data"><thead><tr>${canDecide ? '<th><input type="checkbox" id="regSelectAll" aria-label="Select all pending" /></th>' : ''}<th>Date</th><th>Worker</th><th>Reason</th><th>Raised by</th><th>Status</th>${canDecide ? '<th></th>' : ''}</tr></thead><tbody id="regBody"><tr><td colspan="${canDecide ? 7 : 5}" class="empty">Loading…</td></tr></tbody></table></div>`;
  let workerInfo = {};
  try { (await api('/workers')).forEach(w => { workerInfo[w.id] = w; }); } catch (e) { /* non-fatal */ }
  const cols = canDecide ? 7 : 5;
  // Bulk approve/reject just loops the same single-row `/decide` call this screen already
  // used one row at a time - no new backend endpoint, so every existing validation/audit-log
  // entry still happens per request, just without a click per row (2026-11-21 follow-up to
  // the "approvals should support bulk action" design review).
  function updateRegBulkBar() {
    const bar = document.getElementById('regBulkBar');
    if (!bar) return;
    const n = document.querySelectorAll('#regBody input.reg-sel:checked').length;
    bar.style.display = n ? 'flex' : 'none';
    if (n) document.getElementById('regBulkCount').textContent = `${n} selected`;
  }
  async function regBulkDecide(decision) {
    const ids = [...document.querySelectorAll('#regBody input.reg-sel:checked')].map(cb => cb.dataset.id);
    if (!ids.length) return;
    const verb = decision === 'approved' ? 'Approve' : 'Reject';
    if (!await openConfirmDialog(`${verb} ${ids.length} selected request${ids.length > 1 ? 's' : ''}?`, { confirmLabel: verb })) return;
    let ok = 0; const fails = [];
    for (const id of ids) {
      try { await api(`/regularisations/${id}/decide`, { method: 'POST', body: { decision } }); ok++; }
      catch (e) { fails.push(e.message); }
    }
    toast(fails.length ? `${ok} updated, ${fails.length} failed — ${fails[0]}` : `${ok} updated`, fails.length ? 'error' : 'success');
    load();
  }
  if (canDecide) {
    document.getElementById('regBulkApprove').onclick = () => regBulkDecide('approved');
    document.getElementById('regBulkReject').onclick = () => regBulkDecide('rejected');
  }
  async function load() {
    const status = document.getElementById('regStatus').value;
    const loc = document.getElementById('regLoc').value;
    const ven = document.getElementById('regVen').value;
    try {
      let rows = await api('/regularisations' + (status ? `?status=${encodeURIComponent(status)}` : ''));
      rows = rows.filter(r => {
        const w = workerInfo[r.worker_id];
        return (!loc || (w && w.location_name === loc)) && (!ven || (w && w.vendor_name === ven));
      });
      document.getElementById('regBody').innerHTML = rows.map(r => { const w = workerInfo[r.worker_id]; return `<tr>
        ${canDecide ? `<td>${r.status === 'pending' ? `<input type="checkbox" class="reg-sel" data-id="${esc(r.id)}" />` : ''}</td>` : ''}
        <td class="t-nowrap">${esc(dayText(r.date))}</td><td>${personCell(w ? w.name : r.worker_id, w && [w.vendor_name, w.location_name].filter(Boolean).join(' · '))}</td>
        <td class="t-long">${esc(r.reason)}${r.ai_triage_note ? `<div class="cell-sub">🤖 ${esc(r.ai_triage_note)}</div>` : ''}</td>
        <td>${esc(r.maker)}</td><td>${badge(r.status)}</td>
        ${canDecide ? `<td class="t-actions">${r.status === 'pending' ? `<button class="btn primary small" data-id="${esc(r.id)}" data-d="approved">Approve</button> <button class="btn danger small" data-id="${esc(r.id)}" data-d="rejected">Reject</button>` : ''}</td>` : ''}
      </tr>`; }).join('') || emptyRow(cols, 'No requests');
      document.querySelectorAll('#regBody button[data-id]').forEach(b => b.onclick = async () => {
        try { await api(`/regularisations/${b.dataset.id}/decide`, { method: 'POST', body: { decision: b.dataset.d } }); toast('Updated', 'success'); load(); }
        catch (e) { toast(e.message, 'error'); }
      });
      if (canDecide) {
        document.querySelectorAll('#regBody input.reg-sel').forEach(cb => cb.onchange = updateRegBulkBar);
        const selectAll = document.getElementById('regSelectAll');
        selectAll.checked = false;
        selectAll.onclick = () => { document.querySelectorAll('#regBody input.reg-sel').forEach(cb => { cb.checked = selectAll.checked; }); updateRegBulkBar(); };
        updateRegBulkBar();
      }
    } catch (e) { document.getElementById('regBody').innerHTML = emptyRow(cols, e.message); }
  }
  ['regStatus', 'regLoc', 'regVen'].forEach(id => { document.getElementById(id).onchange = load; });
  load();
}

// ---- Vendor bill ----
async function renderVendorBill(content) {
  const canWrite = state.permissions.includes('billing.write');
  const canLock = state.permissions.includes('attendance.lock');
  const month = new Date().toISOString().slice(0, 7);
  content.innerHTML = `
    <h2>Vendor Bill Check</h2>
    <div class="filter-bar">
      <div class="field"><label>Month</label><input type="month" id="billMonth" value="${month}" /></div>
      <button class="btn secondary small" id="dlBill">Download .xlsx</button>
      ${canLock ? `<button class="btn secondary small" id="lockBtn">…</button>` : ''}
    </div>
    <div class="table-wrap"><table class="data"><thead><tr><th>Vendor</th><th class="t-num">Workers</th><th class="t-num">System days</th><th class="t-num">Invoice days</th><th class="t-num">Gap</th><th>Status</th>${canWrite ? '<th></th>' : ''}</tr></thead><tbody id="billBody"><tr><td colspan="7" class="empty">Loading…</td></tr></tbody></table></div>`;
  async function load() {
    const m = document.getElementById('billMonth').value;
    try {
      const data = await api(`/reports/vendor-bill?month=${m}`);
      if (canLock) {
        const lockBtn = document.getElementById('lockBtn');
        lockBtn.textContent = data.locked ? 'Locked ✓ — unlock' : 'Lock month';
        lockBtn.onclick = async () => {
          try {
            if (data.locked) { openReasonPrompt('Reason to unlock', async (reason) => { await api(`/reports/attendance-lock/${m}`, { method: 'DELETE', body: { reason } }); load(); }); return; }
            if (!await openConfirmDialog(`Lock attendance for ${m}? No more corrections after this.`, { confirmLabel: 'Lock month' })) return;
            await api('/reports/attendance-lock', { method: 'POST', body: { month: m } });
            load();
          } catch (e) { toast(e.message, 'error'); }
        };
      }
      document.getElementById('billBody').innerHTML = data.rows.map(r => `<tr>
        <td>${thingCell(r.vendorName, 'building')}</td><td class="t-num">${r.workers}</td><td class="t-num">${r.systemDays}</td>
        <td class="t-num">${r.invoiceDays == null ? NO_VALUE : r.invoiceDays}</td><td class="t-num">${r.gap == null ? NO_VALUE : r.gap}</td>
        <td>${badge(r.status)}</td>
        ${canWrite ? `<td class="t-actions"><button class="btn secondary small" data-v="${esc(r.vendorId)}">Edit</button></td>` : ''}
      </tr>`).join('') || emptyRow(7, 'No data for this month');
      document.querySelectorAll('#billBody button[data-v]').forEach(b => b.onclick = () => {
        const row = data.rows.find(r => r.vendorId === b.dataset.v);
        openFormDialog(`Vendor invoice — ${row ? row.vendorName : ''}`, [
          { id: 'invoiceDays', label: 'Invoice days', type: 'number', value: row && row.invoiceDays, required: true },
          { id: 'invoiceRef', label: 'Invoice ref (optional)', type: 'text', value: row && row.invoiceRef },
        ], async (v) => {
          await api('/reports/vendor-invoices', { method: 'PUT', body: { vendorId: b.dataset.v, month: m, invoiceDays: Number(v.invoiceDays), invoiceRef: v.invoiceRef } });
          toast('Saved', 'success'); load();
        }, 'Save');
      });
    } catch (e) { document.getElementById('billBody').innerHTML = emptyRow(7, e.message); }
  }
  document.getElementById('billMonth').onchange = load;
  document.getElementById('dlBill').onclick = async () => {
    const m = document.getElementById('billMonth').value;
    try { downloadBlob(await apiBlob(`/reports/vendor-bill.xlsx?month=${m}`), `vendor-bill-${m}.xlsx`); }
    catch (e) { toast(e.message, 'error'); }
  };
  load();
}

// ---- Admin users (System Admin) ----
async function renderUsers(content) {
  content.innerHTML = `
    <h2>Admin Users</h2>
    <p class="page-sub">HR / Finance / MIS / manager logins for this portal</p>
    <div class="actions-row" style="margin-bottom:14px"><button class="btn primary small" id="addUserBtn">+ Add user</button></div>
    <div class="table-wrap"><table class="data"><thead><tr><th>User</th><th>Role</th><th>Scope</th><th>Status</th><th></th></tr></thead><tbody id="usersBody"><tr><td colspan="5" class="empty">Loading…</td></tr></tbody></table></div>`;
  let roles = [];
  try { roles = await api('/admin-users/roles'); } catch (e) { /* non-fatal, form just won't have options */ }
  const [locations, vendors, jobs] = await Promise.all([
    api('/locations').catch(() => []), api('/vendors').catch(() => []), api('/jobs').catch(() => []),
  ]);
  const locName = Object.fromEntries(locations.map(l => [l.id, l.name]));
  const venName = Object.fromEntries(vendors.map(v => [v.id, v.name]));
  const jobName = Object.fromEntries(jobs.map(j => [j.id, j.name]));
  function scopeText(u) {
    if (u.job_id) return `${jobName[u.job_id] || '?'} (every site)`;
    if (u.location_id) return locName[u.location_id] || '?';
    if (u.vendor_id) return venName[u.vendor_id] || '?';
    return '—';
  }
  async function load() {
    try {
      const rows = await api('/admin-users');
      document.getElementById('usersBody').innerHTML = rows.map(u => `<tr>
        <td>${personCell(u.name, u.email)}</td><td>${esc(roleLabel(u.role))}</td><td>${val(scopeText(u))}</td><td>${badge(u.status)}</td>
        <td class="t-actions"><button class="btn secondary small" data-reset="${esc(u.id)}">Reset password</button></td>
      </tr>`).join('') || emptyRow(5, 'No admin users yet');
      document.querySelectorAll('#usersBody button[data-reset]').forEach(b => b.onclick = async () => {
        if (!await openConfirmDialog('Reset this user\'s password to a new temporary one?', { confirmLabel: 'Reset password' })) return;
        try { const r = await api(`/admin-users/${b.dataset.reset}/reset-password`, { method: 'POST', body: {} }); openSecretDialog('New temporary password', r.password, 'Share this with the user — it won\'t be shown again.'); }
        catch (e) { toast(e.message, 'error'); }
      });
    } catch (e) { document.getElementById('usersBody').innerHTML = emptyRow(5, e.message); }
  }
  document.getElementById('addUserBtn').onclick = () => openAddUserForm(roles, load);
  load();
}

async function openAddUserForm(roles, onChange) {
  const overlay = document.createElement('div'); overlay.className = 'overlay';
  const [locations, vendors, jobs] = await Promise.all([
    api('/locations').catch(() => []), api('/vendors').catch(() => []), api('/jobs').catch(() => []),
  ]);
  overlay.innerHTML = `<div class="drawer">
    <button class="close">&times;</button>
    <h2>Add admin user</h2>
    <form id="addUserForm">
      <div class="field"><label>Name</label><input id="nu_name" required /></div>
      <div class="field"><label>Email</label><input id="nu_email" type="email" required /></div>
      <div class="field"><label>Phone (optional)</label><input id="nu_phone" /></div>
      <div class="field"><label>Role</label>
        <select id="nu_role" required>${roles.map(r => `<option value="${esc(r.id)}">${esc(r.label)}</option>`).join('')}</select>
      </div>
      <div class="field" id="nu_locationWrap" style="display:none"><label>Site</label>
        <select id="nu_location"><option value="">Select…</option>${locations.map(l => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('')}</select>
      </div>
      <div class="field" id="nu_jobWrap" style="display:none"><label>Department</label>
        <select id="nu_job"><option value="">Select…</option>${jobs.map(j => `<option value="${esc(j.id)}">${esc(j.name)}</option>`).join('')}</select>
      </div>
      <p class="muted" id="nu_scopeHint" style="display:none;margin:-6px 0 12px">A Team Lead sees either one site's workers (pick a Site) or one department's workers everywhere, across every site and vendor (pick a Department) — not both.</p>
      <div class="field" id="nu_vendorWrap" style="display:none"><label>Vendor</label>
        <select id="nu_vendor"><option value="">Select…</option>${vendors.map(v => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('')}</select>
      </div>
      <div class="field"><label>Temporary password</label><input id="nu_password" required /></div>
      <button type="button" class="btn secondary small" id="nu_suggest" style="margin-bottom:12px">Suggest one</button>
      <button class="btn primary block" type="submit">Create user</button>
    </form>
  </div>`;
  document.body.appendChild(overlay);
  overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
  overlay.querySelector('.close').onclick = () => overlay.remove();
  function syncScopeFields() {
    const role = roles.find(r => r.id === document.getElementById('nu_role').value);
    const locationOrJob = role && role.scope === 'location_or_job';
    document.getElementById('nu_locationWrap').style.display = (role && role.scope === 'location') || locationOrJob ? '' : 'none';
    document.getElementById('nu_jobWrap').style.display = locationOrJob ? '' : 'none';
    document.getElementById('nu_scopeHint').style.display = locationOrJob ? '' : 'none';
    document.getElementById('nu_vendorWrap').style.display = role && role.scope === 'vendor' ? '' : 'none';
  }
  document.getElementById('nu_role').onchange = syncScopeFields; syncScopeFields();
  document.getElementById('nu_suggest').onclick = async () => { try { const r = await api('/admin-users/suggest-password'); document.getElementById('nu_password').value = r.password; } catch (e) { toast(e.message, 'error'); } };
  document.getElementById('addUserForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/admin-users', { method: 'POST', body: {
        name: document.getElementById('nu_name').value, email: document.getElementById('nu_email').value,
        phone: document.getElementById('nu_phone').value || undefined, role: document.getElementById('nu_role').value,
        locationId: document.getElementById('nu_location') ? document.getElementById('nu_location').value || undefined : undefined,
        vendorId: document.getElementById('nu_vendor') ? document.getElementById('nu_vendor').value || undefined : undefined,
        jobId: document.getElementById('nu_job') ? document.getElementById('nu_job').value || undefined : undefined,
        password: document.getElementById('nu_password').value,
      } });
      toast('User created', 'success'); overlay.remove(); onChange && onChange();
    } catch (err) { toast(err.message, 'error'); }
  };
}

// ---- Gate Check (Security's main screen: quick lookup before letting someone in) ----
async function renderGateCheck(content) {
  content.innerHTML = `
    <h2>Gate Check</h2>
    <p class="page-sub">Search by name or the last digits of the mobile number</p>
    <div class="filter-bar"><div class="field" style="flex:1;max-width:360px"><input id="gateQ" placeholder="Type at least 3 characters…" autofocus /></div></div>
    <div id="gateResults"></div>`;
  let t;
  document.getElementById('gateQ').oninput = (e) => {
    clearTimeout(t);
    const q = e.target.value.trim();
    if (q.length < 3) { document.getElementById('gateResults').innerHTML = ''; return; }
    t = setTimeout(async () => {
      try {
        const rows = await api('/workers/gate-check?q=' + encodeURIComponent(q));
        document.getElementById('gateResults').innerHTML = rows.map(r => `
          <div class="card" style="display:flex;gap:14px;align-items:center">
            ${r.photo ? `<img src="${esc(r.photo)}" style="width:56px;height:56px;border-radius:50%;object-fit:cover;flex-shrink:0" />` : '<div style="width:56px;height:56px;border-radius:50%;background:var(--border-soft);flex-shrink:0"></div>'}
            <div style="flex:1">
              <strong>${esc(r.name || '(unnamed)')}</strong> <span class="muted">•••${esc(r.mobileLast4)}</span><br/>
              <span class="muted">${esc(r.designation || '—')} · ${esc(r.vendor || '—')} · ${esc(r.location || '—')}</span>
            </div>
            <span class="badge ${r.entryAllowed ? 'approved' : 'rejected'}">${r.entryAllowed ? 'Allow entry' : 'Do not allow'}</span>
          </div>`).join('') || '<div class="empty">No match</div>';
      } catch (e) { document.getElementById('gateResults').innerHTML = `<div class="error-box">${esc(e.message)}</div>`; }
    }, 300);
  };
}

// ---- Attendance: a month-wise worker × day grid by default (2026-10-29 feedback: the old
// single-day flat list "wasn't useful" - wanted everyone's names, click through to each
// day's punch-in, month-wise, like a real muster roll). The old day log is still there as
// a second tab, since it's still the right view for "what happened today specifically". ----
async function renderAttendance(content, tab) {
  const canAssist = state.permissions.includes('punches.assist_in');
  tab = tab || (state.user.role === 'vendor_coordinator' || state.user.role === 'site_hr' && canAssist ? 'day' : 'monthly');
  content.innerHTML = `
    <div class="attendance-header">
      <div><h2>Attendance</h2><p class="page-sub">Review worker punches by site and vendor.</p></div>
      <div class="attendance-actions">
        <div class="attendance-nav" role="group" aria-label="Attendance view">
          <button class="btn small" aria-pressed="${tab === 'day'}" data-tab="day">Daily punches</button>
          <button class="btn small" aria-pressed="${tab === 'monthly'}" data-tab="monthly">Monthly muster</button>
        </div>
        ${canAssist ? '<button type="button" class="btn primary" id="attAssistIn">Assist punch-in</button>' : ''}
      </div>
    </div>
    <div id="attTabBody"></div>`;
  content.querySelectorAll('button[data-tab]').forEach(b => b.onclick = () => renderAttendance(content, b.dataset.tab));
  if (canAssist) content.querySelector('#attAssistIn').onclick = () => openAssistedRoster(() => {
    if (tab === 'day') content.querySelector('#attRefresh')?.click();
  });
  const body = document.getElementById('attTabBody');
  if (tab === 'day') return renderAttendanceDayLog(body);
  return renderAttendanceMonthly(body);
}

async function renderAttendanceDayLog(body) {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata', dateStyle: 'short' }).format(Date.now());
  const punchTime = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
  let filterOpts = { locations: [], vendors: [] };
  let filtersUnavailable = false;
  try { filterOpts = await api('/reports/filters'); } catch (e) { filtersUnavailable = true; }
  const locations = new Map(filterOpts.locations.map(l => [l.id, l.name]));
  const vendors = new Map(filterOpts.vendors.map(v => [v.id, v.name]));
  body.innerHTML = `
    <div class="filter-bar attendance-filters">
      <div class="field"><label for="attDate">Date (IST)</label><input type="date" id="attDate" value="${today}" required /></div>
      <div class="field"><label for="attVen">Vendor</label><select id="attVen"><option value="">All vendors</option>${filterOpts.vendors.map(v => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('')}</select></div>
      <div class="field"><label for="attLoc">Site</label><select id="attLoc"><option value="">All sites</option>${filterOpts.locations.map(l => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('')}</select></div>
      <div class="field"><label for="attResult">Result</label><select id="attResult"><option value="">All results</option><option value="ok">Accepted</option><option value="blocked">Blocked</option></select></div>
      <button type="button" class="btn secondary small" id="attRefresh">Refresh</button>
    </div>
    ${filtersUnavailable ? '<p class="error-box">Vendor and site filters could not load. Reopen Daily punches to retry.</p>' : ''}
    <p class="attendance-summary" id="attSummary" role="status"></p>
    <div class="table-wrap"><table class="data attendance-table"><thead><tr><th scope="col">Worker</th><th scope="col">Vendor</th><th scope="col">Punch site</th><th scope="col">Time (IST)</th><th scope="col">Punch</th><th scope="col">Result</th><th scope="col">Distance</th><th scope="col">Reason</th></tr></thead><tbody id="attLogBody"></tbody></table></div>`;
  const dateInput = body.querySelector('#attDate');
  const resultSelect = body.querySelector('#attResult');
  const locationSelect = body.querySelector('#attLoc');
  const vendorSelect = body.querySelector('#attVen');
  const logBody = body.querySelector('#attLogBody');
  const summary = body.querySelector('#attSummary');
  const limit = 500;
  let request = 0;
  async function load() {
    const current = ++request;
    const date = dateInput.value;
    summary.textContent = '';
    if (!date) { logBody.innerHTML = emptyRow(8, 'Choose a date to view punches.'); return; }
    const results = resultSelect.value;
    const locationId = locationSelect.value;
    const vendorId = vendorSelect.value;
    const qs = new URLSearchParams({ date, limit, ...(results ? { result: results } : {}), ...(locationId ? { locationId } : {}), ...(vendorId ? { vendorId } : {}) });
    logBody.innerHTML = emptyRow(8, 'Loading punches…');
    try {
      const rows = await api(`/punches?${qs}`);
      if (current !== request) return;
      const punchIns = rows.filter(p => p.result === 'ok' && p.type === 'in').length;
      const punchOuts = rows.filter(p => p.result === 'ok' && p.type === 'out').length;
      const blocked = rows.filter(p => p.result === 'blocked').length;
      summary.textContent = `${punchIns} accepted in · ${punchOuts} accepted out · ${blocked} blocked${rows.length === limit ? ` · Latest ${limit} results shown. Narrow the filters for earlier punches.` : ''}`;
      logBody.innerHTML = rows.map(p => `<tr>
        <td>${personCell(p.worker_name || p.worker_id)}</td><td>${val(vendors.get(p.vendor_id))}</td><td>${val(locations.get(p.location_id))}</td>
        <td class="t-nowrap">${p.ts ? punchTime.format(p.ts) : '—'}</td><td class="t-nowrap">${p.type === 'in' ? 'Punch in' : p.type === 'out' ? 'Punch out' : esc(p.type)}</td>
        <td>${p.result === 'ok' ? '<span class="badge approved">Accepted</span>' : p.result === 'blocked' ? '<span class="badge rejected">Blocked</span>' : badge(p.result)}</td>
        <td class="t-nowrap">${p.distance_m != null ? Math.round(p.distance_m) + ' m' : NO_VALUE}</td><td class="t-long">${val(reasonText(p.reason))}</td>
      </tr>`).join('') || emptyRow(8, 'No punches match these filters.');
    } catch (e) {
      if (current === request) logBody.innerHTML = emptyRow(8, `Could not load punches. ${e.message}`);
    }
  }
  [dateInput, resultSelect, locationSelect, vendorSelect].forEach(field => { field.onchange = load; });
  body.querySelector('#attRefresh').onclick = load;
  load();
}

// Same codes the muster.xlsx export already uses (services/reports.js musterRows) - reused
// as-is, not reinvented, so the website and the Excel export always agree.
const MUSTER_LEGEND = {
  P: { label: 'Present', cls: 'm-p' }, '½': { label: 'Half day', cls: 'm-half' }, M: { label: 'Missed punch-out', cls: 'm-missed' },
  A: { label: 'Absent', cls: 'm-absent' }, O: { label: 'Weekly off', cls: 'm-off' }, R: { label: 'Present (regularised)', cls: 'm-reg' },
  '': { label: 'Not punched yet', cls: 'm-pending' },
};

async function renderAttendanceMonthly(body) {
  const month = new Date().toISOString().slice(0, 7);
  let filterOpts = { locations: [], vendors: [], jobs: [] };
  try { filterOpts = await api('/reports/filters'); } catch (e) { /* non-fatal */ }
  body.innerHTML = `
    <div class="filter-bar">
      <div class="field"><label>Month</label><input type="month" id="mMonth" value="${month}" /></div>
      <div class="field"><label>Location</label><select id="mLoc"><option value="">All</option>${filterOpts.locations.map(l => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Vendor</label><select id="mVen"><option value="">All</option>${filterOpts.vendors.map(v => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Job</label><select id="mJob"><option value="">All</option>${filterOpts.jobs.map(j => `<option value="${esc(j.id)}">${esc(j.name)}</option>`).join('')}</select></div>
      <button class="btn secondary small" id="mDownload">Download .xlsx</button>
    </div>
    <div class="muster-legend">${Object.entries(MUSTER_LEGEND).map(([k, v]) => `<span class="muster-chip ${v.cls}">${esc(k || '—')} ${esc(v.label)}</span>`).join('')}</div>
    <div class="table-wrap" id="musterWrap"><div class="empty">Loading…</div></div>`;
  function filterQs() {
    const p = {};
    const locationId = document.getElementById('mLoc').value; if (locationId) p.locationId = locationId;
    const vendorId = document.getElementById('mVen').value; if (vendorId) p.vendorId = vendorId;
    const jobId = document.getElementById('mJob').value; if (jobId) p.jobId = jobId;
    return new URLSearchParams(p).toString();
  }
  async function load() {
    const m = document.getElementById('mMonth').value;
    const qs = filterQs();
    try {
      const data = await api(`/reports/muster?month=${m}${qs ? `&${qs}` : ''}`);
      const days = Array.from({ length: data.days }, (_, i) => i + 1);
      document.getElementById('musterWrap').innerHTML = `
        <table class="data muster-table">
          <thead><tr><th class="muster-name-col">Worker</th><th class="muster-present-col">Present</th><th class="t-nowrap">Vendor</th><th class="t-nowrap">Site</th>${days.map(d => `<th class="muster-day-col">${d}</th>`).join('')}</tr></thead>
          <tbody>${data.rows.map(r => `<tr>
            <td class="muster-name-col clickable" tabindex="0" role="button" data-mobile="${esc(r.mobile)}">${esc(r.worker)}</td>
            <td class="muster-present-col"><strong>${r.present}</strong></td>
            <td class="t-nowrap">${esc(r.vendor || '—')}</td><td class="t-nowrap">${esc(r.location || '—')}</td>
            ${days.map(d => { const code = r.days[d] ?? ''; const cls = (MUSTER_LEGEND[code] || MUSTER_LEGEND['']).cls; return `<td class="muster-cell ${cls}" title="${esc((MUSTER_LEGEND[code] || MUSTER_LEGEND['']).label)}">${esc(code)}</td>`; }).join('')}
          </tr>`).join('') || `<tr><td colspan="${days.length + 4}" class="empty">No approved workers in scope</td></tr>`}</tbody>
        </table>`;
      document.querySelectorAll('.muster-name-col.clickable').forEach((td, i) => bindActivate(td, () => openWorkerMonthDrawer(data.rows[i], m, data.days)));
    } catch (e) { document.getElementById('musterWrap').innerHTML = `<div class="error-box">${esc(e.message)}</div>`; }
  }
  ['mMonth', 'mLoc', 'mVen', 'mJob'].forEach(id => { document.getElementById(id).onchange = load; });
  document.getElementById('mDownload').onclick = async () => {
    const m = document.getElementById('mMonth').value;
    const qs = filterQs();
    try { downloadBlob(await apiBlob(`/reports/muster.xlsx?month=${m}${qs ? `&${qs}` : ''}`), `muster-roll-${m}.xlsx`); } catch (e) { toast(e.message, 'error'); }
  };
  load();
}

// Clicking a worker's name: a real calendar for that month, not a bare list (2026-10-29
// feedback: the first version - a plain dt/dd list of only the days they punched - "bekar
// h" / felt useless). Every day gets a cell: status colour from the grid's own P/½/M/A/O/R
// code, plus actual in/out times when there's a real punch.
async function openWorkerMonthDrawer(row, month, totalDays) {
  const overlay = document.createElement('div'); overlay.className = 'overlay';
  overlay.innerHTML = `<div class="drawer drawer-wide"><button class="close">&times;</button><div class="empty">Loading…</div></div>`;
  document.body.appendChild(overlay);
  overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
  overlay.querySelector('.close').onclick = () => overlay.remove();
  try {
    const workers = await api('/workers?status=approved');
    const w = workers.find(x => x.mobile === row.mobile);
    const [y, mm] = month.split('-').map(Number);
    const from = new Date(`${month}-01T00:00:00+05:30`).getTime();
    const to = new Date(`${month}-${String(totalDays).padStart(2, '0')}T23:59:59+05:30`).getTime();
    const punches = w ? await api(`/punches?workerId=${w.id}&from=${from}&to=${to + 1}&limit=400`) : [];
    const byDay = {};
    punches.filter(p => p.result === 'ok').forEach(p => {
      const d = Number(todayStr(p.ts).slice(8));
      byDay[d] = byDay[d] || { ins: [], outs: [] };
      (p.type === 'in' ? byDay[d].ins : byDay[d].outs).push(p.ts);
    });
    const firstWeekday = new Date(Date.UTC(y, mm - 1, 1)).getUTCDay();
    const cells = Array(firstWeekday).fill(null).concat(Array.from({ length: totalDays }, (_, i) => i + 1));
    const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    overlay.querySelector('.drawer').innerHTML = `
      <button class="close">&times;</button>
      <h2>${esc(row.worker)}</h2>
      <p class="page-sub">${esc(month)} · ${esc(row.vendor || '—')} · ${esc(row.location || '—')} · <strong>${row.present}</strong> days present</p>
      <div class="cal-grid">
        ${dow.map(l => `<div class="cal-dow">${l}</div>`).join('')}
        ${cells.map(d => {
          if (!d) return '<div class="cal-cell cal-blank"></div>';
          const code = row.days[d] ?? '';
          const info = MUSTER_LEGEND[code] || MUSTER_LEGEND[''];
          const t = byDay[d];
          const timeStr = t ? [t.ins.length ? fmtTime(Math.min(...t.ins)) : null, t.outs.length ? fmtTime(Math.max(...t.outs)) : null].filter(Boolean).join(' – ') : '';
          return `<div class="cal-cell ${info.cls}" title="${esc(info.label)}"><span class="cal-day">${d}</span>${timeStr ? `<span class="cal-time">${esc(timeStr)}</span>` : code ? `<span class="cal-code">${esc(info.label)}</span>` : ''}</div>`;
        }).join('')}
      </div>`;
    overlay.querySelector('.close').onclick = () => overlay.remove();
  } catch (e) {
    overlay.querySelector('.drawer').innerHTML = `<button class="close">&times;</button><div class="error-box">${esc(e.message)}</div>`;
    overlay.querySelector('.close').onclick = () => overlay.remove();
  }
}

// ---- Exceptions (blocked / flagged punches, with reference-photo confirm) ----
async function renderExceptions(content) {
  const canConfirmRef = state.permissions.includes('workers.approve');
  let filterOpts = { locations: [], vendors: [] };
  try { filterOpts = await api('/reports/filters'); } catch (e) { /* non-fatal */ }
  content.innerHTML = `
    <h2>Exceptions</h2>
    <p class="page-sub">Blocked punch attempts, last 14 days</p>
    <div class="filter-bar">
      <div class="field"><label>Location</label><select id="excLoc"><option value="">All</option>${filterOpts.locations.map(l => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Vendor</label><select id="excVen"><option value="">All</option>${filterOpts.vendors.map(v => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('')}</select></div>
    </div>
    <div class="table-wrap"><table class="data"><thead><tr><th>Photo</th><th>Time</th><th>Worker</th><th>Reason</th><th>Risk</th>${canConfirmRef ? '<th></th>' : ''}</tr></thead><tbody id="excBody"><tr><td colspan="6" class="empty">Loading…</td></tr></tbody></table></div>`;
  async function load() {
    const locationId = document.getElementById('excLoc').value;
    const vendorId = document.getElementById('excVen').value;
    const qs = new URLSearchParams({ result: 'blocked', ...(locationId ? { locationId } : {}), ...(vendorId ? { vendorId } : {}) });
    try {
      const rows = await api(`/punches?${qs}`);
      document.getElementById('excBody').innerHTML = rows.map(p => `<tr>
        <td>${p.selfie_data_url ? `<img src="${esc(p.selfie_data_url)}" style="width:40px;height:40px;border-radius:6px;object-fit:cover" />` : '—'}</td>
        <td class="t-nowrap">${whenCell(p.ts)}</td><td class="cell-main">${esc(p.worker_name || p.worker_id)}</td><td class="t-long">${val(reasonText(p.reason || p.face_match_note))}</td><td>${p.risk_score != null ? p.risk_score : NO_VALUE}</td>
        ${canConfirmRef ? `<td class="t-actions">${p.selfie_data_url ? `<button class="btn secondary small" data-w="${esc(p.worker_id)}" data-p="${esc(p.id)}">Set as reference photo</button>` : ''}</td>` : ''}
      </tr>`).join('') || emptyRow(6, 'No blocked attempts in the last 14 days');
      document.querySelectorAll('#excBody button[data-w]').forEach(b => b.onclick = async () => {
        if (!await openConfirmDialog('Confirm this selfie is genuinely this worker, and use it as their reference photo for future face-match checks?', { confirmLabel: 'Confirm and set' })) return;
        try { await api(`/workers/${b.dataset.w}/reference-photo`, { method: 'POST', body: { punchId: b.dataset.p } }); toast('Reference photo updated', 'success'); }
        catch (e) { toast(e.message, 'error'); }
      });
    } catch (e) { document.getElementById('excBody').innerHTML = emptyRow(6, e.message); }
  }
  ['excLoc', 'excVen'].forEach(id => { document.getElementById(id).onchange = load; });
  load();
}

// ---- TimeGuard (pattern-based fraud/anomaly flags - computed client-side from real data,
// same logic as the phone app's HR screen: unusual punch times, geofence-edge patterns,
// overtime risk, high regularisation rate, and two workers punching from ~the same spot). ----
function computeTimeGuardFlags({ workers, locations, punches, regularisations }) {
  const flags = [];
  const now = Date.now();
  const sevenDaysAgo = now - 7 * 86400000, thirtyDaysAgo = now - 30 * 86400000;
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const locById = Object.fromEntries(locations.map(l => [l.id, l]));
  const nameById = Object.fromEntries(workers.map(w => [w.id, w.name || w.mobile]));

  workers.filter(w => w.status === 'approved').forEach(w => {
    const wPunches = punches.filter(p => p.worker_id === w.id && p.result === 'ok');
    const inPunches = wPunches.filter(p => p.type === 'in').sort((a, b) => a.ts - b.ts);
    if (inPunches.length >= 4) {
      const recentIns = inPunches.slice(-10);
      const avgMinute = recentIns.reduce((sum, p) => sum + minutesOfDay(p.ts), 0) / recentIns.length;
      const last = recentIns[recentIns.length - 1], lastMinute = minutesOfDay(last.ts);
      if (last.ts > sevenDaysAgo && Math.abs(lastMinute - avgMinute) > 45) {
        flags.push({ severity: 'warn', workerId: w.id, ts: last.ts, message: `Punched in ${Math.round(Math.abs(lastMinute - avgMinute))} min ${lastMinute > avgMinute ? 'later' : 'earlier'} than usual (average ${fmtMinutes(avgMinute)})` });
      }
    }
    const blocked7d = punches.filter(p => p.worker_id === w.id && p.result === 'blocked' && p.reason === 'outside_geofence' && p.ts > sevenDaysAgo);
    if (blocked7d.length >= 2) flags.push({ severity: 'bad', workerId: w.id, ts: blocked7d[blocked7d.length - 1].ts, message: `${blocked7d.length} outside-geofence attempts in the last 7 days` });
    const loc = locById[w.location_id];
    if (loc) {
      const nearEdge = wPunches.filter(p => p.distance_m != null && p.distance_m > loc.radius * 0.8 && p.distance_m <= loc.radius && p.ts > thirtyDaysAgo);
      if (nearEdge.length >= 3) flags.push({ severity: 'warn', workerId: w.id, ts: nearEdge[nearEdge.length - 1].ts, message: `${nearEdge.length} punches within 80-100% of the geofence radius in 30 days` });
    }
    const regThisMonth = regularisations.filter(r => r.worker_id === w.id && r.created_at >= monthStart.getTime());
    const punchDaysThisMonth = new Set(wPunches.filter(p => p.ts >= monthStart.getTime()).map(p => todayStr(p.ts))).size || 1;
    const regRate = regThisMonth.length / punchDaysThisMonth;
    if (regThisMonth.length >= 2 && regRate > 0.02) flags.push({ severity: 'warn', workerId: w.id, ts: now, message: `${regThisMonth.length} regularisations this month (${Math.round(regRate * 100)}% of days)` });
  });

  const okPunches = punches.filter(p => p.result === 'ok' && p.lat != null).sort((a, b) => a.ts - b.ts);
  for (let i = 0; i < okPunches.length; i++) {
    for (let j = i + 1; j < okPunches.length; j++) {
      const a = okPunches[i], b = okPunches[j];
      if (b.ts - a.ts > 120000) break;
      if (a.worker_id === b.worker_id) continue;
      const d = haversineMeters(a.lat, a.lng, b.lat, b.lng);
      if (d < 5) flags.push({ severity: 'bad', workerId: a.worker_id, ts: b.ts, message: `${esc(nameById[a.worker_id])} and ${esc(nameById[b.worker_id])} punched ${Math.round((b.ts - a.ts) / 1000)}s apart ${d.toFixed(1)}m apart — check for a shared device` });
    }
  }
  return flags.sort((a, b) => b.ts - a.ts);
}
async function renderTimeGuard(content) {
  let filterOpts = { locations: [], vendors: [] };
  try { filterOpts = await api('/reports/filters'); } catch (e) { /* non-fatal */ }
  content.innerHTML = `<h2>TimeGuard</h2><p class="page-sub">Pattern-based flags from the last 30 days — not proof, a prompt to look closer</p>
    <div class="filter-bar">
      <div class="field"><label>Location</label><select id="tgLoc"><option value="">All</option>${filterOpts.locations.map(l => `<option value="${esc(l.name)}">${esc(l.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Vendor</label><select id="tgVen"><option value="">All</option>${filterOpts.vendors.map(v => `<option value="${esc(v.name)}">${esc(v.name)}</option>`).join('')}</select></div>
    </div>
    <div id="tgBody" class="empty">Loading…</div>`;
  try {
    const since = Date.now() - 30 * 86400000;
    const [workers, locations, punches, regularisations] = await Promise.all([
      api('/workers'), api('/locations'), api(`/punches?from=${since}&limit=1000`), api('/regularisations'),
    ]);
    const nameById = Object.fromEntries(workers.map(w => [w.id, w.name || w.mobile]));
    const workerById = Object.fromEntries(workers.map(w => [w.id, w]));
    const allFlags = computeTimeGuardFlags({ workers, locations, punches, regularisations });
    function renderFlags() {
      const loc = document.getElementById('tgLoc').value;
      const ven = document.getElementById('tgVen').value;
      const flags = allFlags.filter(f => {
        const w = workerById[f.workerId];
        return (!loc || (w && w.location_name === loc)) && (!ven || (w && w.vendor_name === ven));
      });
      document.getElementById('tgBody').innerHTML = flags.length ? flags.map(f => `
        <div class="card" style="border-left:4px solid var(--${f.severity === 'bad' ? 'bad' : 'warn'})">
          <strong>${esc(nameById[f.workerId] || f.workerId)}</strong> <span class="muted">· ${fmtDateTime(f.ts)}</span>
          <p style="margin:4px 0 0">${f.message}</p>
        </div>`).join('') : '<div class="empty">No flags right now</div>';
    }
    ['tgLoc', 'tgVen'].forEach(id => { document.getElementById(id).onchange = renderFlags; });
    renderFlags();
  } catch (e) { document.getElementById('tgBody').innerHTML = `<div class="error-box">${esc(e.message)}</div>`; }
}

// ---- Transfer & Exit Requests ----
async function renderRequests(content) {
  const canRaise = state.permissions.includes('requests.raise');
  const canComplete = state.permissions.includes('workers.manage');
  content.innerHTML = `
    <h2>Transfer &amp; Exit Requests</h2>
    <div class="filter-bar">
      <div class="field"><label>Status</label><select id="reqStatus"><option value="">All</option><option value="pending">Pending</option><option value="accepted">Accepted</option><option value="completed">Completed</option><option value="rejected">Rejected</option></select></div>
      <div class="field"><label>Type</label><select id="reqType"><option value="">All</option><option value="transfer">Transfer</option><option value="exit">Exit</option></select></div>
      ${canRaise ? '<button class="btn primary small" id="raiseBtn" style="align-self:flex-end">+ Raise request</button>' : ''}
    </div>
    <div class="table-wrap"><table class="data"><thead><tr><th>Worker</th><th>Type</th><th>Detail</th><th>Reason</th><th>Status</th><th>Raised by</th><th></th></tr></thead><tbody id="reqBody"><tr><td colspan="7" class="empty">Loading…</td></tr></tbody></table></div>`;
  async function load() {
    const status = document.getElementById('reqStatus').value;
    const type = document.getElementById('reqType').value;
    try {
      let rows = await api('/worker-requests');
      rows = rows.filter(r => (!status || r.status === status) && (!type || r.type === type));
      document.getElementById('reqBody').innerHTML = rows.map(r => `<tr>
        <td>${personCell(r.worker_name)}</td><td><span class="tag tag-${r.type === 'transfer' ? 'blue' : 'plain'}">${esc(actionLabel(r.type))}</span></td>
        <td>${r.type === 'transfer' ? `→ ${esc(r.to_location || r.to_vendor || '—')}` : val(dayText(r.exit_date))}</td>
        <td class="t-long">${esc(r.reason)}</td><td>${badge(r.status)}</td><td>${esc(r.raised_by)}</td>
        <td class="t-actions">
          ${r.status === 'pending' && r.type === 'transfer' && canRaise ? `<button class="btn primary small" data-act="accept" data-id="${esc(r.id)}">Accept</button>` : ''}
          ${(r.status === 'accepted' || (r.status === 'pending' && r.type === 'exit')) && canComplete ? `<button class="btn primary small" data-act="complete" data-id="${esc(r.id)}">Complete</button>` : ''}
          ${(r.status === 'pending' || r.status === 'accepted') && canRaise ? `<button class="btn danger small" data-act="reject" data-id="${esc(r.id)}">Reject</button>` : ''}
        </td>
      </tr>`).join('') || emptyRow(7, 'No requests');
      document.querySelectorAll('#reqBody button[data-act]').forEach(b => b.onclick = async () => {
        const id = b.dataset.id, act = b.dataset.act;
        try {
          if (act === 'accept') await api(`/worker-requests/${id}/accept`, { method: 'POST', body: {} });
          else if (act === 'complete') { if (!await openConfirmDialog('Carry out this request now?', { confirmLabel: 'Carry out' })) return; await api(`/worker-requests/${id}/complete`, { method: 'POST', body: {} }); }
          else if (act === 'reject') { openReasonPrompt('Reason for rejecting', async (reason) => { await api(`/worker-requests/${id}/reject`, { method: 'POST', body: { reason } }); toast('Updated', 'success'); load(); }); return; }
          toast('Updated', 'success'); load();
        } catch (e) { toast(e.message, 'error'); }
      });
    } catch (e) { document.getElementById('reqBody').innerHTML = emptyRow(7, e.message); }
  }
  const raiseBtn = document.getElementById('raiseBtn');
  if (raiseBtn) raiseBtn.onclick = () => openRaiseRequestForm(load);
  ['reqStatus', 'reqType'].forEach(id => { document.getElementById(id).onchange = load; });
  load();
}

// Generic small-form dialog, replacing window.prompt()/confirm() shortcuts with something
// that actually matches the rest of the app (dropdowns for pick-one-of-these, not "type the
// exact name" - 2026-10-29 feedback). `fields`: [{id, label, type: 'text'|'number'|'date'|
// 'time'|'select'|'checkbox', value, options: [{value,label}], required, placeholder}].
// onSubmit receives {id: value} and may throw/reject to show an error without closing.
function openFormDialog(title, fields, onSubmit, submitLabel) {
  const overlay = document.createElement('div'); overlay.className = 'overlay';
  const fieldHtml = fields.map(f => {
    const id = `fd_${f.id}`;
    if (f.type === 'select') return `<div class="field"><label>${esc(f.label)}</label><select id="${id}" ${f.required ? 'required' : ''}>${f.options.map(o => `<option value="${esc(o.value)}" ${o.value === f.value ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select></div>`;
    if (f.type === 'checkbox') return `<div class="field"><label><input type="checkbox" id="${id}" ${f.value ? 'checked' : ''} style="width:auto;margin-right:6px" />${esc(f.label)}</label></div>`;
    return `<div class="field"><label>${esc(f.label)}</label><input id="${id}" type="${f.type || 'text'}" value="${esc(f.value == null ? '' : f.value)}" ${f.required ? 'required' : ''} ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''} /></div>`;
  }).join('');
  overlay.innerHTML = `<div class="drawer"><button class="close">&times;</button>
    <h2>${esc(title)}</h2>
    <form id="fdForm">${fieldHtml}<div id="fdErr"></div><button class="btn primary block" type="submit">${esc(submitLabel || 'Submit')}</button></form>
  </div>`;
  document.body.appendChild(overlay);
  overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
  overlay.querySelector('.close').onclick = () => overlay.remove();
  const first = overlay.querySelector('input, select'); if (first) first.focus();
  // Scoped to this dialog's own overlay, not document.getElementById('fdForm') — every
  // dialog shares that id, so a nested dialog (opened from inside another's onSubmit,
  // before the outer one's overlay.remove() has run) would otherwise have its handler
  // attached to the OUTER, about-to-be-removed form instead of the one the user can see,
  // leaving the visible form with no submit handler at all (a plain, unprevented form
  // submit then just reloads the page instead of calling the API).
  overlay.querySelector('#fdForm').onsubmit = async (e) => {
    e.preventDefault();
    const values = {};
    for (const f of fields) { const el = overlay.querySelector('#fd_' + f.id); values[f.id] = f.type === 'checkbox' ? el.checked : el.value; }
    try { await onSubmit(values); overlay.remove(); }
    catch (err) { overlay.querySelector('#fdErr').innerHTML = `<div class="error-box">${esc(err.message)}</div>`; }
  };
  return overlay;
}

// A single required-text-field dialog - thin wrapper over openFormDialog.
function openReasonPrompt(label, onSubmit) {
  openFormDialog(label, [{ id: 'reason', label: 'Reason', type: 'text', required: true }], (v) => onSubmit(v.reason), 'Submit');
}

// Replaces window.confirm() with something styled like the rest of the app. Resolves
// true/false, so call sites just swap `if (!confirm(msg))` for `if (!await openConfirmDialog(msg))`.
function openConfirmDialog(message, opts = {}) {
  return new Promise((resolve) => {
    const overlay = document.createElement('div'); overlay.className = 'overlay center';
    overlay.innerHTML = `<div class="modal">
      <p style="margin:0 0 18px;font-size:14.5px;line-height:1.5">${esc(message)}</p>
      <div class="actions-row" style="justify-content:flex-end">
        <button class="btn secondary small" id="cfNo">Cancel</button>
        <button class="btn ${opts.danger ? 'danger' : 'primary'} small" id="cfYes">${esc(opts.confirmLabel || 'Confirm')}</button>
      </div>
    </div>`;
    document.body.appendChild(overlay);
    const done = (v) => { overlay.remove(); resolve(v); };
    overlay.onclick = (e) => { if (e.target === overlay) done(false); };
    overlay.querySelector('#cfNo').onclick = () => done(false);
    overlay.querySelector('#cfYes').onclick = () => done(true);
    overlay.querySelector('#cfYes').focus();
  });
}

// Replaces window.alert() for a one-time secret (temp password, pairing code) — shown in
// a monospace box with a real Copy button, since a native alert's text often can't be
// reliably selected, and this value "won't be shown again."
function openSecretDialog(title, secret, note) {
  const overlay = document.createElement('div'); overlay.className = 'overlay center';
  overlay.innerHTML = `<div class="modal">
    <h3 style="margin:0 0 12px">${esc(title)}</h3>
    <div class="secret-box">${esc(secret)}</div>
    ${note ? `<p class="muted" style="font-size:12.5px;margin:10px 0 0">${esc(note)}</p>` : ''}
    <div class="actions-row" style="justify-content:flex-end;margin-top:16px">
      <button class="btn secondary small" id="scCopy">Copy</button>
      <button class="btn primary small" id="scClose">Done</button>
    </div>
  </div>`;
  document.body.appendChild(overlay);
  overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
  overlay.querySelector('#scClose').onclick = () => overlay.remove();
  overlay.querySelector('#scCopy').onclick = async () => {
    try { await navigator.clipboard.writeText(secret); toast('Copied', 'success'); }
    catch (e) { toast('Could not copy — select the text manually', 'error'); }
  };
}

async function openRaiseRequestForm(onDone) {
  const overlay = document.createElement('div'); overlay.className = 'overlay';
  overlay.innerHTML = `<div class="drawer"><div class="empty">Loading…</div></div>`;
  document.body.appendChild(overlay);
  overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
  const [workers, locations, vendors] = await Promise.all([
    api('/workers?status=approved').catch(() => []), api('/locations').catch(() => []), api('/vendors').catch(() => []),
  ]);
  overlay.querySelector('.drawer').innerHTML = `
    <button class="close">&times;</button>
    <h2>Raise a transfer or exit request</h2>
    <form id="rrForm">
      <div class="field"><label>Worker</label>
        <select id="rr_worker" required><option value="">Select…</option>${workers.map(w => `<option value="${esc(w.id)}">${esc(w.name)} — ${esc(w.mobile || '')}</option>`).join('')}</select>
      </div>
      <div class="field"><label>Type</label>
        <select id="rr_type"><option value="transfer">Transfer</option><option value="exit">Exit</option></select>
      </div>
      <div id="rr_transferFields">
        <div class="field"><label>New site</label><select id="rr_location"><option value="">Keep current</option>${locations.map(l => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('')}</select></div>
        <div class="field"><label>New vendor</label><select id="rr_vendor"><option value="">Keep current</option>${vendors.map(v => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('')}</select></div>
      </div>
      <div id="rr_exitFields" style="display:none">
        <div class="field"><label>Exit date</label><input type="date" id="rr_exitDate" value="${new Date().toISOString().slice(0, 10)}" /></div>
        <div class="field"><label><input type="checkbox" id="rr_blacklist" style="width:auto;margin-right:6px" />Flag for blacklisting (misconduct)</label></div>
      </div>
      <div class="field"><label>Reason</label><input id="rr_reason" required /></div>
      <button class="btn primary block" type="submit">Raise request</button>
    </form>`;
  overlay.querySelector('.close').onclick = () => overlay.remove();
  const syncFields = () => {
    const isTransfer = document.getElementById('rr_type').value === 'transfer';
    document.getElementById('rr_transferFields').style.display = isTransfer ? '' : 'none';
    document.getElementById('rr_exitFields').style.display = isTransfer ? 'none' : '';
  };
  document.getElementById('rr_type').onchange = syncFields; syncFields();
  document.getElementById('rrForm').onsubmit = async (e) => {
    e.preventDefault();
    const type = document.getElementById('rr_type').value;
    const body = { workerId: document.getElementById('rr_worker').value, type, reason: document.getElementById('rr_reason').value };
    if (type === 'transfer') {
      const loc = document.getElementById('rr_location').value, ven = document.getElementById('rr_vendor').value;
      if (loc) body.toLocationId = loc;
      if (ven) body.toVendorId = ven;
    } else {
      body.exitDate = document.getElementById('rr_exitDate').value || undefined;
      body.blacklist = document.getElementById('rr_blacklist').checked;
    }
    try { await api('/worker-requests', { method: 'POST', body }); toast('Request raised', 'success'); overlay.remove(); onDone && onDone(); }
    catch (err) { toast(err.message, 'error'); }
  };
}

// ---- Reports (Excel downloads with real filters) ----
async function renderReports(content) {
  let filters = { brands: [], locations: [], vendors: [], jobs: [] };
  try { filters = await api('/reports/filters'); } catch (e) { /* non-fatal */ }
  const today = new Date().toISOString().slice(0, 10);
  const monthAgo = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
  const month = new Date().toISOString().slice(0, 7);
  content.innerHTML = `
    <h2>Reports</h2>
    <div class="card">
      <h3>Attendance (date range, max 3 months)</h3>
      <div class="filter-bar">
        <div class="field"><label>From</label><input type="date" id="rFrom" value="${monthAgo}" /></div>
        <div class="field"><label>To</label><input type="date" id="rTo" value="${today}" /></div>
        <div class="field"><label>Location</label><select id="rLoc"><option value="">All</option>${filters.locations.map(l => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('')}</select></div>
        <div class="field"><label>Vendor</label><select id="rVen"><option value="">All</option>${filters.vendors.map(v => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('')}</select></div>
        <div class="field"><label>Job</label><select id="rJob"><option value="">All</option>${filters.jobs.map(j => `<option value="${esc(j.id)}">${esc(j.name)}</option>`).join('')}</select></div>
        <button class="btn primary small" id="dlAtt">Download .xlsx</button>
      </div>
    </div>
    <div class="card">
      <h3>Muster roll (month)</h3>
      <div class="filter-bar">
        <div class="field"><label>Month</label><input type="month" id="rMonth" value="${month}" /></div>
        <div class="field"><label>Location</label><select id="rmLoc"><option value="">All</option>${filters.locations.map(l => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('')}</select></div>
        <div class="field"><label>Vendor</label><select id="rmVen"><option value="">All</option>${filters.vendors.map(v => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('')}</select></div>
        <div class="field"><label>Job</label><select id="rmJob"><option value="">All</option>${filters.jobs.map(j => `<option value="${esc(j.id)}">${esc(j.name)}</option>`).join('')}</select></div>
        <button class="btn primary small" id="dlMuster">Download .xlsx</button>
      </div>
    </div>`;
  document.getElementById('dlAtt').onclick = async () => {
    const from = document.getElementById('rFrom').value, to = document.getElementById('rTo').value;
    const locationId = document.getElementById('rLoc').value, vendorId = document.getElementById('rVen').value, jobId = document.getElementById('rJob').value;
    const qs = new URLSearchParams({ from, to, ...(locationId ? { locationId } : {}), ...(vendorId ? { vendorId } : {}), ...(jobId ? { jobId } : {}) });
    try { downloadBlob(await apiBlob(`/reports/attendance.xlsx?${qs}`), `attendance-${from}-to-${to}.xlsx`); } catch (e) { toast(e.message, 'error'); }
  };
  document.getElementById('dlMuster').onclick = async () => {
    const m = document.getElementById('rMonth').value;
    const locationId = document.getElementById('rmLoc').value, vendorId = document.getElementById('rmVen').value, jobId = document.getElementById('rmJob').value;
    const qs = new URLSearchParams({ month: m, ...(locationId ? { locationId } : {}), ...(vendorId ? { vendorId } : {}), ...(jobId ? { jobId } : {}) });
    try { downloadBlob(await apiBlob(`/reports/muster.xlsx?${qs}`), `muster-roll-${m}.xlsx`); } catch (e) { toast(e.message, 'error'); }
  };
}

// ---- Ask AI ----
async function renderAskAi(content) {
  content.innerHTML = `
    <h2>Ask AI</h2>
    <p class="page-sub">Answers only from data your role can already see</p>
    <div class="card" id="aiThread" style="min-height:200px"></div>
    <div class="filter-bar"><div class="field" style="flex:1"><input id="aiQ" placeholder="e.g. How many workers are pending approval at Narela?" /></div><button class="btn primary small" id="aiSend">Ask</button></div>`;
  const history = [];
  function addBubble(role, text) {
    const div = document.createElement('div');
    div.style.margin = '0 0 12px'; div.style.padding = '10px 12px'; div.style.borderRadius = '8px';
    div.style.background = role === 'user' ? 'var(--primary-tint)' : 'var(--border-soft)';
    div.innerHTML = `<strong>${role === 'user' ? 'You' : 'AI'}:</strong> ${esc(text)}`;
    document.getElementById('aiThread').appendChild(div);
    div.scrollIntoView({ behavior: 'smooth' });
  }
  async function send() {
    const q = document.getElementById('aiQ').value.trim();
    if (!q) return;
    addBubble('user', q);
    document.getElementById('aiQ').value = '';
    try {
      const r = await api('/assistant/ask', { method: 'POST', body: { question: q, history } });
      addBubble('ai', r.answer);
      history.push({ question: q, answer: r.answer });
    } catch (e) { addBubble('ai', e.message); }
  }
  document.getElementById('aiSend').onclick = send;
  document.getElementById('aiQ').onkeydown = (e) => { if (e.key === 'Enter') send(); };
}

// ---- Masters: Vendors / Sites / Jobs (System Admin) ----
async function renderMasters(content, tab) {
  // Central HR has masters.read, not masters.write: view-only vendor list, no Sites/Jobs
  // tabs (those are setup, not HR's job) and no Add/Edit controls (Harpreet, 2026-12-02).
  if (!state.permissions.includes('masters.write')) {
    content.innerHTML = `<h2>Vendors</h2><div id="mastersBody" style="margin-top:16px"></div>`;
    return renderVendorsTab(document.getElementById('mastersBody'), true);
  }
  tab = tab || 'vendors';
  content.innerHTML = `
    <h2>Vendors / Sites / Jobs</h2>
    <div class="filter-bar" style="margin-bottom:0">
      <button class="btn ${tab === 'vendors' ? 'primary' : 'secondary'} small" data-tab="vendors">Vendors</button>
      <button class="btn ${tab === 'locations' ? 'primary' : 'secondary'} small" data-tab="locations">Sites</button>
      <button class="btn ${tab === 'jobs' ? 'primary' : 'secondary'} small" data-tab="jobs">Jobs</button>
    </div>
    <div id="mastersBody" style="margin-top:16px"></div>`;
  content.querySelectorAll('button[data-tab]').forEach(b => b.onclick = () => renderMasters(content, b.dataset.tab));
  const body = document.getElementById('mastersBody');
  if (tab === 'vendors') return renderVendorsTab(body, false);
  if (tab === 'locations') return renderLocationsTab(body);
  return renderJobsTab(body);
}
async function renderVendorsTab(body, readOnly) {
  const cols = readOnly ? 5 : 6;
  body.innerHTML = `<div class="actions-row" style="margin-bottom:12px">${readOnly ? '' : '<button class="btn primary small" id="addVendor">+ Add vendor</button>'}</div>
    <div class="table-wrap"><table class="data"><thead><tr><th>Name</th><th>GSTIN</th><th>Contact</th><th>Phone</th><th>Status</th>${readOnly ? '' : '<th></th>'}</tr></thead><tbody id="vList"><tr><td colspan="${cols}" class="empty">Loading…</td></tr></tbody></table></div>`;
  async function load() {
    try {
      const rows = await api('/vendors');
      document.getElementById('vList').innerHTML = rows.map(v => `<tr><td>${thingCell(v.name, 'building')}</td><td>${val(v.gstin)}</td><td>${val(v.contact_person)}</td><td>${val(v.phone)}</td><td>${badge(v.status)}</td>${readOnly ? '' : `<td class="t-actions"><button class="btn secondary small" data-edit="${esc(v.id)}">Edit</button></td>`}</tr>`).join('') || emptyRow(cols, 'No vendors yet');
      if (!readOnly) document.querySelectorAll('#vList button[data-edit]').forEach(b => b.onclick = () => openVendorForm(rows.find(v => v.id === b.dataset.edit), load));
    } catch (e) { document.getElementById('vList').innerHTML = emptyRow(cols, e.message); }
  }
  if (!readOnly) document.getElementById('addVendor').onclick = () => openVendorForm(null, load);
  load();
}
function openVendorForm(v, onChange) {
  const overlay = document.createElement('div'); overlay.className = 'overlay';
  let dlRequestId = null; // set once a DigiLocker link is created; submitted on save for a not-yet-created vendor
  const panVerified = !!(v && v.contact_pan_verified);
  overlay.innerHTML = `<div class="drawer"><button class="close">&times;</button>
    <h2>${v ? 'Edit vendor' : 'Add vendor'}</h2>
    <form id="vForm">
      <div class="field"><label>Name</label><input id="v_name" value="${esc(v ? v.name : '')}" required /></div>
      <div class="field"><label>GSTIN</label><input id="v_gstin" value="${esc(v ? v.gstin || '' : '')}" /></div>
      <div class="field"><label>PAN</label><input id="v_pan" value="${esc(v ? v.pan || '' : '')}" /></div>
      <div class="field"><label>Contact person</label><input id="v_contact" value="${esc(v ? v.contact_person || '' : '')}" /></div>
      <div class="field">
        <label>Contact person KYC ${panVerified ? '<span class="badge approved" style="margin-left:6px">PAN verified</span>' : ''}</label>
        <div id="v_kycStatus" class="hint" style="margin-bottom:8px">${panVerified ? `PAN ${esc(v.contact_pan_number || '')} — ${esc(v.contact_pan_name || '')}` : 'Not verified yet.'}</div>
        <div id="v_dlArea">
          <button type="button" class="btn secondary small" id="v_dlStart">${panVerified ? 'Re-verify via DigiLocker' : 'Send DigiLocker verification link'}</button>
        </div>
      </div>
      <div class="field"><label>Phone</label><input id="v_phone" value="${esc(v ? v.phone || '' : '')}" /></div>
      <div class="field"><label>Contract start</label><input type="date" id="v_start" value="${esc(v ? v.contract_start || '' : '')}" /></div>
      <div class="field"><label>Contract end</label><input type="date" id="v_end" value="${esc(v ? v.contract_end || '' : '')}" /></div>
      <div class="field"><label>Status</label><select id="v_status"><option value="active" ${v && v.status === 'active' ? 'selected' : ''}>Active</option><option value="inactive" ${v && v.status === 'inactive' ? 'selected' : ''}>Inactive</option></select></div>
      <button class="btn primary block" type="submit">Save</button>
    </form>
    <p class="hint">Contact person KYC (Aadhaar + PAN) goes through the same DigiLocker consent as worker onboarding — they open the link, confirm with their Aadhaar OTP, and the PAN comes back auto-verified. No photo or typed PAN needed.</p>
  </div>`;
  document.body.appendChild(overlay);
  overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
  overlay.querySelector('.close').onclick = () => overlay.remove();

  overlay.querySelector('#v_dlStart').onclick = async () => {
    const startBtn = overlay.querySelector('#v_dlStart');
    startBtn.disabled = true; startBtn.textContent = 'Generating link…';
    try {
      const r = await api('/vendor-kyc/digilocker/init', { method: 'POST', body: v ? { vendorId: v.id } : {} });
      dlRequestId = r.id;
      document.getElementById('v_dlArea').innerHTML = `
        <div class="field" style="margin-bottom:8px"><input id="v_dlLink" value="${esc(r.url)}" readonly /></div>
        <div class="actions-row">
          <button type="button" class="btn secondary small" id="v_dlCopy">Copy link</button>
          <button type="button" class="btn primary small" id="v_dlCheck">Check status</button>
        </div>
        <p class="hint" style="margin-top:6px">Send this link to the contact person (WhatsApp/SMS) — they confirm with their Aadhaar OTP, then come back here and tap "Check status".</p>`;
      document.getElementById('v_dlCopy').onclick = async () => {
        try { await navigator.clipboard.writeText(r.url); toast('Link copied', 'success'); }
        catch (e) { toast('Could not copy — select and copy manually', 'error'); }
      };
      document.getElementById('v_dlCheck').onclick = async () => {
        const checkBtn = document.getElementById('v_dlCheck');
        checkBtn.disabled = true; checkBtn.textContent = 'Checking…';
        try {
          const res = await api(`/vendor-kyc/digilocker/${dlRequestId}/complete`);
          const c = res.contact;
          document.getElementById('v_kycStatus').innerHTML = c.panNumber
            ? `PAN verified: ${esc(c.panNumber)} — ${esc(c.panName || '')}${c.nameMismatch ? ` <span style="color:var(--bad)">(${esc(c.nameMismatch)})</span>` : ''}`
            : `Aadhaar verified (${esc(c.aadhaarMasked || '')})${c.panMasked ? ' — PAN came back masked, ask the contact person to try again' : ' — no PAN returned'}`;
          toast(res.applied ? 'Saved to vendor' : 'Verified — will be saved when you save this vendor', 'success');
        } catch (e) {
          if (e.message && /not finished/i.test(e.message)) toast('Not completed yet — ask the contact person to finish on their end, then check again', 'error');
          else toast(e.message, 'error');
        } finally { checkBtn.disabled = false; checkBtn.textContent = 'Check status'; }
      };
    } catch (e) { toast(e.message, 'error'); }
    finally { startBtn.disabled = false; startBtn.textContent = panVerified ? 'Re-verify via DigiLocker' : 'Send DigiLocker verification link'; }
  };

  document.getElementById('vForm').onsubmit = async (e) => {
    e.preventDefault();
    const body = { name: document.getElementById('v_name').value, gstin: document.getElementById('v_gstin').value || undefined,
      pan: document.getElementById('v_pan').value || undefined, contactPerson: document.getElementById('v_contact').value || undefined,
      phone: document.getElementById('v_phone').value || undefined, contractStart: document.getElementById('v_start').value || undefined,
      contractEnd: document.getElementById('v_end').value || undefined, status: document.getElementById('v_status').value,
      contactDigilockerRequestId: dlRequestId || undefined };
    try {
      if (v) await api(`/vendors/${v.id}`, { method: 'PUT', body }); else await api('/vendors', { method: 'POST', body });
      toast('Saved', 'success'); overlay.remove(); onChange && onChange();
    } catch (err) { toast(err.message, 'error'); }
  };
}
async function renderLocationsTab(body) {
  body.innerHTML = `<div class="actions-row" style="margin-bottom:12px"><button class="btn primary small" id="addLoc">+ Add site</button></div>
    <div class="table-wrap"><table class="data"><thead><tr><th>Name</th><th>Brand</th><th>Radius</th><th></th></tr></thead><tbody id="lList"><tr><td colspan="4" class="empty">Loading…</td></tr></tbody></table></div>`;
  async function load() {
    try {
      const rows = await api('/locations');
      document.getElementById('lList').innerHTML = rows.map(l => `<tr><td>${thingCell(l.name, 'mapPin')}</td><td>${val(l.brand)}</td><td>${l.radius} m</td><td class="t-actions"><button class="btn secondary small" data-edit="${esc(l.id)}">Edit</button></td></tr>`).join('') || emptyRow(4, 'No sites yet');
      document.querySelectorAll('#lList button[data-edit]').forEach(b => b.onclick = () => openLocationForm(rows.find(l => l.id === b.dataset.edit), load));
    } catch (e) { document.getElementById('lList').innerHTML = emptyRow(4, e.message); }
  }
  document.getElementById('addLoc').onclick = () => openLocationForm(null, load);
  load();
}
// Delhi NCR - every TSG site so far is in this region, so a brand new site starts
// centred somewhere useful instead of zoomed out to the whole world (Harpreet, 2026-11-21:
// typing lat/lng by hand "har baar karna padega" was the complaint - click-to-place fixes
// the entering part; the address search below fixes the finding-the-spot part).
const SITE_MAP_DEFAULT = { lat: 28.6139, lng: 77.209 };
function openLocationForm(l, onChange) {
  const overlay = document.createElement('div'); overlay.className = 'overlay';
  const startLat = l ? l.lat : SITE_MAP_DEFAULT.lat, startLng = l ? l.lng : SITE_MAP_DEFAULT.lng;
  overlay.innerHTML = `<div class="drawer"><button class="close">&times;</button>
    <h2>${l ? 'Edit site' : 'Add site'}</h2>
    <form id="lForm">
      <div class="field"><label>Name</label><input id="l_name" value="${esc(l ? l.name : '')}" required /></div>
      <div class="field"><label>Brand</label><input id="l_brand" value="${esc(l ? l.brand || '' : '')}" /></div>
      <div class="field" style="display:flex;gap:8px;align-items:flex-end">
        <div style="flex:1"><label>Search for an address or area</label><input id="l_search" placeholder="e.g. Sector 34, Gurgaon" /></div>
        <button type="button" class="btn secondary small" id="l_searchBtn">Search</button>
      </div>
      <div id="l_results"></div>
      <p class="hint" style="margin:4px 0 10px">Click the map to drop the pin exactly on the site, or drag it. The fields below fill in automatically.</p>
      <div id="l_map" class="map-box"></div>
      <div class="field"><label>Latitude</label><input id="l_lat" type="number" step="any" value="${startLat}" required /></div>
      <div class="field"><label>Longitude</label><input id="l_lng" type="number" step="any" value="${startLng}" required /></div>
      <div class="field"><label>Geofence radius (m)</label><input id="l_radius" type="number" value="${l ? l.radius : 150}" /></div>
      <div class="field"><label>GPS accuracy limit (m)</label><input id="l_accuracy" type="number" value="${l ? l.accuracy_limit : 100}" /></div>
      <button class="btn primary block" type="submit">Save</button>
    </form>
  </div>`;
  document.body.appendChild(overlay);
  overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
  overlay.querySelector('.close').onclick = () => overlay.remove();

  const latEl = document.getElementById('l_lat'), lngEl = document.getElementById('l_lng'), radiusEl = document.getElementById('l_radius');
  const map = L.map('l_map').setView([startLat, startLng], l ? 16 : 11);
  // tile.openstreetmap.org started blocking this app's tile requests (their usage policy
  // doesn't allow production apps hotlinking it directly) - switched to CARTO's free
  // basemap tier, see credentials.env for the key's registration details.
  L.tileLayer('https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=cb1_5dcb_1_fcdacd797e44fca61a113b75', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> © <a href="https://carto.com/attributions">CARTO</a>' }).addTo(map);
  const marker = L.marker([startLat, startLng], { draggable: true }).addTo(map);
  const circle = L.circle([startLat, startLng], { radius: Number(radiusEl.value) || 150, color: '#2f6ca8', fillOpacity: 0.08 }).addTo(map);
  // The drawer's slide-in is still animating when this runs, so Leaflet can measure a
  // zero-width container and lay the tiles out wrong - re-measure once it's settled.
  setTimeout(() => map.invalidateSize(), 150);
  function setPoint(lat, lng, { pan } = {}) {
    lat = Number(lat.toFixed(6)); lng = Number(lng.toFixed(6));
    latEl.value = lat; lngEl.value = lng;
    marker.setLatLng([lat, lng]); circle.setLatLng([lat, lng]);
    if (pan) map.setView([lat, lng], Math.max(map.getZoom(), 16));
  }
  marker.on('dragend', () => { const p = marker.getLatLng(); setPoint(p.lat, p.lng); });
  map.on('click', (e) => setPoint(e.latlng.lat, e.latlng.lng));
  latEl.oninput = lngEl.oninput = () => {
    const lat = Number(latEl.value), lng = Number(lngEl.value);
    if (Number.isFinite(lat) && Number.isFinite(lng)) { marker.setLatLng([lat, lng]); circle.setLatLng([lat, lng]); }
  };
  radiusEl.oninput = () => circle.setRadius(Number(radiusEl.value) || 150);

  async function runSearch() {
    const q = document.getElementById('l_search').value.trim();
    const results = document.getElementById('l_results');
    if (!q) return;
    results.innerHTML = `<p class="hint">Searching…</p>`;
    try {
      // Nominatim's free public API - fine for this volume (a System Admin looking up a
      // handful of new sites, triggered only by an explicit click, never as-you-type).
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=in&q=${encodeURIComponent(q)}`);
      const hits = await res.json();
      if (!hits.length) { results.innerHTML = `<p class="hint">No matches - try a more specific place name, or just click the map.</p>`; return; }
      results.innerHTML = `<div class="card" style="padding:4px;margin:0 0 10px">${hits.map((h, i) => `<div class="bar-row clickable" data-i="${i}" style="padding:8px 10px">${esc(h.display_name)}</div>`).join('')}</div>`;
      results.querySelectorAll('[data-i]').forEach(row => row.onclick = () => { const h = hits[row.dataset.i]; setPoint(Number(h.lat), Number(h.lon), { pan: true }); results.innerHTML = ''; });
    } catch (e) { results.innerHTML = `<p class="hint">Search failed - check your connection, or just click the map.</p>`; }
  }
  document.getElementById('l_searchBtn').onclick = runSearch;
  document.getElementById('l_search').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); runSearch(); } };

  document.getElementById('lForm').onsubmit = async (e) => {
    e.preventDefault();
    const body = { name: document.getElementById('l_name').value, brand: document.getElementById('l_brand').value || undefined,
      lat: Number(latEl.value), lng: Number(lngEl.value),
      radius: Number(radiusEl.value), accuracyLimit: Number(document.getElementById('l_accuracy').value) };
    try {
      if (l) await api(`/locations/${l.id}`, { method: 'PUT', body }); else await api('/locations', { method: 'POST', body });
      toast('Saved', 'success'); overlay.remove(); onChange && onChange();
    } catch (err) { toast(err.message, 'error'); }
  };
}
async function renderJobsTab(body) {
  body.innerHTML = `<div class="actions-row" style="margin-bottom:12px"><button class="btn primary small" id="addJob">+ Add job</button></div>
    <div class="table-wrap"><table class="data"><thead><tr><th>Icon</th><th>Name (English)</th><th>Name (Hindi)</th><th>Status</th><th></th></tr></thead><tbody id="jList"><tr><td colspan="5" class="empty">Loading…</td></tr></tbody></table></div>`;
  async function load() {
    try {
      const rows = await api('/jobs');
      document.getElementById('jList').innerHTML = rows.map(j => `<tr><td><span class="cell-mark square">${j.icon ? esc(j.icon) : svgIcon('briefcase')}</span></td><td class="cell-main">${esc(j.name)}</td><td>${val(j.name_hi)}</td><td><span class="badge ${j.active ? 'approved' : 'rejected'}">${j.active ? 'active' : 'retired'}</span></td><td class="t-actions"><button class="btn secondary small" data-edit="${esc(j.id)}">Edit</button></td></tr>`).join('') || emptyRow(5, 'No jobs yet');
      document.querySelectorAll('#jList button[data-edit]').forEach(b => b.onclick = () => openJobForm(rows.find(j => j.id === b.dataset.edit), load));
    } catch (e) { document.getElementById('jList').innerHTML = emptyRow(5, e.message); }
  }
  document.getElementById('addJob').onclick = () => openJobForm(null, load);
  load();
}
function openJobForm(j, onChange) {
  const overlay = document.createElement('div'); overlay.className = 'overlay';
  overlay.innerHTML = `<div class="drawer"><button class="close">&times;</button>
    <h2>${j ? 'Edit job' : 'Add job'}</h2>
    <form id="jForm">
      <div class="field"><label>Name (English)</label><input id="j_name" value="${esc(j ? j.name : '')}" required /></div>
      <div class="field"><label>Name (Hindi)</label><input id="j_nameHi" value="${esc(j ? j.name_hi || '' : '')}" /></div>
      <div class="field"><label>Icon (emoji)</label><input id="j_icon" value="${esc(j ? j.icon || '' : '')}" /></div>
      ${j ? `<div class="field"><label><input type="checkbox" id="j_active" ${j.active ? 'checked' : ''} style="width:auto;margin-right:6px" />Active (shown to workers)</label></div>` : ''}
      <button class="btn primary block" type="submit">Save</button>
    </form>
  </div>`;
  document.body.appendChild(overlay);
  overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
  overlay.querySelector('.close').onclick = () => overlay.remove();
  document.getElementById('jForm').onsubmit = async (e) => {
    e.preventDefault();
    const body = { name: document.getElementById('j_name').value, nameHi: document.getElementById('j_nameHi').value || undefined, icon: document.getElementById('j_icon').value || undefined };
    if (j) body.active = document.getElementById('j_active').checked;
    try {
      if (j) await api(`/jobs/${j.id}`, { method: 'PUT', body }); else await api('/jobs', { method: 'POST', body });
      toast('Saved', 'success'); overlay.remove(); onChange && onChange();
    } catch (err) { toast(err.message, 'error'); }
  };
}

// ---- Gate Tablets (kiosks) ----
async function renderKiosks(content) {
  content.innerHTML = `<h2>Gate Tablets</h2>
    <div class="actions-row" style="margin-bottom:14px"><button class="btn primary small" id="addKiosk">+ Add gate tablet</button></div>
    <div class="table-wrap"><table class="data"><thead><tr><th>Name</th><th>Site</th><th>Status</th><th>Paired</th><th></th></tr></thead><tbody id="kList"><tr><td colspan="5" class="empty">Loading…</td></tr></tbody></table></div>`;
  async function load() {
    try {
      const rows = await api('/kiosks');
      document.getElementById('kList').innerHTML = rows.map(k => `<tr><td>${thingCell(k.name, 'camera')}</td><td>${val(k.location_name)}</td><td>${badge(k.status)}</td><td>${k.paired_at ? 'Yes' : 'Not yet'}</td>
        <td class="t-actions"><button class="btn secondary small" data-code="${esc(k.id)}">New code</button> <button class="btn ${k.status === 'active' ? 'danger' : 'secondary'} small" data-toggle="${esc(k.id)}" data-next="${k.status === 'active' ? 'retired' : 'active'}">${k.status === 'active' ? 'Retire' : 'Reactivate'}</button></td>
      </tr>`).join('') || emptyRow(5, 'No gate tablets yet');
      document.querySelectorAll('#kList button[data-code]').forEach(b => b.onclick = async () => {
        try { const r = await api(`/kiosks/${b.dataset.code}/new-code`, { method: 'POST', body: {} }); openSecretDialog('Pairing code', r.pairingCode, `Valid for ${r.pairingExpiresInHours} hours. Enter it on the tablet.`); }
        catch (e) { toast(e.message, 'error'); }
      });
      document.querySelectorAll('#kList button[data-toggle]').forEach(b => b.onclick = async () => {
        try { await api(`/kiosks/${b.dataset.toggle}`, { method: 'PUT', body: { status: b.dataset.next } }); toast('Updated', 'success'); load(); }
        catch (e) { toast(e.message, 'error'); }
      });
    } catch (e) { document.getElementById('kList').innerHTML = emptyRow(5, e.message); }
  }
  document.getElementById('addKiosk').onclick = async () => {
    const locations = await api('/locations').catch(() => []);
    openFormDialog('Add gate tablet', [
      { id: 'name', label: 'Tablet name', type: 'text', placeholder: 'e.g. Narela Showroom Gate', required: true },
      { id: 'locationId', label: 'Site', type: 'select', options: locations.map(l => ({ value: l.id, label: l.name })), required: true },
    ], async (v) => {
      const r = await api('/kiosks', { method: 'POST', body: { name: v.name, locationId: v.locationId } });
      openSecretDialog('Pairing code', r.pairingCode, `Valid for ${r.pairingExpiresInHours} hours. Enter it on the tablet.`);
      load();
    }, 'Create');
  };
  load();
}

// ---- Automatic Emails ----
async function renderEmails(content) {
  content.innerHTML = `<h2>Automatic Emails</h2><div id="emBody" class="empty">Loading…</div>`;
  async function load() {
    try {
      const data = await api('/email-reports');
      document.getElementById('emBody').innerHTML = `
        <p class="page-sub">Email delivery: ${data.delivery.email ? '✅ configured' : '⚠️ not configured'} · WhatsApp: ${data.delivery.whatsapp ? '✅ configured' : '⚠️ not configured'}</p>
        ${data.reports.map(r => {
          const lastRun = data.runs.find(run => run.report === r.key);
          return `
        <div class="card">
          <h3>${esc(r.title)} <span class="badge ${r.enabled ? 'approved' : 'rejected'}" style="margin-left:8px">${r.enabled ? 'on' : 'off'}</span></h3>
          <p class="muted" style="margin:0 0 10px">${esc(r.shows)} · to: ${esc(r.to)} · ${esc(r.schedule)} at ${esc(r.time)}</p>
          ${lastRun ? `<p class="muted" style="margin:0 0 10px;font-size:12px">Last run ${fmtDateTime(lastRun.ran_at)}: ${esc(lastRun.note)}</p>` : ''}
          <div class="actions-row">
            <button class="btn secondary small" data-toggle="${esc(r.key)}" data-next="${r.enabled ? '0' : '1'}">${r.enabled ? 'Turn off' : 'Turn on'}</button>
            <button class="btn secondary small" data-time="${esc(r.key)}" data-current="${esc(r.time)}">Change time</button>
            <button class="btn secondary small" data-send="${esc(r.key)}">Send now</button>
          </div>
        </div>`; }).join('')}`;
      document.querySelectorAll('#emBody button[data-toggle]').forEach(b => b.onclick = async () => {
        try { await api(`/email-reports/${b.dataset.toggle}`, { method: 'PUT', body: { enabled: b.dataset.next === '1' } }); toast('Saved', 'success'); load(); }
        catch (e) { toast(e.message, 'error'); }
      });
      document.querySelectorAll('#emBody button[data-time]').forEach(b => b.onclick = () => {
        openFormDialog('Change send time', [{ id: 'time', label: 'Time', type: 'time', value: b.dataset.current, required: true }], async (v) => {
          await api(`/email-reports/${b.dataset.time}`, { method: 'PUT', body: { time: v.time } }); toast('Saved', 'success'); load();
        }, 'Save');
      });
      document.querySelectorAll('#emBody button[data-send]').forEach(b => b.onclick = async () => {
        b.disabled = true; b.textContent = 'Sending…';
        try { const r = await api(`/email-reports/${b.dataset.send}/send-now`, { method: 'POST', body: {} }); toast(r.note, r.sent < r.messages ? 'error' : 'success'); }
        catch (e) { toast(e.message, 'error'); }
        finally { load(); }
      });
    } catch (e) { document.getElementById('emBody').innerHTML = `<div class="error-box">${esc(e.message)}</div>`; }
  }
  load();
}

// ---- Audit log ----
async function renderAudit(content) {
  content.innerHTML = `<h2>Audit Log</h2><p class="page-sub">Last 300 actions</p>
    <div class="filter-bar">
      <div class="field"><label>Action</label><select id="auAction"><option value="">All</option></select></div>
      <div class="field" style="flex:1"><label>Search</label><input id="auSearch" placeholder="User or detail text" /></div>
    </div>
    <div class="table-wrap"><table class="data"><thead><tr><th>Time</th><th>User</th><th>Action</th><th>Detail</th></tr></thead><tbody id="auBody"><tr><td colspan="4" class="empty">Loading…</td></tr></tbody></table></div>`;
  let all = [];
  try {
    all = await api('/audit');
    const actions = [...new Set(all.map(a => a.action))].sort();
    document.getElementById('auAction').insertAdjacentHTML('beforeend', actions.map(a => `<option value="${esc(a)}">${esc(actionLabel(a))}</option>`).join(''));
  } catch (e) { document.getElementById('auBody').innerHTML = emptyRow(4, e.message); return; }
  const AUDIT_PAGE_SIZE = 25;
  function renderRows() {
    const action = document.getElementById('auAction').value;
    const q = document.getElementById('auSearch').value.trim().toLowerCase();
    const rows = all.filter(a => (!action || a.action === action) &&
      (!q || (a.user || '').toLowerCase().includes(q) || (a.detail || '').toLowerCase().includes(q)));
    const tbody = document.getElementById('auBody');
    const { pageRows, page, totalPages } = pageOf(tbody, rows, AUDIT_PAGE_SIZE);
    tbody.innerHTML = pageRows.map(a => `<tr><td class="t-nowrap">${whenCell(a.ts)}</td><td class="t-nowrap">${a.user === 'system' ? thingCell('System', 'settings') : personCell(a.user)}</td><td class="t-nowrap">${actionTag(a.action)}</td><td class="t-long">${val(a.detail)}</td></tr>`).join('') || emptyRow(4, 'No entries');
    renderPager(tbody, rows.length, page, totalPages, AUDIT_PAGE_SIZE, renderRows);
  }
  document.getElementById('auAction').onchange = () => { resetPager(document.getElementById('auBody')); renderRows(); };
  document.getElementById('auSearch').oninput = () => { resetPager(document.getElementById('auBody')); renderRows(); };
  renderRows();
}

boot();
