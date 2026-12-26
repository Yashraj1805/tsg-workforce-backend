// Main UI / router for the TSG Workforce app. Talks to a real backend (see api.js) -
// every screen that shows data now fetches it over the network, so this file is built
// around async render functions with explicit loading and error states, instead of the
// old instant localStorage reads.

const GPS_ACCURACY_LIMIT_M = 100; // fallback if a location has no accuracy_limit set
// Map tiles: tile.openstreetmap.org started returning 403 "Blocked" for this app on
// 2026-11-21 - their usage policy doesn't allow production apps hotlinking it directly.
// Switched to CARTO's free basemap tier (1M requests/month on the commercial plan this
// key was registered under) - see credentials.env for the key's registration details.
const CARTO_TILE_URL = 'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=cb1_5dcb_1_fcdacd797e44fca61a113b75';
const CARTO_ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> © <a href="https://carto.com/attributions">CARTO</a>';
// getApiBase/setApiBase/getSession/setSessionData/clearSessionData/getDeviceId are already
// global (api.js declares them as top-level functions), so they're callable here directly -
// redeclaring them via `const {...} = window.ApiSession` threw "Identifier already declared"
// on every load, since classic <script> tags share one global lexical scope and you can't
// mix a function-style global binding with a lexical const of the same name.

function fmtTime(ts) { if (!ts) return '--'; const d = new Date(ts); return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }
function esc(s) { return (s ?? '').toString().replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// ---------------- Voice (disabled 2026-10-13 per Harpreet) ----------------
// Read-aloud (BRD design rule 2, R11) is switched off app-wide. Kept as no-ops rather
// than stripped from every call site so this is a one-line revert if it comes back; the
// native bridge methods (speakText/stopSpeaking) are simply never invoked now.
function speak() {}
function stopVoice() {}

// Design rule 9 (low-cost phones, weak networks): photos are shrunk on the phone before
// upload - a full-resolution camera frame is several MB.
function shrinkDataUrl(dataUrl, maxDim, quality) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      if (scale === 1 && dataUrl.length < 400000) { resolve(dataUrl); return; }
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', quality || 0.8));
    };
    img.onerror = () => resolve(dataUrl);
    // A 12 MP frame can take >4 s to decode on a 2 GB phone; bailing out early meant the
    // full-size original (≈1 MB) was uploaded and stored - defeating the whole shrink.
    setTimeout(() => resolve(dataUrl), 15000); // never block an upload on a decoder that stalls
    img.src = dataUrl;
  });
}

function statusBadge(status) {
  const map = {
    present: ['badge-ok', 'Present'], half_day: ['badge-warn', 'Half day'],
    missed_punch_out: ['badge-warn', 'Missed punch-out'], absent: ['badge-bad', 'Absent'],
    pending_admin: ['badge-warn', 'Pending admin check'], pending: ['badge-warn', 'Pending HR approval'], approved: ['badge-ok', 'Approved'],
    rejected: ['badge-bad', 'Rejected'], sent_back: ['badge-warn', 'Sent back'], exited: ['badge-neutral', 'Exited'],
  };
  const [cls, label] = map[status] || ['badge-neutral', status];
  return `<span class="badge ${cls}">${label}</span>`;
}

const ICONS = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M12 20V4M20 20v-7"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.3 2.3L16 10"/></svg>',
  doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg>',
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l10 18H2z"/><path d="M12 10v4M12 17.5v.1"/></svg>',
  building: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18"/><path d="M9 8h1M14 8h1M9 12h1M14 12h1M9 16h1M14 16h1"/></svg>',
  ledger: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="1"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-4.5 5-6 8-6s6.5 1.5 8 6"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-6.6 7-12a7 7 0 10-14 0c0 5.4 7 12 7 12z"/><circle cx="12" cy="9" r="2.3"/></svg>',
  inbox: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h4l2 3h4l2-3h4"/><path d="M5.5 5h13L21 12v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6L5.5 5z"/></svg>',
  grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/></svg>',
  camera: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-2h6l2 2h3a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 3v6c0 4.5-3.4 7.5-8 9-4.6-1.5-8-4.5-8-9V6l8-3z"/><path d="M9 12l2 2 4-4"/></svg>',
  sparkle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M18 6l-2.5 2.5M8.5 15.5L6 18"/></svg>',
  plug: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3v4M15 3v4M6 7h12l-1 5a5 5 0 01-10 0L6 7z"/><path d="M12 16v5"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18"/><path d="M10.6 6.3A10.8 10.8 0 0112 6c6.5 0 10 6 10 6a17 17 0 01-3.2 3.7M6.6 6.6C3.8 8.4 2 12 2 12s3.5 6 10 6c1.4 0 2.7-.3 3.8-.7"/><path d="M9.9 9.9a3 3 0 004.2 4.2"/></svg>',
  key: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3M13 10l2 2"/></svg>',
};
function icon(name) { return ICONS[name] || ''; }

function avatarHtml(worker) {
  if (worker.photo_data_url) return `<img src="${imgSrc(worker.photo_data_url)}" alt="" class="avatar" />`;
  const initials = (worker.name || '?').trim().split(/\s+/).map(p => p[0]).slice(0, 2).join('').toUpperCase();
  return `<div class="avatar">${esc(initials)}</div>`;
}

function emptyState(message, iconName) {
  return `<div class="empty-state"><div class="empty-icon">${icon(iconName || 'inbox')}</div><p>${message}</p></div>`;
}
// A thumbnail only when there's an actual image - a blocked punch can carry a selfie
// field that isn't a usable data: URL, which the bare <img> rendered as a broken icon.
// Only a real JPEG/PNG data URL may become an <img src>; anything else (a worker-supplied
// string with a quote in it, say) renders as no image instead of as markup.
function imgSrc(v) {
  return (typeof v === 'string' && /^data:image\/(jpeg|jpg|png);base64,[A-Za-z0-9+/=]+$/.test(v)) ? v : '';
}
function thumbHtml(dataUrl, name) {
  // < 200 chars is a bare header with no pixels (seen on test rows), never a real photo.
  if (dataUrl && /^data:image\//.test(dataUrl) && dataUrl.length > 200) return `<img src="${esc(dataUrl)}" alt="" class="thumb" />`;
  const ini = initialsOf(name);
  return ini ? `<div class="thumb placeholder initials" aria-hidden="true">${esc(ini)}</div>` : `<div class="thumb placeholder">${icon('user')}</div>`;
}
function initialsOf(name) {
  return String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]).join('').toUpperCase();
}
// Punch block reasons are stored as codes (punches.js); HR reads words.
const REASON_LABELS = {
  fake_gps: 'Fake GPS', outside_geofence: 'Outside site', low_accuracy: 'Weak GPS signal', face_mismatch: "Face didn't match",
  spoof_suspected: 'Photo / screen suspected', device_mismatch: 'Different phone', offline_expired: 'Offline punch too old',
  offline_rebooted: 'Phone restarted (offline punch)', offline_no_clock: 'Offline punch, no clock proof',
};
function reasonLabel(code) { return REASON_LABELS[code] || String(code || '').replace(/_/g, ' '); }
// The stored AI note is a diagnostic string ("[check 1] samePerson=false confidence=0.99
// spoofSuspected=false: The faces…"). HR gets the human sentences; the raw form stays
// behind a tap for anyone who needs to see exactly what the model said.
function aiNoteHtml(note) {
  if (!note) return '';
  const sentences = note.split(/\s*\|\s*/).map(part => {
    const m = /:\s*(.+)$/.exec(part.replace(/^\[[^\]]*\]\s*/, ''));
    return m ? m[1].trim() : '';
  }).filter(Boolean);
  const summary = sentences.length ? sentences.join(' ') : note;
  return `<details class="ai-note"><summary class="muted small">${t('aiNote')}: ${esc(summary)}</summary><div class="muted small" style="margin-top:4px;word-break:break-word">${esc(note)}</div></details>`;
}
function spinnerRow(label) {
  return `<div class="spinner-row" role="status" aria-live="polite"><div class="spinner"></div><span>${label}</span></div>`;
}
function errorState(message) {
  return `<div class="empty-state"><div class="empty-icon">${icon('warn')}</div><p>${esc(message)}</p><button class="btn secondary" onclick="render()">${biText('फिर कोशिश करें', 'Retry')}</button></div>`;
}

// ---------------- Toasts ----------------
function toast(message, type) {
  let container = document.getElementById('toastContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toastContainer';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }
  const el = document.createElement('div');
  el.className = `toast ${type || 'info'}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 250); }, 3200);
}

// ---------------- Dialog (replaces window.confirm / window.prompt) ----------------
// askModal({ title, body, input, placeholder, confirmLabel, danger, typed })
//   → resolves the typed text (input mode) or true (confirm mode); null/false on cancel.
// `typed: 'WORD'` makes an irreversible action (blacklist, unlock a locked month) require
// the word to be typed before the confirm button enables.
function askModal(opts) {
  return new Promise((resolve) => {
    const o = opts || {};
    const back = document.createElement('div');
    back.className = 'dialog-backdrop';
    back.innerHTML = `
      <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dlgTitle">
        <h3 id="dlgTitle">${esc(o.title || '')}</h3>
        ${o.body ? `<p>${esc(o.body)}</p>` : ''}
        ${o.input ? `<${o.multiline ? 'textarea' : 'input'} id="dlgInput" class="input" ${o.multiline ? 'rows="3"' : ''} placeholder="${esc(o.placeholder || '')}" autocomplete="off">${o.multiline ? '' : ''}${o.multiline ? '</textarea>' : ''}` : ''}
        ${o.typed ? `<div class="dialog-typed">${esc(biText('पुष्टि के लिए टाइप करें', 'Type to confirm'))}: <code>${esc(o.typed)}</code></div><input id="dlgTyped" class="input" autocomplete="off" autocapitalize="characters" placeholder="${esc(o.typed)}" />` : ''}
        <div class="dialog-actions">
          <button class="btn secondary" id="dlgCancel">${t('cancel')}</button>
          <button class="btn ${o.danger ? 'danger' : 'primary'}" id="dlgOk" ${o.typed ? 'disabled' : ''}>${esc(o.confirmLabel || (o.input ? t('save') : 'OK'))}</button>
        </div>
      </div>`;
    document.body.appendChild(back);
    const input = back.querySelector('#dlgInput'), typed = back.querySelector('#dlgTyped'), ok = back.querySelector('#dlgOk');
    const close = (v) => { back.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') close(o.input ? null : false); if (e.key === 'Enter' && !o.multiline && !ok.disabled && document.activeElement !== back.querySelector('#dlgCancel')) submit(); };
    const submit = () => {
      if (o.typed && (typed.value.trim().toUpperCase() !== String(o.typed).toUpperCase())) return;
      if (o.input) { const v = input.value.trim(); if (o.required !== false && !v) { input.focus(); input.style.borderColor = 'var(--bad)'; return; } return close(v); }
      close(true);
    };
    if (typed) typed.addEventListener('input', () => { ok.disabled = typed.value.trim().toUpperCase() !== String(o.typed).toUpperCase(); });
    ok.onclick = submit;
    back.querySelector('#dlgCancel').onclick = () => close(o.input ? null : false);
    back.addEventListener('click', (e) => { if (e.target === back) close(o.input ? null : false); });
    document.addEventListener('keydown', onKey);
    setTimeout(() => (input || typed || ok).focus(), 30);
  });
}
const askConfirm = (title, body, opts) => askModal({ title, body, ...(opts || {}) });
const askReason = (title, body, opts) => askModal({ title, body, input: true, multiline: true, placeholder: biText('कारण लिखें', 'Write the reason'), ...(opts || {}) });

// ---------------- Async render helper ----------------
// Shows a loading spinner immediately, runs `fetcher`, then either renders the result
// via `onSuccess` or shows a retry state on failure (e.g. server unreachable).
//
// `cacheKey` (optional): for a screen revisited constantly in the same session (the
// home dashboard a Team Lead/HR lands on after almost every tap), re-fetching from
// scratch and blanking to a skeleton every single time is what made the whole app feel
// like a hard refresh instead of navigation (Harpreet, 2026-11-20). With a cacheKey,
// the last successful result for that key renders INSTANTLY (no skeleton flash) while a
// fresh fetch happens quietly behind it; the screen only updates again if the data
// actually changed. Cleared on every login/logout (clearWithLoadingCache) so a
// different user/session on the same device never sees a stale screen.
const _withLoadingCache = new Map();
function clearWithLoadingCache() { _withLoadingCache.clear(); }
async function withLoading(fetcher, onSuccess, loadingLabel, cacheKey) {
  const cached = cacheKey && _withLoadingCache.get(cacheKey);
  if (cached !== undefined) {
    onSuccess(cached);
  } else {
    // Skeleton in the shape of a typical screen (title, two lines, a block) instead of a
    // bare spinner; the label stays for screen readers and for slow networks.
    renderShell(`<div class="card"><div class="skeleton-card" role="status" aria-live="polite" aria-label="${esc(loadingLabel || 'Loading')}">
      <div class="skeleton title"></div><div class="skeleton line"></div><div class="skeleton line short"></div><div class="skeleton block"></div>
      <div class="skeleton-label">${loadingLabel ? esc(loadingLabel) : bi('लोड हो रहा है…', 'Loading…')}</div></div></div>`);
  }
  try {
    const data = await fetcher();
    if (cacheKey) _withLoadingCache.set(cacheKey, data);
    onSuccess(data);
  } catch (e) {
    if (e.status === 401) return sessionEnded(e.message);
    // A cached screen is already showing - a failed background refresh shouldn't wipe
    // out perfectly good content the person is looking at, just leave it as-is.
    if (cached === undefined) renderShell(`<div class="card">${errorState(e.message || 'Something went wrong')}</div>`);
  }
}

// ---------------- Sign-out (R17 logout audit, R18 admin idle timeout) ----------------
// Logout tells the server first so the session is ended (and audited) there, not just
// forgotten on this phone. Signing out locally still happens if the server is unreachable.
async function doLogout() {
  try { await window.Api.logout(); } catch (e) { /* offline: the server session still idles out */ }
  clearSessionData();
  location.hash = '#/'; render();
}
// The server ended the session (logout elsewhere, idle timeout, deactivated account):
// back to the start screen with the server's reason, rather than a "Retry" button.
function sessionEnded(message) {
  if (isAssisted()) { toast(message || 'Registration session ended', 'error'); return endAssistedSession(); }
  clearSessionData();
  toast(message || 'Please sign in again', 'error');
  location.hash = '#/'; render();
}
// R18: the admin portal signs itself out after 15 minutes without use, so data isn't left
// on screen. (The server enforces the same limit on the next request regardless.)
const ADMIN_IDLE_MS = 15 * 60 * 1000;
let lastActivity = Date.now();
['click', 'keydown', 'touchstart', 'input'].forEach(ev => document.addEventListener(ev, () => { lastActivity = Date.now(); }, { passive: true }));
setInterval(() => {
  if (isAdminSession(getSession()) && Date.now() - lastActivity > ADMIN_IDLE_MS) {
    lastActivity = Date.now();
    doLogout().then(() => toast('Signed out after 15 minutes without use', 'info'));
  }
}, 30000);

// ---------------- Smart Alerts / Insights engine ----------------
// Deterministic, computed-on-the-fly pattern detection over live backend data - the
// "AI Time Guard" style anomaly flags. No ML model involved; a production version
// would run equivalent checks server-side, likely backed by a trained model.

function minutesOfDay(ts) { const d = new Date(ts); return d.getHours() * 60 + d.getMinutes(); }
function fmtMinutes(min) { const h = Math.floor(min / 60), m = Math.round(min % 60); const d = new Date(); d.setHours(h, m, 0, 0); return fmtTime(d.getTime()); }

function computeTimeGuardFlags({ workers, locations, punches, regularisations }) {
  const flags = [];
  const now = Date.now();
  const sevenDaysAgo = now - 7 * 86400000;
  const thirtyDaysAgo = now - 30 * 86400000;
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const locById = Object.fromEntries(locations.map(l => [l.id, l]));
  const nameById = Object.fromEntries(workers.map(w => [w.id, w.name || w.mobile]));

  workers.filter(w => w.status === 'approved').forEach(w => {
    const wPunches = punches.filter(p => p.worker_id === w.id && p.result === 'ok');
    const inPunches = wPunches.filter(p => p.type === 'in').sort((a, b) => a.ts - b.ts);

    if (inPunches.length >= 4) {
      const recentIns = inPunches.slice(-10);
      const avgMinute = recentIns.reduce((sum, p) => sum + minutesOfDay(p.ts), 0) / recentIns.length;
      const last = recentIns[recentIns.length - 1];
      const lastMinute = minutesOfDay(last.ts);
      if (last.ts > sevenDaysAgo && Math.abs(lastMinute - avgMinute) > 45) {
        flags.push({ type: 'unusual_time', severity: 'warn', workerId: w.id, ts: last.ts,
          message: `Punched in ${Math.round(Math.abs(lastMinute - avgMinute))} min ${lastMinute > avgMinute ? 'later' : 'earlier'} than usual (their average is ${fmtMinutes(avgMinute)})` });
      }
    }

    const blocked7d = punches.filter(p => p.worker_id === w.id && p.result === 'blocked' && p.reason === 'outside_geofence' && p.ts > sevenDaysAgo);
    if (blocked7d.length >= 2) {
      flags.push({ type: 'geofence_pattern', severity: 'bad', workerId: w.id, ts: blocked7d[blocked7d.length - 1].ts,
        message: `${blocked7d.length} outside-geofence attempts in the last 7 days` });
    }

    const loc = locById[w.location_id];
    if (loc) {
      const nearEdge = wPunches.filter(p => p.distance_m != null && p.distance_m > loc.radius * 0.8 && p.distance_m <= loc.radius && p.ts > thirtyDaysAgo);
      if (nearEdge.length >= 3) {
        flags.push({ type: 'borderline_location', severity: 'warn', workerId: w.id, ts: nearEdge[nearEdge.length - 1].ts,
          message: `${nearEdge.length} punches within 80-100% of the geofence radius in 30 days` });
      }
    }

    for (let i = 0; i < 14; i++) {
      const d = todayStr(now - i * 86400000);
      const st = attendanceStatusForDay(wPunches, d);
      if (st.hours && st.hours > 10) {
        flags.push({ type: 'overtime_risk', severity: 'warn', workerId: w.id, ts: st.outTime || now,
          message: `Worked ${st.hours}h on ${d} - check for a missed punch-out or approve overtime` });
      }
    }

    const regThisMonth = regularisations.filter(r => r.worker_id === w.id && r.created_at >= monthStart.getTime());
    const punchDaysThisMonth = new Set(wPunches.filter(p => p.ts >= monthStart.getTime()).map(p => todayStr(p.ts))).size || 1;
    const regRate = regThisMonth.length / punchDaysThisMonth;
    if (regThisMonth.length >= 2 && regRate > 0.02) {
      flags.push({ type: 'high_regularisation', severity: 'warn', workerId: w.id, ts: now,
        message: `${regThisMonth.length} regularisations this month (${Math.round(regRate * 100)}% of days) - above the BRD's 2% target` });
    }
  });

  const okPunches = punches.filter(p => p.result === 'ok' && p.lat != null).sort((a, b) => a.ts - b.ts);
  for (let i = 0; i < okPunches.length; i++) {
    for (let j = i + 1; j < okPunches.length; j++) {
      const a = okPunches[i], b = okPunches[j];
      if (b.ts - a.ts > 120000) break;
      if (a.worker_id === b.worker_id) continue;
      const d = haversineMeters(a.lat, a.lng, b.lat, b.lng);
      if (d < 5) {
        flags.push({ type: 'shared_device', severity: 'bad', workerId: a.worker_id, ts: b.ts,
          message: `${esc(nameById[a.worker_id])} and ${esc(nameById[b.worker_id])} punched ${Math.round((b.ts - a.ts) / 1000)}s apart at nearly the same GPS point (${d.toFixed(1)}m) - check for a shared device` });
      }
    }
  }

  flags.sort((x, y) => y.ts - x.ts);
  return flags;
}

function computeSmartInsights({ workers, locations, punches, flags }) {
  const today = todayStr(Date.now());
  const activeWorkers = workers.filter(w => w.status === 'approved');
  const todayIns = punches.filter(p => p.type === 'in' && p.result === 'ok' && todayStr(p.ts) === today);
  const locNameById = Object.fromEntries(locations.map(l => [l.id, l.name]));
  const workerLocId = Object.fromEntries(workers.map(w => [w.id, w.location_id]));
  const byLocation = {};
  todayIns.forEach(p => {
    const name = locNameById[workerLocId[p.worker_id]]; if (!name) return;
    byLocation[name] = (byLocation[name] || 0) + 1;
  });
  const sortedLocs = Object.entries(byLocation).sort((a, b) => b[1] - a[1]);
  const blocked7d = punches.filter(p => p.result === 'blocked' && p.ts > Date.now() - 7 * 86400000).length;
  const total7d = punches.filter(p => p.ts > Date.now() - 7 * 86400000).length || 1;
  const notPunched = activeWorkers.length - todayIns.length;

  const lines = [];
  lines.push(notPunched > 0
    ? `${notPunched} of ${activeWorkers.length} active workers haven't punched in yet today.`
    : `All ${activeWorkers.length} active workers have punched in today.`);
  if (sortedLocs.length) lines.push(`${sortedLocs[0][0]} has the most punch-ins today (${sortedLocs[0][1]}).`);
  if (blocked7d > 0) lines.push(`${blocked7d} blocked punch attempt${blocked7d > 1 ? 's' : ''} in the last 7 days (${Math.round(blocked7d / total7d * 100)}% of all attempts).`);
  lines.push(flags.length > 0
    ? `${flags.length} pattern alert${flags.length > 1 ? 's' : ''} need review - see AI Time Guard.`
    : `No unusual patterns detected in the last check.`);
  return { lines, byLocation: sortedLocs };
}

function barChart(entries) {
  if (!entries.length) return '';
  const max = Math.max(...entries.map(e => e[1]));
  return `<div class="bar-chart">${entries.map(([label, val]) => `
    <div class="bar-row">
      <span class="bar-label">${esc(label)}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${Math.max(6, Math.round(val / max * 100))}%"></div></div>
      <span class="bar-value">${val}</span>
    </div>`).join('')}</div>`;
}

// ---------------- Layout ----------------

// Everything that changes what the *chrome* (header/nav) should look like - if this
// matches the last render, the header and bottom nav are left completely alone and
// only the content pane is swapped. Rebuilding (and thus repainting) the whole shell
// on every single navigation tap is what made the app feel like a hard refresh on
// every click instead of a smooth screen change (Harpreet, 2026-11-21).
let _lastShellSig = null;
function shellSig(s) {
  return JSON.stringify([s ? s.role : null, s && s.assisted ? 1 : 0, s ? s.mobile : null,
    s ? s.assistedBy : null, currentLang, getApiBase()]);
}
function renderShell(innerHtml) {
  const s = getSession();
  const app = document.getElementById('app');
  const sig = shellSig(s);
  const content = _lastShellSig === sig ? app.querySelector(':scope > main.content') : null;
  if (content) {
    // Only the content pane's children are new DOM nodes, so the existing
    // ".content > *" rise-in animation (styles.css) still plays on every navigation -
    // no separate re-trigger needed here.
    content.innerHTML = innerHtml;
    labelTables(content);
    const navEl = app.querySelector(':scope > nav.bottom-nav');
    if (navEl && !s.assisted) {
      const freshInner = renderNav(s.role).replace(/^<nav[^>]*>|<\/nav>$/g, '');
      if (navEl.innerHTML !== freshInner) navEl.innerHTML = freshInner;
    }
    return;
  }
  const nav = s && !s.assisted ? renderNav(s.role) : '';
  const assistBanner = s && s.assisted ? `<div class="gps-status warn" style="margin:0;border-radius:0">
      Registering worker <b>${esc(s.mobile)}</b> on ${esc(s.assistedBy || 'Team Lead')}'s phone
      <button class="btn secondary small" style="margin-left:8px" onclick="endAssistedSession()">Exit</button></div>` : '';
  app.innerHTML = assistBanner + `
    <header class="topbar">
      <div class="topbar-title" onclick="modeSwitchTap()">
        <div class="app-name">${t('appName')}</div>
        ${s ? '' : `<div class="demo-badge">${getApiBase() === DEFAULT_API_BASE ? esc(biText('कनेक्टेड ✓', 'Connected ✓')) : getApiBase() ? esc(getApiBase().replace(/^https?:\/\//, '')) : t('demoBadge')}</div>`}
      </div>
      <div class="topbar-actions">
        <div class="lang-seg" role="group" aria-label="Language">
          <button class="lang-btn ${currentLang==='en'?'active':''}" onclick="switchLang('en')">EN</button>
          <button class="lang-btn ${currentLang==='hi'?'active':''}" onclick="switchLang('hi')">HI</button>
        </div>
      </div>
    </header>
    <main class="content">${innerHtml}</main>
    ${nav}
  `;
  labelTables(app);
  _lastShellSig = sig;
}
// Copies each multi-column table's header text onto its cells as data-label, which the
// phone-width stylesheet turns into "LABEL  value" stacked rows (no sideways scrolling).
// Runs on every render, and on any table injected later (see billDetail).
function labelTables(root) {
  root.querySelectorAll('table.tbl').forEach(tbl => {
    const labels = [...tbl.querySelectorAll('thead th')].map(th => th.textContent.trim());
    if (!labels.length) return;
    tbl.querySelectorAll('tbody tr').forEach(tr => [...tr.children].forEach((td, i) => td.setAttribute('data-label', labels[i] || '')));
  });
}

// ---------------- Admin roles (BRD §5) ----------------
// The server decides what each role can do (tsg-workforce-backend/src/rbac.js) and
// enforces it on every request. The permission list it sends at login is only used
// here to hide screens and buttons the user would just get a 403 from.
const ROLE_LABELS = {
  reporting_manager: 'Reporting Manager', site_hr: 'Team Lead', central_hr: 'Central HR',
  location_head: 'Location Head', vendor_coordinator: 'Vendor Coordinator',
  mis_finance: 'MIS / Finance', security: 'Security', system_admin: 'System Admin', admin: 'Admin',
};
function isAdminSession(s) { return !!s && s.role !== 'worker' && s.role !== 'kiosk'; }
function hasPerm(p) { const s = getSession(); return !!(s && s.permissions && s.permissions.includes(p)); }

// Every admin screen, in nav-priority order. `perms` must all be held to open it; the
// first three a role can open (among `nav: true`) become its bottom-nav tabs, the rest
// go under "More".
const ADMIN_SCREENS = [
  // Role-tailored home screens - these replace the generic dashboard (below) for the
  // one role each is built for, so that role never sees two dashboard tabs. Order matters:
  // adminHomeHash() lands on the FIRST visible entry, so a role's home must come first.
  { hash: '#/hr/dashboard', icon: 'shield', label: () => 'Gate', perms: ['punches.read'], nav: true, onlyRole: ['security'] },
  // Security's lookup tab: "Security at the gate checks the portal" (proposal).
  { hash: '#/hr/gate', icon: 'search', label: () => 'Gate check', perms: ['workers.gatecheck'], nav: true, onlyWithout: 'workers.read' },
  { hash: '#/hr/dashboard', icon: 'chart', label: () => 'Setup', perms: ['masters.write'], nav: true, onlyRole: ['system_admin'] },
  { hash: '#/hr/location-dashboard', icon: 'chart', label: () => 'My location', perms: ['workers.read', 'punches.read'], nav: true, onlyRole: ['location_head'] },
  { hash: '#/hr/finance-dashboard', icon: 'chart', label: () => 'Finance overview', perms: ['billing.read'], nav: true, onlyRole: ['mis_finance'] },
  { hash: '#/hr/dashboard', icon: 'chart', label: () => dashLabel(), perms: ['workers.read', 'punches.read'], nav: true, hiddenIfVisible: ['#/hr/location-dashboard', '#/hr/finance-dashboard'] },
  { hash: '#/hr/approvals', icon: 'check', label: () => t('hrApprovals'), perms: [], anyPerms: ['workers.approve', 'workers.first_approve'], nav: true },
  { hash: '#/hr/assist', icon: 'user', label: () => 'Register worker', perms: ['workers.register_assisted'], nav: true },
  { hash: '#/hr/assist-punch', icon: 'camera', label: () => bi('पंच इन', 'Assist punch-in'), perms: ['punches.assist_in'], nav: true },
  { hash: '#/hr/attendance', icon: 'calendar', label: () => t('hrAttendance'), perms: ['workers.read', 'punches.read'], nav: true },
  { hash: '#/hr/exceptions', icon: 'warn', label: () => t('hrExceptions'), perms: ['punches.read'], nav: true },
  { hash: '#/hr/masters', icon: 'building', label: () => t('hrMasters'), perms: ['masters.write'], nav: true },
  { hash: '#/hr/users', icon: 'user', label: () => 'Users', perms: ['users.manage'], nav: true },
  { hash: '#/hr/audit', icon: 'ledger', label: () => t('hrAudit'), perms: ['audit.read'], nav: true },
  { hash: '#/hr/workers', icon: 'user', label: () => 'Workers', perms: ['workers.read'] },
  { hash: '#/hr/billing', icon: 'ledger', label: () => 'Vendor bill check', perms: ['billing.read'] },
  { hash: '#/hr/reports', icon: 'doc', label: () => 'Reports (Excel)', perms: ['reports.read'] },
  { hash: '#/hr/emails', icon: 'inbox', label: () => 'Automatic emails', perms: ['emails.manage'] },
  { hash: '#/hr/kiosks', icon: 'camera', label: () => 'Gate tablets', perms: ['kiosks.manage'] },
  { hash: '#/hr/requests', icon: 'doc', label: () => 'Transfer & exit requests', perms: ['requests.view'] },
  { hash: '#/hr/timeguard', icon: 'shield', label: () => t('timeGuard'), perms: ['workers.read', 'punches.read'] },
  { hash: '#/hr/ask', icon: 'sparkle', label: () => 'Ask AI', perms: ['reports.read'] },
  { hash: '#/hr/regularisations', icon: 'doc', label: () => t('hrRegularisations'), perms: ['regularisations.read', 'workers.read'] },
  { hash: '#/hr/account', icon: 'user', label: () => t('account'), perms: [] },
];
const ADMIN_ROUTE_PERMS = { '#/hr/worker': ['workers.read'], '#/hr/more': [], '#/hr/logout-confirm': [], '#/hr/add-worker': ['workers.create_direct'] };
// onlyRole: shown only to a listed role (a tailored dashboard built for that one role).
// hiddenIfVisible: hidden only once one of the listed replacement screens is actually
// visible (perms and all) - not just "this role has a replacement," so a role never
// ends up with zero dashboards if its replacement's permissions ever turn out not to
// match what's actually granted (e.g. an RBAC edit later gives mis_finance a role
// without billing.read) - the generic dashboard stays as a fallback in that case.
function screenVisible(x) {
  const s = getSession();
  const role = s && s.role;
  if (x.onlyRole && !x.onlyRole.includes(role)) return false;
  if (!x.perms.every(hasPerm)) return false;
  // anyPerms: OR semantics, for a screen two different roles can reach via two different
  // permissions (e.g. Approvals: Central HR via workers.approve, Admin dept via
  // workers.first_approve) - perms stays AND-only for everything else.
  if (x.anyPerms && !x.anyPerms.some(hasPerm)) return false;
  if (x.hiddenIfVisible && x.hiddenIfVisible.some(h => { const other = ADMIN_SCREENS.find(y => y.hash === h); return other && screenVisible(other); })) return false;
  return true;
}
function canOpenAdminRoute(hash) {
  // Several ADMIN_SCREENS entries can share a hash (one per role's tailored home), so
  // the route is open if ANY of them is visible - .find() on the first one alone sent
  // every HR role into a redirect loop the moment a second '#/hr/dashboard' entry existed.
  const screens = ADMIN_SCREENS.filter(x => x.hash === hash);
  if (screens.length) return screens.some(screenVisible);
  const perms = ADMIN_ROUTE_PERMS[hash];
  return !!perms && perms.every(hasPerm);
}
// onlyWithout: a tab only for roles lacking that permission (e.g. Gate check is Security's
// main tab; HR roles, who can see workers, find it under More).
function adminNavScreens() { return ADMIN_SCREENS.filter(x => x.nav && (!x.onlyWithout || !hasPerm(x.onlyWithout)) && screenVisible(x)).slice(0, 3); }
function adminMoreScreens() {
  const inNav = adminNavScreens().map(x => x.hash);
  return ADMIN_SCREENS.filter(x => !inNav.includes(x.hash) && screenVisible(x));
}
function adminHomeHash() { const first = adminNavScreens()[0]; return first ? first.hash : '#/hr/account'; }

function navLink(href, iconName, label, forceActive) {
  const active = forceActive != null ? forceActive : location.hash === href;
  return `<a href="${href}" class="${active ? 'active' : ''}"><span class="nav-icon">${icon(iconName)}</span>${label}</a>`;
}

// Office-type staff (Auditor, IT, etc. - set as the worker's job in Masters) get the
// "My Attendance" calendar tab; day-to-day field workers (security, housekeeping,
// drivers...) only punch in/out, so that tab would just confuse them (Harpreet, 2026-11-03).
function isOfficeDesignation(designation) {
  const d = (designation || '').trim().toLowerCase();
  if (!d) return false;
  return /audit/.test(d) || /\bit\b/.test(d);
}
function renderNav(role) {
  if (role === 'kiosk') return '';
  if (role === 'worker') {
    const s = getSession();
    const isOffice = isOfficeDesignation(s && s.designation);
    // Day-to-day field workers (Harpreet, 2026-11-03): only punch in/out - no Attendance,
    // no Menu tab. Language switch still works via the top bar on every screen.
    if (!isOffice) return `<nav class="bottom-nav">${navLink('#/w/home', 'home', t('home'))}</nav>`;
    return `<nav class="bottom-nav">
      ${navLink('#/w/home', 'home', t('home'))}
      ${navLink('#/w/attendance', 'calendar', t('attendance'))}
      ${navLink('#/w/menu', 'menu', t('menu'))}
    </nav>`;
  }
  const moreRoutes = ['#/hr/more', ...adminMoreScreens().map(x => x.hash)];
  return `<nav class="bottom-nav">
    ${adminNavScreens().map(x => navLink(x.hash, x.icon, x.label())).join('')}
    ${navLink('#/hr/more', 'grid', t('more'), moreRoutes.includes(location.hash))}
  </nav>`;
}

function switchLang(l) { setLang(l); render(); }

// ---------------- Splash / Server settings ----------------

// A session that existed before device modes were introduced (e.g. a tablet paired
// on an older build) has no mode recorded - adopt one from it, so an upgrade never
// turns a locked tablet back into a three-door chooser.
(function adoptModeFromExistingSession() {
  const s = getSession();
  if (s && s.role && !s.assisted && !getAppMode()) setAppMode(s.role === 'kiosk' ? 'kiosk' : s.role === 'worker' ? 'worker' : 'hr');
})();

function renderSplash() {
  loginState = {}; // reaching splash by any path (logout, settings save, back) resets any in-flight login sub-step
  // A device that has signed in before goes straight to that mode's login - the
  // three-door chooser is only for a fresh install (or after "switch mode").
  const mode = getAppMode();
  if (mode === 'worker') return startWorkerLogin();
  if (mode === 'hr') return startHrLogin();
  if (mode === 'kiosk') return renderKioskPair();
  const base = getApiBase();
  renderShell(`
    <div class="card center-card">
      <h2>${t('appName')}</h2>
      <p class="muted small">${base === DEFAULT_API_BASE ? `${t('connectedTo')} TSG server ✓` : `${t('connectedTo')} ${esc(base.replace(/^https?:\/\//, ''))}`}</p>
      <p class="muted small" style="margin-top:14px">${bi('यह फ़ोन किसके लिए है? एक बार चुनें।', 'Who is this device for? Choose once.')}</p>
      <button class="btn primary big block" style="margin-top:6px" onclick="startWorkerLogin()">👷 ${t('roleWorker')}</button>
      <div class="login-chooser-divider"><span>${bi('लॉगिन करें इस रूप में', 'Login as')}</span></div>
      <div class="role-grid">${ADMIN_ROLE_TILES.map(r => `<button class="role-tile" onclick="startHrLogin('${r.role}')">${icon(r.icon)}<span>${bi(r.hi, r.en)}</span></button>`).join('')}</div>
      <button class="link-btn small" style="margin-top:16px" onclick="renderKioskPair()">🖥️ Gate tablet (kiosk)</button>
      <button class="link-btn small" style="margin-top:6px" onclick="location.hash='#/settings';render()">${t('serverSettings')}</button>
    </div>
  `);
}
// Mirrors rbac.js ROLES — every hr_users role gets its own named door into the same
// email+password form (server still decides the real role; this is just so nobody has
// to remember "HR" covers Finance/Security/etc. too).
const ADMIN_ROLE_TILES = [
  { role: 'central_hr', icon: 'shield', hi: 'एचआर', en: 'HR' },
  { role: 'site_hr', icon: 'user', hi: 'टीम लीड', en: 'Team Lead' },
  { role: 'reporting_manager', icon: 'chart', hi: 'रिपोर्टिंग मैनेजर', en: 'Reporting Manager' },
  { role: 'location_head', icon: 'pin', hi: 'लोकेशन हेड', en: 'Location Head' },
  { role: 'vendor_coordinator', icon: 'building', hi: 'वेंडर कोऑर्डिनेटर', en: 'Vendor Coordinator' },
  { role: 'mis_finance', icon: 'ledger', hi: 'फाइनेंस / एमआईएस', en: 'Finance / MIS' },
  { role: 'security', icon: 'search', hi: 'सिक्योरिटी', en: 'Security' },
  { role: 'system_admin', icon: 'key', hi: 'सिस्टम एडमिन', en: 'System Admin' },
  { role: 'admin', icon: 'user', hi: 'एडमिन', en: 'Admin' },
  { role: 'super_admin', icon: 'key', hi: 'सुपर एडमिन', en: 'Super Admin' },
];
// Hidden escape hatch: 7 taps on the app name within 3 s clears the device mode (and
// any session) and brings the chooser back - for an admin re-purposing a phone or
// un-pairing a tablet. Deliberately not a visible button on the kiosk.
let modeTaps = [];
async function modeSwitchTap() {
  const now = Date.now();
  modeTaps = modeTaps.filter(ts => now - ts < 3000); modeTaps.push(now);
  if (modeTaps.length >= 7) {
    modeTaps = [];
    // A gate tablet can only be un-paired by someone with an HR login - otherwise any
    // worker at the gate could tap the title seven times and take the tablet offline.
    if (getAppMode() === 'kiosk') return renderKioskUnlock();
    if (!(await askConfirm(biText('डिवाइस का मोड बदलें?', 'Change what this device is for?'), biText('यह साइन-आउट कर देगा और पहली स्क्रीन दोबारा दिखाएगा।', 'This signs out and shows the first screen again.'), { danger: true, confirmLabel: biText('बदलें', 'Change') }))) return;
    resetDeviceMode();
  }
}
function resetDeviceMode() {
  kioskNative(false);
  setAppMode(''); clearSessionData(); loginState = {};
  location.hash = '#/'; render();
}
function renderKioskUnlock() {
  const el = document.createElement('div');
  el.className = 'result-screen queued';
  el.innerHTML = `
    <div class="card" style="max-width:380px;width:100%;text-align:left">
      <h3>${icon('shield')} Unlock gate tablet</h3>
      <p class="muted small">Sign in with an HR login to change this tablet's mode.</p>
      <label>Email</label><input id="ku_email" class="input" type="email" autocomplete="username" />
      <label>${t('password')}</label><input id="ku_pw" class="input" type="password" autocomplete="current-password" />
      <button class="btn primary block" id="ku_go">Unlock</button>
      <button class="btn secondary block" id="ku_cancel">${t('cancel')}</button>
    </div>`;
  document.body.appendChild(el);
  el.querySelector('#ku_cancel').onclick = () => el.remove();
  el.querySelector('#ku_go').onclick = async () => {
    const email = el.querySelector('#ku_email').value.trim(), password = el.querySelector('#ku_pw').value;
    try {
      const kioskSession = getSession();
      const r = await window.Api.hrLogin(email, password); // verifies the credentials; the kiosk session is kept until reset
      if (!r.token) throw new Error('Login failed');
      el.remove();
      if (kioskSession) setSessionData(kioskSession);
      if (await askConfirm(`Unlock as ${r.hrUser.name}?`, 'The tablet leaves kiosk mode and will need pairing again.', { danger: true, confirmLabel: 'Unlock' })) resetDeviceMode();
    } catch (e) { toast(e.message, 'error'); }
  };
}

function renderSettings() {
  const current = getApiBase();
  const updater = window.TSGNative;
  renderShell(`
    <div class="card center-card">
      <h3><span class="icon-inline" style="width:20px;height:20px;margin-right:6px">${icon('plug')}</span>${t('serverSettings')}</h3>
      <p class="muted small">${t('serverSettingsHint')}</p>
      <input id="apiBaseInput" class="input" placeholder="http://192.168.1.23:4000" value="${esc(current)}" />
      <button class="btn secondary block" onclick="testConnection()">${t('testConnection')}</button>
      <div id="connStatus"></div>
      <button class="btn primary block" style="margin-top:10px" onclick="saveApiBase()">${t('save')}</button>
      ${current ? `<button class="link-btn small" style="margin-top:10px" onclick="location.hash='#/';render()">${t('back')}</button>` : ''}
    </div>
    ${updater?.getOtaStatus ? `<div class="card center-card">
      <h3>${bi('ऐप अपडेट', 'App update')}</h3>
      <p class="muted small" id="appUpdateStatus" role="status">${bi('ऐप वर्ज़न देखा जा रहा है…', 'Checking active version…')}</p>
      <button type="button" class="btn secondary block" id="appUpdateButton">${bi('अपडेट जाँचें', 'Check for update')}</button>
    </div>` : ''}
  `);
  const status = document.getElementById('appUpdateStatus');
  const update = document.getElementById('appUpdateButton');
  if (status && update) {
    updater.getOtaStatus().then(({ native, active }) => {
      status.textContent = `App ${native} · Active bundle: ${active}`;
    }).catch(error => { status.textContent = error.message || 'Could not read the active version.'; });
    update.onclick = async () => {
      update.disabled = true;
      status.textContent = biText('अपडेट जाँचा जा रहा है…', 'Checking and applying any available update…');
      try {
        const applied = await updater.applyOtaUpdate();
        status.textContent = applied ? 'Update applied.' : 'You already have the latest update.';
      } catch (error) {
        status.textContent = error.message || 'Update failed. Check the connection and try again.';
      } finally { update.disabled = false; }
    };
  }
}
async function testConnection() {
  const url = document.getElementById('apiBaseInput').value.trim();
  const statusEl = document.getElementById('connStatus');
  statusEl.className = 'gps-status loading';
  statusEl.innerHTML = spinnerRow(t('checkingConnection'));
  setApiBase(url);
  const result = await window.Api.checkHealth();
  if (result.ok) { statusEl.className = 'gps-status ok'; statusEl.innerHTML = '✅ ' + t('connectionOk'); }
  else { statusEl.className = 'gps-status bad'; statusEl.innerHTML = '❌ ' + esc(result.error); }
}
function saveApiBase() {
  const url = document.getElementById('apiBaseInput').value.trim();
  if (!url) { toast(t('enterServerUrl'), 'error'); return; }
  setApiBase(url);
  toast(t('serverSaved'), 'success');
  location.hash = '#/'; render();
}

// BRD §10 screen 3: "Resend after 30 s." The button counts down, then enables. (The
// server enforces the same wait and the 15-minute lock after 3 wrong OTPs.)
let resendTimer = null;
function resendOtpButton(onclickJs, seconds) {
  clearInterval(resendTimer);
  let left = seconds || 30;
  resendTimer = setInterval(() => {
    const b = document.getElementById('resendOtpBtn');
    if (!b) { clearInterval(resendTimer); return; }
    left -= 1;
    if (left <= 0) { clearInterval(resendTimer); b.disabled = false; b.textContent = 'Resend OTP / OTP फिर भेजें'; }
    else b.textContent = `Resend OTP in ${left} s`;
  }, 1000);
  return `<button id="resendOtpBtn" class="link-btn small" disabled onclick="${onclickJs}">Resend OTP in ${left} s</button>`;
}

// ---------------- Worker: login ----------------

let loginState = {};

function startWorkerLogin() {
  // Starting a fresh login means whatever session was in storage is being replaced -
  // otherwise renderShell draws the old session's bottom nav under the login card.
  clearSessionData();
  loginState = { step: 'mobile' };
  renderShell(`
    <div class="card center-card">
      <div class="login-mark worker">${icon('user')}</div>
      <h3>${t('mobileNumber')}</h3>
      <p class="login-sub">${bi('वही नंबर जो आपके पास है - OTP इसी पर आएगा', 'The number you carry - the OTP comes to it')}</p>
      <input id="loginMobile" class="input big-digits" maxlength="10" inputmode="numeric" placeholder="98xxxxxxxx" />
      <button class="btn primary block" onclick="workerRequestOtp()">${t('sendOtp')}</button>
    </div>
  `);
}
// Where the OTP went (the server picks WhatsApp first for a mobile, SMS if that fails),
// plus the "send on SMS instead" escape hatch when it went by WhatsApp - the worker may
// have WhatsApp on a different number, or none at all.
function otpSentLine(result, mobile, smsOnclick) {
  if (result.devOtp) return `<p class="muted small">${t('otpHint')}: ${result.devOtp}</p>`;
  const where = { whatsapp: `WhatsApp (${esc(mobile)})`, sms: `SMS (${esc(mobile)})`, email: esc(mobile) }[result.channel] || esc(mobile);
  const icon = result.channel === 'whatsapp' ? '💬 ' : result.channel === 'sms' ? '📩 ' : '';
  return `<p class="muted small">${icon}${bi('OTP भेजा गया', 'OTP sent to')} ${where}</p>` +
    (result.channel === 'whatsapp' && smsOnclick ? `<button class="link-btn small" onclick="${smsOnclick}">${bi('WhatsApp पर नहीं आया? SMS पर भेजें', "Didn't get it on WhatsApp? Send on SMS")}</button>` : '');
}
async function workerRequestOtp(resend, channel) {
  const mobile = resend ? loginState.mobile : document.getElementById('loginMobile').value.trim();
  if (!/^\d{10}$/.test(mobile)) { toast(t('invalidMobile'), 'error'); return; }
  try {
    const result = await window.Api.workerOtpRequest(mobile, channel);
    loginState = { step: 'otp', mobile };
    // Temporary (Harpreet, 2026-10-14; extended 2026-10-30): no WhatsApp/SMS gateway is
    // live yet, so while DEV_BYPASS or (for real worker logins) SKIP_WORKER_OTP is set,
    // the server echoes the OTP back instead of delivering it (devOtp) - skip straight
    // to verifying with that code so entering the mobile number alone logs a worker in.
    // Nothing to undo later: the day the env var comes off Railway, devOtp stops
    // arriving and this block simply never runs again.
    if (result.devOtp) return workerVerifyOtp(result.devOtp);
    renderShell(`
      <div class="card center-card">
        <h3>${t('enterOtp')}</h3>
        ${otpSentLine(result, mobile, "workerRequestOtp(true, 'sms')")}
        <input id="loginOtp" class="input" maxlength="6" inputmode="numeric" autocomplete="one-time-code" />
        ${resendOtpButton("workerRequestOtp(true)", result.resendInSeconds)}
        <button class="btn primary block" onclick="workerVerifyOtp()">${t('verify')}</button>
      </div>
    `);
  } catch (e) { toast(e.message, 'error'); }
}
async function workerVerifyOtp(otpOverride) {
  const otp = otpOverride || document.getElementById('loginOtp').value.trim();
  try {
    const result = await window.Api.workerOtpVerify(loginState.mobile, otp);
    setSessionData({ token: result.token, role: 'worker', mobile: loginState.mobile, workerId: result.worker.id });
    loginState = {}; // otherwise a stale step:'otp' would hijack the back button deep in the app later
    if (result.worker.status === 'approved') location.hash = '#/w/home';
    else if (result.worker.status === 'draft') location.hash = '#/w/register';
    else location.hash = '#/w/pending';
    render();
  } catch (e) { toast(e.message, 'error'); }
}

function requireWorker() {
  const s = getSession();
  if (!s || s.role !== 'worker') { location.hash = '#/'; render(); return false; }
  return true;
}

// ---------------- Worker: registration wizard ----------------

// BRD §10 registration, one task per screen (design rule 6), in the BRD's order:
// consent → photo → Aadhaar → PAN → job → vendor + site → education → review.
// Headings are Hindi first, English below (rule 2) and each step is read aloud; choices
// are picture tiles with a tick (rule 5). Everything is saved to the server as the
// worker goes, so leaving and coming back resumes where they were.
let regState = { step: 1 };
const REG_STEPS = 5;
// A select dropdown was the one field on this screen not built from tiles - inconsistent
// with the rest of the app's tap-to-pick pattern (2026-10-23 UX audit).
const GENDER_TILES = [{ id: 'male', hi: 'पुरुष', en: 'Male', icon: '👨' }, { id: 'female', hi: 'महिला', en: 'Female', icon: '👩' }, { id: 'other', hi: 'अन्य', en: 'Other', icon: '⚧' }];

// Hindi first, English below.
function bi(hi, en) {
  // Single-language mode: that language is the primary text, not the small grey
  // secondary line it is when both are shown together.
  if (currentLang === 'en') return `<span class="bi-en solo">${en}</span>`;
  if (currentLang === 'hi') return `<span class="bi-hi solo">${hi}</span>`;
  return `<span class="bi-hi">${hi}</span><span class="bi-en">${en}</span>`;
}
// Plain-text form of bi() for places that can't take HTML: placeholder/title
// attributes and toast() messages.
function biText(hi, en) {
  if (currentLang === 'en') return en;
  if (currentLang === 'hi') return hi;
  return `${hi} / ${en}`;
}
function regHeader(n, hi, en) {
  speak(hi, en);
  return `<div class="muted small">${n} / ${REG_STEPS}</div><div class="step-bar"><div style="width:${Math.round(n / REG_STEPS * 100)}%"></div></div><h3>${bi(hi, en)}</h3>`;
}
function regNav(back, nextLabel, nextFn, disabled) {
  return `<div class="wizard-actions">
    ${back ? `<button class="btn secondary" onclick="renderRegStep(${back})">${t('back')}</button>` : '<span></span>'}
    ${nextFn ? `<button class="btn primary" ${disabled ? 'disabled' : ''} onclick="${nextFn}">${nextLabel || t('next')}</button>` : ''}
  </div>`;
}
// Picture tiles with a tick (rule 5). `field` is the worker property; `pick` the handler.
function tiles(items, selected, pick) {
  return `<div class="tile-grid">${items.map(i => `
    <button class="tile ${i.id === selected ? 'selected' : ''}" onclick="${pick}('${i.id}')">
      <span class="tile-icon">${i.icon || '•'}</span>
      ${currentLang !== 'en' ? `<span class="tile-hi">${esc(i.hi || i.name_hi || '')}</span>` : ''}
      ${currentLang !== 'hi' ? `<span class="tile-en">${esc(i.en || i.name || '')}</span>` : ''}
      ${i.id === selected ? '<span class="tile-tick">✓</span>' : ''}
    </button>`).join('')}</div>`;
}

function renderRegister() {
  if (!requireWorker()) return;
  withLoading(() => Promise.all([window.Api.getMe(), window.Api.registrationOptions()]), ([w, opts]) => {
    regState = { ...regState, worker: w, opts };
    if (w.status !== 'draft' && w.status !== 'sent_back') { location.hash = w.status === 'approved' ? '#/w/home' : '#/w/pending'; render(); return; }
    // Resume at the first unfinished step.
    if (!regState.resumed) {
      regState.resumed = true;
      const done = [w.consent_version === opts.consent.version, !!w.aadhaar_verified && !!w.name && !!w.pan_verified,
        !!(w.job_id && w.vendor_id && w.location_id), !!w.qualification];
      const first = done.indexOf(false);
      regState.step = first === -1 ? REG_STEPS : first + 1;
    }
    renderRegStep(regState.step || 1);
  });
}

async function renderRegStep(step) {
  regState.step = step;
  return [null, regConsent, regAadhaarPan, regWork, regEducation, regReview][step]();
}
async function regSave(fields, nextStep) {
  try {
    regState.worker = await window.Api.updateMe(fields);
    if (nextStep) renderRegStep(nextStep);
    return true;
  } catch (e) { toast(e.message, 'error'); return false; }
}

// ---- 1 Consent (screen 4: read aloud, tick required, saved with date/time/version) ----
// A scannable icon summary (2026-10-23 UX audit) goes above the full legal text, not
// instead of it - the DPDP notice wording itself is untouched (pending legal sign-off,
// see registrationOptions.js), only collapsed behind "Read the full consent text" so a
// first-time worker isn't met with a wall of text as the very first screen in the app.
function regConsent() {
  const c = regState.opts.consent;
  const w = regState.worker;
  const accepted = w.consent_version === c.version;
  renderShell(`
    <div class="card">
      ${regHeader(1, 'सहमति', 'Consent')}
      <div class="consent-summary">
        <div class="consent-point"><span class="consent-icon">🪪</span>${bi('आपका मोबाइल, फोटो, आधार (सिर्फ़ छुपा नंबर), पैन, काम - सिर्फ़ पहचान जाँचने के लिए', 'Your mobile, photo, Aadhaar (masked only), PAN and job - only to verify your identity')}</div>
        <div class="consent-point"><span class="consent-icon">📍</span>${bi('लोकेशन और सेल्फ़ी सिर्फ़ हाज़िरी लगाते समय ली जाती है', 'Location and selfie are taken only when you punch in or out')}</div>
        <div class="consent-point"><span class="consent-icon">💰</span>${bi('आपकी हाज़िरी से ही आपके वेंडर को भुगतान होता है', 'Your attendance record is what pays your vendor')}</div>
        <div class="consent-point"><span class="consent-icon">🗑️</span>${bi('हाज़िरी की सेल्फ़ी 90 दिन बाद अपने आप मिट जाती है', 'Attendance selfies are deleted automatically after 90 days')}</div>
        <div class="consent-point"><span class="consent-icon">✋</span>${bi('आप कभी भी अपना डेटा देख/सुधार सकते हैं या सहमति वापस ले सकते हैं', 'You can see or correct your data, or withdraw consent, anytime')}</div>
      </div>
      <details class="consent-details">
        <summary class="link-btn small">${biText('पूरी सहमति पढ़ें', 'Read the full consent text')}</summary>
        ${currentLang !== 'en' ? `<p class="consent-text bi-hi">${esc(c.hi)}</p>` : ''}
        ${currentLang !== 'hi' ? `<p class="consent-text bi-en">${esc(c.en)}</p>` : ''}
      </details>
      <label class="consent-row" style="margin-top:14px"><input type="checkbox" id="f_consent" ${accepted ? 'checked' : ''} /><span>${bi('मैं सहमत हूँ', 'I agree')}</span></label>
      ${regNav(null, null, 'regConsentNext()')}
    </div>`);
}
async function regConsentNext() {
  if (!document.getElementById('f_consent').checked) { toast(biText('"मैं सहमत हूँ" पर टिक करें', 'Tick "I agree" to continue'), 'error'); return; }
  try {
    regState.worker = await window.Api.giveConsent(regState.opts.consent.version, currentLang);
    renderRegStep(2);
  } catch (e) { toast(e.message, 'error'); }
}

// ---- 2 Aadhaar + PAN, both via DigiLocker (screens 6+7 merged) ----
// DigiLocker-only now (2026-10-15, Harpreet): the QR-photo/live-scanner paths are gone,
// since a worker's photo has to come from somewhere, and only DigiLocker provides one -
// see regPhoto's removal and kyc.js's digilocker/:id/complete. Every worker now proves
// Aadhaar ownership through the OTP, no exceptions.
// Merged with the old standalone PAN screen (2026-10-23, Harpreet: "7 pages lagta hai,
// aasan karo") - the same DigiLocker fetch already returns PAN along with Aadhaar for
// most workers (see kyc.js), so a worker who completes DigiLocker once typically has
// both ticked off before they ever see a "Next" button, cutting a whole screen for them.
// The manual-PAN fallback (no PAN in the DigiLocker response) still works, just inline.
function regAadhaarPan() {
  const w = regState.worker;
  renderShell(`
    <div class="card">
      ${regHeader(2, 'आधार और पैन', 'Aadhaar and PAN')}
      ${regState.aadhaarNameWarning ? `<div class="gps-status bad">${biText('आधार पर नाम है', 'Name on Aadhaar is')} "${esc(regState.aadhaarNameWarning)}" - ${biText('नीचे आपका नाम इससे मेल खाना चाहिए।', 'your name below must match it.')}
        <button class="btn secondary small" style="margin-top:6px" onclick="useAadhaarName()">${biText('आधार वाला नाम इस्तेमाल करें', 'Use Aadhaar name')}</button></div>` : ''}
      <div class="kyc-status ${w.aadhaar_verified ? 'ok' : ''}">${w.aadhaar_verified ? '✅ ' + bi('आधार सत्यापित', 'Aadhaar verified') + (w.aadhaar_masked ? ` - ${esc(w.aadhaar_masked)}` : '') : '⏳ ' + bi('आधार की पुष्टि बाकी है', 'Aadhaar not yet verified')}</div>
      ${!w.aadhaar_verified ? `
        <div class="info-summary">
          <div class="info-point"><span class="info-icon">1️⃣</span>${bi('नीचे बटन दबाएँ - आपका फ़ोन ब्राउज़र में खुलेगा', 'Tap the button below - your phone will open a browser')}</div>
          <div class="info-point"><span class="info-icon">2️⃣</span>${bi('आधार से जुड़े मोबाइल पर आया OTP डालें', 'Enter the OTP sent to the mobile linked to your Aadhaar')}</div>
          <div class="info-point"><span class="info-icon">3️⃣</span>${bi('फिर वापस इस ऐप में आएँ - यहाँ एक बटन दबाकर पूरा करें', 'Then come back to this app - tap one button here to finish')}</div>
        </div>
        <button class="btn primary block big" onclick="startDigilocker()">🔐 ${bi('आधार OTP से पुष्टि करें', 'Verify Aadhaar with OTP')}</button>
        <p class="muted small">${bi('आपकी फोटो, जानकारी और पैन भी यहीं से आएगा।', 'Your photo, details and PAN come from here too.')}</p>` : ''}
      ${w.aadhaar_verified ? `
        <label>${t('fullName')}</label><input id="f_name" class="input" value="${esc(w.name||'')}" />
        <label>${t('fatherName')}</label><input id="f_father" class="input" value="${esc(w.father_name||'')}" />
        <label>${t('dob')}</label><input id="f_dob" type="date" class="input" value="${esc(w.dob||'')}" />
        <label>${t('gender')}</label>
        <input type="hidden" id="f_gender" value="${esc(w.gender||'')}" />
        ${tiles(GENDER_TILES, w.gender, 'regSetGender')}
        <label>${t('address')}</label><textarea id="f_address" class="input">${esc(w.address||'')}</textarea>
        <label>${t('emergencyContact')}</label><input id="f_emg" class="input" maxlength="10" inputmode="numeric" value="${esc(w.emergency_contact||'')}" />
        <div class="kyc-status ${w.pan_verified?'ok':''}" style="margin-top:14px">${w.pan_verified ? '✅ ' + bi('पैन की पुष्टि हो गई', 'PAN verified') + (w.pan_number ? ` · ${esc(w.pan_number.slice(0, 2))}XXXXXXX${esc(w.pan_number.slice(-1))}` : '') : '⏳ ' + bi('पैन की पुष्टि बाकी है', 'PAN not yet verified')}</div>
        ${!w.pan_verified ? `
          ${w.pan_photo_data_url ? `<img src="${imgSrc(w.pan_photo_data_url)}" alt="" class="selfie-preview" style="border-radius:8px;max-height:140px" />` : ''}
          <button class="btn secondary block" onclick="regPanPhoto()">📷 ${w.pan_photo_data_url ? bi('पैन की फोटो फिर से लें', 'Retake PAN photo') : bi('पैन कार्ड की फोटो लें', 'Take photo of PAN card')}</button>
          ${regState.panRead ? `<div class="kyc-status">${biText('फोटो से पैन पढ़ा गया', 'PAN read from photo')}: <b>${esc(regState.panRead.panNumber)}</b>${regState.panRead.nameOnCard ? ` · ${esc(regState.panRead.nameOnCard)}` : ''}</div>
            <button class="btn primary block" onclick="verifyPan(true)">${biText('हाँ, यह पैन सत्यापित करें', 'Yes, verify this PAN')}</button>` : ''}
          ${regState.panManual ? `
            <input id="f_pan" class="input" maxlength="10" placeholder="ABCDE1234F" style="text-transform:uppercase" />
            <button class="btn secondary block" onclick="verifyPan(false)">${biText('पैन सत्यापित करें', 'Verify PAN')}</button>
          ` : `<button class="link-btn small" onclick="regShowPanManual()">${biText('फोटो नहीं ले पा रहे? पैन टाइप करें', "Can't take a photo? Type the PAN instead")}</button>`}
        ` : ''}
        ${(!w.pan_verified) && regState.opts.devSkipAllowed ? `
          <div class="gps-status warn" style="margin-top:16px">
            <div>${t('devSkipHint')}</div>
            <button class="btn warn block" style="margin-top:8px" onclick="skipKycDev()">${t('devSkipButton')}</button>
          </div>` : ''}
        <details style="margin-top:12px"><summary class="link-btn small">${bi('बैंक पासबुक (अगर ज़रूरत हो)', 'Bank passbook (if needed)')}</summary>
          ${w.bank_passbook_data_url ? `<img src="${imgSrc(w.bank_passbook_data_url)}" alt="" class="selfie-preview" style="border-radius:8px;max-height:120px" />` : ''}
          <button class="btn secondary small" onclick="regPassbookPhoto()">📷 ${w.bank_passbook_data_url ? 'Retake' : 'Take photo'}</button>
        </details>` : ''}
      ${regNav(1, null, 'regAadhaarPanNext()', !(w.aadhaar_verified && w.pan_verified))}
    </div>`);
}
// The mismatch happens BEFORE aadhaar_verified is true (that's exactly when the name
// doesn't match yet), so the name field below isn't even on screen at this point - fix
// and retry through the API directly instead of touching a DOM field that may not exist.
async function useAadhaarName() {
  const name = regState.aadhaarNameWarning;
  regState.aadhaarNameWarning = null;
  toast(biText('नाम ठीक किया जा रहा है…', 'Fixing name…'), 'info');
  if (await regSave({ name })) checkDigilockerComplete();
}
async function regAadhaarPanNext() {
  const get = id => document.getElementById(id).value.trim();
  const fields = { name: get('f_name'), fatherName: get('f_father'), dob: get('f_dob'), gender: get('f_gender'), address: get('f_address'), emergencyContact: get('f_emg') };
  if (!fields.name) { toast(biText('नाम ज़रूरी है', 'Name is required'), 'error'); return; }
  regSave(fields, 3);
}
// A PAN action below the name/Aadhaar fields (photo, verify, passbook, dev-skip)
// re-renders this same screen from saved server data - without this, whatever the
// worker had typed into name/father/dob/etc but not yet submitted (that only happens on
// "Next") would vanish the moment they tapped one of those buttons (2026-10-23, Harpreet:
// reported the name field going blank after tapping a field below it). Call before
// anything that replaces regState.worker, then spread the result back over the fresh
// copy: `regState.worker = { ...fresh, ...captureAadhaarPanFormFields() }`.
function captureAadhaarPanFormFields() {
  const el = document.getElementById('f_name');
  if (!el) return {}; // form not on screen yet (Aadhaar not verified) - nothing to capture
  const get = id => { const e = document.getElementById(id); return e ? e.value : undefined; };
  return { name: get('f_name'), father_name: get('f_father'), dob: get('f_dob'), gender: get('f_gender'), address: get('f_address'), emergency_contact: get('f_emg') };
}
function regShowPanManual() {
  regState.worker = { ...regState.worker, ...captureAadhaarPanFormFields() };
  regState.panManual = true;
  renderRegStep(2);
}
function regSetGender(value) {
  regState.worker = { ...regState.worker, ...captureAadhaarPanFormFields(), gender: value };
  renderRegStep(2);
}
async function skipKycDev() {
  const captured = captureAadhaarPanFormFields();
  try {
    const result = await window.Api.skipKycDev();
    regState.worker = { ...result.worker, ...captured };
    toast(biText('KYC छोड़ दिया गया (dev mode)', 'KYC skipped (dev mode)'), 'success');
    renderRegStep(2);
  } catch (e) { toast(e.message, 'error'); }
}
async function startDigilocker() {
  try {
    // No dedicated web callback endpoint exists for this pilot, so the worker
    // completes consent in the system browser then manually returns to the app and
    // taps "I've completed verification" to fetch the result using the request id
    // we already hold - see tsg-workforce-backend/README for the real flow this
    // simplifies.
    // The server picks the return page (its own /api/kyc/digilocker/return) which tells the
    // worker to come back to the app and tap "I've completed verification".
    const result = await window.Api.digilockerInit();
    regState.digilockerId = result.id;
    window.open(result.url, '_system');
    toast(biText('ब्राउज़र में DigiLocker पूरा करें, फिर वापस आकर "I\'ve completed verification" दबाएँ', 'Complete DigiLocker in the browser, then come back and tap "I\'ve completed verification"'), 'info');
    renderDigilockerContinueButton();
  } catch (e) { toast(e.message, 'error'); }
}
function renderDigilockerContinueButton() {
  const container = document.querySelector('.content .card');
  if (!container) return;
  // A worker who just switched to the browser and back needs to be told WHY they're
  // tapping this, not just handed a bare button (2026-10-23 UX audit).
  const note = document.createElement('p');
  note.className = 'muted small';
  note.textContent = biText('वापस आ गए? OTP भर दिया हो तो नीचे दबाएँ', "Back? If you've entered the OTP, tap below");
  container.appendChild(note);
  const btn = document.createElement('button');
  btn.className = 'btn primary block';
  btn.textContent = biText('मैंने सत्यापन पूरा कर लिया है', "I've completed verification");
  btn.onclick = checkDigilockerComplete;
  container.appendChild(btn);
}
async function checkDigilockerComplete() {
  if (!regState.digilockerId) { toast(biText('पहले DigiLocker सत्यापन शुरू करें', 'Start DigiLocker verification first'), 'error'); return; }
  try {
    const result = await window.Api.digilockerComplete(regState.digilockerId);
    regState.worker = result.worker;
    toast(result.pan === 'verified' ? biText('आधार और पैन सत्यापित', 'Aadhaar and PAN verified') : biText('आधार सत्यापित', 'Aadhaar verified'), 'success');
    renderRegStep(2);
  } catch (e) {
    // R05: a name typed before DigiLocker (e.g. a resumed draft) that doesn't match -
    // offer the one-tap fix instead of just failing.
    if (e.data && e.data.aadhaarName) regState.aadhaarNameWarning = e.data.aadhaarName;
    toast(e.message, 'error');
    renderRegStep(2);
  }
}
// R04: PAN by photo - the server reads the number (OCR) and the worker only confirms it.
async function regPanPhoto() {
  const captured = captureAadhaarPanFormFields();
  const photo = await window.TSGNative.takeDocumentPhoto();
  if (!photo.ok) { toast(biText('कैमरा नहीं चला: ', 'Camera failed: ') + photo.error, 'error'); return; }
  toast(biText('पैन कार्ड पढ़ा जा रहा है…', 'Reading PAN card…'), 'info');
  try {
    regState.panRead = await window.Api.panPhoto(await shrinkDataUrl(photo.dataUrl, 1600, 0.85));
    regState.worker = { ...(await window.Api.getMe()), ...captured };
    renderRegStep(2);
  } catch (e) {
    regState.worker = { ...regState.worker, ...captured };
    regState.panRead = null;
    if (e.data && e.data.manualEntry) regState.panManual = true;
    toast(e.message, 'error');
    renderRegStep(2);
  }
}
async function verifyPan(fromPhoto) {
  let pan;
  if (!fromPhoto) {
    pan = document.getElementById('f_pan').value.trim().toUpperCase();
    if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) { toast(biText('सही पैन डालें, जैसे ABCDE1234F', 'Enter a valid PAN, e.g. ABCDE1234F'), 'error'); return; }
  }
  const captured = captureAadhaarPanFormFields();
  try {
    const result = await window.Api.panVerify(pan); // no pan = verify the number read from the photo
    regState.worker = { ...result.worker, ...captured };
    toast(biText('पैन सत्यापित हो गया', 'PAN verified'), 'success');
    renderRegStep(2);
  } catch (e) { toast(e.message, 'error'); }
}
// Design rule 4: "bank passbook if needed" - optional.
async function regPassbookPhoto() {
  const captured = captureAadhaarPanFormFields();
  const photo = await window.TSGNative.takeDocumentPhoto();
  if (!photo.ok) { toast(biText('कैमरा नहीं चला: ', 'Camera failed: ') + photo.error, 'error'); return; }
  if (await regSave({ bankPassbookDataUrl: await shrinkDataUrl(photo.dataUrl, 1600, 0.85) })) {
    regState.worker = { ...regState.worker, ...captured };
    renderRegStep(2);
  }
}

// ---- 3 Job + vendor + site (screens 8+9 merged: job from the admin list, vendor from
// the admin list, site set by GPS) ----
// Merged (2026-10-23, Harpreet: "7 pages lagta hai, aasan karo") - three quick picks
// that all answer "what/where will you work", so they read as one screen instead of two.
async function regWork() {
  await withLoading(() => window.Api.listVendors(), (allVendors) => {
    const w = regState.worker;
    // R01: only vendors with a current contract (the server refuses others anyway).
    const today = todayStr(Date.now());
    const vendors = allVendors.filter(v => v.id === w.vendor_id || (v.status !== 'inactive' && !(v.contract_end && v.contract_end < today) && !(v.contract_start && v.contract_start > today)));
    renderShell(`
      <div class="card">
        ${regHeader(3, 'आपका काम और जगह', 'Your job and site')}
        <label>${bi('आपका काम', 'Your job')}</label>
        ${tiles(regState.opts.jobs, w.job_id, 'regPickJob')}
        <label style="margin-top:14px">${t('vendor')}</label>
        ${vendors.length === 0 ? `<div class="gps-status bad">${t('noVendorsLocationsYet')}</div>` :
          tiles(vendors.map(v => ({ id: v.id, en: v.name, icon: '🏢' })), w.vendor_id, 'regPickVendor')}
        <label style="margin-top:14px">${bi('काम की जगह', 'Work site')}</label>
        ${w.location_id ? `<div class="kyc-status ok">📍 ${esc(regState.siteName || (w.location && w.location.name) || 'Site set')}</div>` : ''}
        ${isAssisted() ? `<p class="muted small">Site is the Team Lead's location.</p>` :
          `<button class="btn ${w.location_id ? 'secondary' : 'primary'} block" onclick="regSiteFromGps()">📍 ${w.location_id ? bi('फिर से जाँचें', 'Check again') : bi('मेरी साइट GPS से पता करें', 'Find my site by GPS')}</button>`}
        ${regNav(2, null, 'renderRegStep(4)', !(w.job_id && w.vendor_id && w.location_id))}
      </div>`);
  });
}
async function regPickJob(id) { if (await regSave({ jobId: id })) renderRegStep(3); }
async function regPickVendor(id) { if (await regSave({ vendorId: id })) renderRegStep(3); }
async function regSiteFromGps() {
  toast(t('gpsChecking'), 'info');
  const pos = await window.TSGNative.getPosition();
  if (!pos.ok) { toast(pos.error, 'error'); return; }
  try {
    const r = await window.Api.siteFromGps(pos.lat, pos.lng, pos.accuracy);
    regState.worker = r.worker;
    regState.siteName = r.location.name;
    toast(`📍 ${r.location.name} (${r.location.distanceM} m)`, 'success');
    renderRegStep(3);
  } catch (e) { toast(e.message, 'error'); }
}

// ---- 6 Education + experience (screen 10: one choice each) ----
function regEducation() {
  const w = regState.worker;
  renderShell(`
    <div class="card">
      ${regHeader(4, 'पढ़ाई और अनुभव', 'Education and experience')}
      <label>${bi('पढ़ाई', 'Education')}</label>
      ${tiles(regState.opts.education, w.qualification, 'regPickEducation')}
      <label style="margin-top:14px">${bi('अनुभव', 'Experience')}</label>
      ${tiles(regState.opts.experience, w.experience, 'regPickExperience')}
      ${regNav(3, null, 'renderRegStep(5)', !w.qualification)}
    </div>`);
}
async function regPickEducation(id) { if (await regSave({ qualification: id })) renderRegStep(4); }
async function regPickExperience(id) { if (await regSave({ experience: id })) renderRegStep(4); }

// ---- 5 Review and submit (screen 11) ----
function regReview() {
  // Reload so vendor/site names (joined by GET /me) are current.
  withLoading(() => window.Api.getMe(), (fresh) => { regState.worker = fresh; regReviewRender(); });
}
function regReviewRender() {
  const w = regState.worker, o = regState.opts;
  const label = (list, id) => { const x = list.find(i => i.id === id); return x ? `${x.hi || x.name_hi || ''} / ${x.en || x.name}` : '-'; };
  // Icon-only edit buttons are a hard target to recognise and a small tap target (Fitts'
  // Law) for low-literacy, first-time-smartphone users - label it (2026-10-23 UX audit).
  const row = (hi, en, val, step) => `<tr><td class="muted">${bi(hi, en)}</td><td>${val}</td><td><button class="link-btn small" onclick="renderRegStep(${step})">✏️ ${biText('बदलें', 'Edit')}</button></td></tr>`;
  renderShell(`
    <div class="card">
      ${regHeader(5, 'जाँचें और भेजें', 'Check and submit')}
      ${w.photo_data_url ? `<img src="${imgSrc(w.photo_data_url)}" alt="" class="avatar" style="width:80px;height:80px;display:block;margin:0 auto 10px" />` : ''}
      <table class="tbl">
        ${row('नाम', 'Name', esc(w.name || '-'), 2)}
        ${row('आधार', 'Aadhaar', `${esc(w.aadhaar_masked || '-')} ${w.aadhaar_verified ? '✅' : '⏳'}`, 2)}
        ${row('पैन', 'PAN', `${w.pan_number ? '••••••' + esc(w.pan_number.slice(-4)) : '-'} ${w.pan_verified ? '✅' : '⏳'}`, 2)}
        ${row('काम', 'Job', esc(label(o.jobs, w.job_id)), 3)}
        ${row('वेंडर / साइट', 'Vendor / site', `${esc((w.vendor && w.vendor.name) || '-')} / ${esc((w.location && w.location.name) || regState.siteName || '-')}`, 3)}
        ${row('पढ़ाई', 'Education', esc(label(o.education, w.qualification)), 4)}
        ${row('अनुभव', 'Experience', esc(label(o.experience, w.experience)), 4)}
      </table>
      ${regNav(4, bi('HR को भेजें', 'Submit to HR'), 'regSubmit()')}
    </div>`);
}
async function regSubmit() {
  try {
    await window.Api.submitMe();
    toast(biText('HR की मंज़ूरी के लिए भेज दिया', 'Submitted for HR approval'), 'success');
    if (isAssisted()) return endAssistedSession();
    location.hash = '#/w/pending'; render();
  } catch (e) {
    toast(e.message, 'error');
    if (e.data && e.data.consentVersion) renderRegStep(1);
  }
}

// ---------------- Worker: pending / home / attendance / menu ----------------

function renderPending() {
  if (!requireWorker()) return;
  withLoading(() => window.Api.getMe(), (w) => {
    if (w.status === 'approved') { location.hash = '#/w/home'; render(); return; }
    // Not submitted yet (or Home tapped mid-registration): back to the wizard, never a
    // false "Registration submitted".
    if (w.status === 'draft') { location.hash = '#/w/register'; render(); return; }
    if (w.status === 'rejected') {
      speak('आपका पंजीकरण स्वीकार नहीं हुआ। टीम लीड से बात करें।', 'Your registration was not approved. Please talk to Team Lead.');
      renderShell(`
        <div class="card center-card">
          <div class="result-mark" style="color:var(--bad);font-size:48px">✕</div>
          <h3>${bi('पंजीकरण स्वीकार नहीं हुआ', 'Registration not approved')}</h3>
          ${w.reject_reason ? `<p><b>${bi('कारण', 'Reason')}:</b> ${esc(w.reject_reason)}</p>` : ''}
          <p class="muted">${bi('मदद के लिए टीम लीड से बात करें।', 'Talk to your Team Lead for help.')}</p>
          <button class="btn secondary block" onclick="renderPending()">${bi('फिर से देखें', 'Check again')}</button>
        </div>`);
      return;
    }
    renderShell(`
      <div class="card center-card">
        <h3>${t('pendingTitle')}</h3>
        <p>${t('pendingBody')}</p>
        <button class="btn secondary block" onclick="renderPending()">${bi('फिर से देखें', 'Check again')}</button>
        ${w.status === 'sent_back' ? `<p class="badge badge-warn">Sent back: ${esc(w.send_back_reason||'')}</p><button class="btn secondary" onclick="location.hash='#/w/register';render()">Edit & resubmit</button>` : ''}
        <div class="worker-summary">
          <div><b>${esc(w.name)}</b></div>
        </div>
      </div>
    `);
  });
}

// Last profile + punches kept on the phone so the home screen (and offline punching, R19)
// still works with no network.
const HOME_CACHE_KEY = 'tsg_home_cache';
async function loadWorkerHomeData() {
  try {
    const [w, punches] = await Promise.all([window.Api.getMe(), window.Api.myPunches()]);
    try { localStorage.setItem(HOME_CACHE_KEY, JSON.stringify({ w, punches })); } catch (e) { /* storage full */ }
    // Cached on the session (not just window._myWorker) so renderNav can decide the
    // Attendance tab's visibility on the very first paint too, not only after this load.
    const s = getSession();
    if (s && s.designation !== w.designation) setSessionData({ ...s, designation: w.designation });
    return { w, punches, offline: false };
  } catch (e) {
    if (e.status !== 0) throw e;
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem(HOME_CACHE_KEY) || 'null'); } catch (e2) { /* corrupt */ }
    if (!cached || !cached.w || cached.w.id !== (getSession() || {}).workerId) throw e;
    return { ...cached, offline: true };
  }
}

function renderWorkerHome() {
  if (!requireWorker()) return;
  withLoading(loadWorkerHomeData, ({ w, punches, offline }) => {
    if (w.status !== 'approved') { location.hash = '#/w/pending'; render(); return; }
    // Punches still waiting on the phone count for today's button state.
    const queued = offlineQueue().filter(i => i.workerId === w.id);
    const all = [...punches, ...queued.map(i => ({ type: i.payload.type, ts: i.capturedAt, result: 'ok', pending: true }))];
    window._myWorker = w; window._myPunches = all;
    const openIn = lastOpenPunchIn(all);
    const todayStatus = attendanceStatusForDay(all, todayStr(Date.now()));
    const completedToday = todayStatus.status !== 'absent' && todayStatus.outTime;

    let statusLine = '';
    if (completedToday) statusLine = `<div class="punch-status done">${t('alreadyOutToday')}</div>`;
    else if (openIn) statusLine = `<div class="punch-status in">${t('alreadyIn')} ${fmtTime(openIn.ts)}</div>`;
    else statusLine = `<div class="punch-status">${t('notPunched')}</div>`;

    renderShell(`
      ${offline ? `<div class="gps-status warn" style="margin-bottom:10px">📵 ${bi('नेटवर्क नहीं है - साइट के अंदर पंच फ़ोन में सेव होगा', 'No network - a punch inside the site is saved on the phone')}</div>` : ''}
      ${queued.length ? `<div class="gps-status warn" style="margin-bottom:10px">⏳ ${bi(`${queued.length} पंच भेजना बाकी है`, `${queued.length} punch(es) waiting to be sent`)}</div>` : ''}
      <div class="card">
        <div class="profile-header">
          ${avatarHtml(w)}
          <div class="profile-text">
            <h3>${esc(w.name)}</h3>
            <div class="muted small">${esc(w.vendor && w.vendor.name)} · ${esc(w.location && w.location.name)} · ${esc(w.designation)}</div>
          </div>
        </div>
        ${statusLine}
        <div id="punchArea">
          <button class="btn ${openIn?'warn':'success'} block big" ${completedToday?'disabled':''} onclick="doPunch()">
            ${openIn ? t('punchOut') : t('punchIn')}
          </button>
        </div>
        <div class="site-line"><span class="nav-icon">${icon('pin')}</span><span>${esc(w.location ? w.location.name : '')}</span><span class="small" style="opacity:.7">· ${w.location ? w.location.radius : ''} m</span></div>
        <button class="btn secondary block" onclick="checkMyLocation()"><span class="icon-inline">${icon('pin')}</span> ${t('checkLocation')}</button>
        <div id="gpsStatus"></div>
        <div id="gpsMap" class="map-box" style="display:none"></div>
      </div>
    `);
    if (completedToday) speak('आज का काम पूरा हो गया', 'Day complete');
    else if (openIn) speak(`आपने ${fmtTime(openIn.ts)} पर पंच इन किया। जाते समय पंच आउट करें।`, `Punched in at ${fmtTime(openIn.ts)}. Punch out when you leave.`);
    else speak('पंच इन करने के लिए हरा बटन दबाएँ', 'Press the green button to punch in');
    // BRD §11 screen 1: "Shows inside or outside site" - without an extra tap.
    if (!completedToday) checkMyLocation();
    if (queued.length && !offline) syncOfflinePunches();
  }, t('checkingLocation'), 'worker:home');
}

async function checkMyLocation() {
  const w = window._myWorker;
  const loc = w && w.location;
  const statusEl = document.getElementById('gpsStatus');
  const mapEl = document.getElementById('gpsMap');
  statusEl.className = 'gps-status loading';
  statusEl.innerHTML = spinnerRow(t('gpsChecking'));
  mapEl.style.display = 'none';

  const pos = await window.TSGNative.getPosition();
  if (!pos.ok) { statusEl.className = 'gps-status bad'; statusEl.innerHTML = '❌ ' + esc(pos.error); return; }
  const accLimit = (loc && loc.accuracy_limit) || GPS_ACCURACY_LIMIT_M;
  const distance = loc ? Math.round(haversineMeters(pos.lat, pos.lng, loc.lat, loc.lng)) : null;
  const lowAcc = pos.accuracy && pos.accuracy > accLimit;
  const outside = loc && distance !== null && distance > loc.radius;

  let cls = 'ok', headline = '✅ ' + t('gpsInsideSite');
  if (lowAcc) { cls = 'warn'; headline = '⚠️ ' + t('gpsLowAccuracy'); }
  else if (outside) { cls = 'bad'; headline = '❌ ' + t('gpsOutsideSite'); }

  statusEl.className = 'gps-status ' + cls;
  statusEl.innerHTML = `
    <div>${headline}</div>
    <div class="gps-row"><span>${t('accuracyLabel')}</span><span>${Math.round(pos.accuracy||0)} m (limit ${accLimit} m)</span></div>
    ${loc ? `<div class="gps-row"><span>${t('distanceLabel')}</span><span>${distance} m (geofence ${loc.radius} m)</span></div>` : ''}
  `;

  if (loc && window.L) {
    mapEl.style.display = 'block'; mapEl.innerHTML = '';
    const map = L.map(mapEl, { zoomControl: false }).setView([loc.lat, loc.lng], 17);
    L.tileLayer(CARTO_TILE_URL, { maxZoom: 19, attribution: CARTO_ATTRIBUTION }).addTo(map);
    L.circle([loc.lat, loc.lng], { radius: loc.radius, color: '#1e40af', fillOpacity: 0.1 }).addTo(map);
    L.marker([loc.lat, loc.lng]).addTo(map).bindPopup(loc.name);
    L.circleMarker([pos.lat, pos.lng], { radius: 8, color: outside ? '#b91c1c' : '#16a34a', fillOpacity: 0.9 }).addTo(map).bindPopup('You');
    map.fitBounds(L.latLngBounds([[loc.lat, loc.lng], [pos.lat, pos.lng]]).pad(0.3));
    setTimeout(() => map.invalidateSize(), 100);
  }
}

// ---- Hands-free punch selfie: live camera preview (native, behind the WebView) with
// a circular guide overlay. Every ~1.2s the current frame is checked by OpenAI for "is
// a face framed here" (geminiClient.detectFace, server-side) - no shutter tap needed.
// Once detected, a full-quality frame is captured automatically and used as the punch
// selfie, which then goes through the actual identity check (compareFaces) as part of
// the punch itself. This detection step only answers "is a face here", never "whose".
function createScanOverlay() {
  const el = document.createElement('div');
  el.className = 'scan-overlay';
  el.innerHTML = `
    <div class="scan-guide-ring" id="scanRing"></div>
    <div class="scan-status" id="scanStatus">${t('scanHint')}</div>
    <button class="btn secondary scan-cancel" id="scanCancelBtn">${t('cancel')}</button>
  `;
  document.body.appendChild(el);
  return el;
}

function scanFaceForPunch() {
  return new Promise((resolve) => {
    (async () => {
      const startResult = await window.TSGNative.startFacePreview();
      if (!startResult.ok) { resolve({ ok: false, error: startResult.error }); return; }

      document.documentElement.style.background = 'transparent';
      document.body.classList.add('scanning-active');
      const overlay = createScanOverlay();
      // start() resolving doesn't guarantee the native camera session is actually
      // ready to serve capture calls yet - confirmed on-device the first sample right
      // after start() can fail with "Camera is not running". A short settle delay
      // avoids that instead of just burning the first poll attempt on it every time.
      await new Promise((r) => setTimeout(r, 500));
      const ringEl = overlay.querySelector('#scanRing');
      const statusEl = overlay.querySelector('#scanStatus');
      const cancelBtn = overlay.querySelector('#scanCancelBtn');

      let stopped = false;
      let attempts = 0;
      let apiFails = 0; // consecutive detect-call failures (OpenAI down / no network) → offer a manual shutter
      const MAX_ATTEMPTS = 20; // each attempt is faster now (smaller image, less dead time), so more fit in roughly the same wall-clock budget
      const shutter = async () => {
        if (stopped) return;
        statusEl.textContent = t('scanLocked');
        const photo = await window.TSGNative.capturePreviewPhoto();
        await cleanup();
        if (!photo.ok) { resolve({ ok: false, error: photo.error }); return; }
        resolve({ ok: true, dataUrl: photo.dataUrl, livenessFrameDataUrl: prevSampleDataUrl, manual: true });
      };
      const offerShutter = () => {
        if (overlay.querySelector('#scanShutterBtn')) return;
        const b = document.createElement('button');
        b.id = 'scanShutterBtn'; b.className = 'btn success scan-shutter'; b.textContent = bi('📷 फोटो लें', '📷 Take photo');
        b.onclick = shutter;
        overlay.appendChild(b);
        statusEl.textContent = bi('ऑटो-स्कैन उपलब्ध नहीं - बटन दबाकर फोटो लें', 'Auto-scan unavailable - tap to take the photo');
      };
      // Passive liveness (phase 1): the low-res preview sample from the attempt BEFORE
      // the one that locks is a free second frame, taken a fraction of a second earlier
      // - paired with the final full-quality capture for an anti-spoofing check on the
      // server (geminiClient.checkLiveness), no extra camera call or worker action needed.
      let prevSampleDataUrl = null;

      async function cleanup() {
        stopped = true;
        await window.TSGNative.stopFacePreview();
        document.documentElement.style.background = '';
        document.body.classList.remove('scanning-active');
        overlay.remove();
      }

      cancelBtn.onclick = async () => { await cleanup(); resolve({ ok: false, cancelled: true }); };

      async function loop() {
        if (stopped) return;
        attempts++;
        if (attempts > MAX_ATTEMPTS) { await cleanup(); resolve({ ok: false, error: t('scanTimeout') }); return; }

        const sample = await window.TSGNative.grabPreviewSample();
        if (stopped) return;
        if (!sample.ok) { statusEl.textContent = sample.error; setTimeout(loop, 800); return; }

        try {
          const detectResult = await window.Api.detectFace(sample.dataUrl);
          if (stopped) return;
          apiFails = 0;
          if (detectResult.faceDetected) {
            ringEl.classList.add('detected');
            statusEl.textContent = t('scanLocked');
            const photo = await window.TSGNative.capturePreviewPhoto();
            await cleanup();
            if (!photo.ok) { resolve({ ok: false, error: photo.error }); return; }
            resolve({ ok: true, dataUrl: photo.dataUrl, livenessFrameDataUrl: prevSampleDataUrl });
            return;
          }
          statusEl.textContent = detectResult.reason || t('scanHint');
        } catch (e) {
          if (stopped) return;
          statusEl.textContent = e.message || t('scanHint');
          // Two failed polls in a row (503 OpenAI, timeout, 5xx): don't burn five minutes
          // retrying - let the person take the photo themselves; the server still runs the
          // real face match on it.
          if (++apiFails >= 2) offerShutter();
        }
        // Skip attempt 1 as a liveness candidate - right after the camera opens,
        // auto-exposure/focus hasn't settled yet and the frame can come back black or
        // blank even though grabPreviewSample() reports ok (confirmed live: a real punch
        // got wrongly blocked as a spoof because the "earlier" frame was pitch black from
        // camera warm-up, not an actual spoof attempt). Only start offering frames once
        // the preview has had at least one full cycle to stabilize.
        if (attempts >= 2) prevSampleDataUrl = sample.dataUrl;
        // The round trip itself (upload + OpenAI inference) already paces each attempt -
        // this just stops back-to-back hammering if a response ever comes back instantly.
        setTimeout(loop, 300);
      }
      loop();
    })();
  });
}

async function doPunch() {
  const w = window._myWorker;
  const openIn = lastOpenPunchIn(window._myPunches || []);
  const type = openIn ? 'out' : 'in';

  const selfie = await scanFaceForPunch();
  if (!selfie.ok) {
    if (!selfie.cancelled) toast(selfie.error, 'error');
    return;
  }

  const area = document.getElementById('punchArea');
  area.innerHTML = spinnerRow(t('checkingLocation'));
  const pos = await window.TSGNative.getPosition();
  if (!pos.ok) { showResult(false, 'लोकेशन नहीं मिली', 'Location not available', [pos.error]); return; }
  // Fake-GPS signal from the phone (BRD R10); the server decides what to do with it.
  const integrity = window.TSGNative.mockLocationCheck ? await window.TSGNative.mockLocationCheck() : { ok: false };
  const selfieSmall = await shrinkDataUrl(selfie.dataUrl, 960, 0.8); // rule 9: weak networks
  // Already low-res (a preview sample, not a full capture) - only shrunk further if it
  // somehow came in larger than expected, to keep the liveness check cheap on data.
  const livenessFrameSmall = selfie.livenessFrameDataUrl ? await shrinkDataUrl(selfie.livenessFrameDataUrl, 640, 0.7) : null;

  const payload = { type, lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy, selfieDataUrl: selfieSmall,
    livenessFrameDataUrl: livenessFrameSmall,
    integrity: integrity.ok ? { mock: !!integrity.mock, legacyMockSetting: !!integrity.legacyMockSetting, fixesChecked: integrity.fixesChecked } : null };
  try {
    const result = await window.Api.punch(payload);
    punchDoneResult(type, result.ts, openIn);
  } catch (e) {
    // No network (BRD screen 7): keep it on the phone and send within 12 hours.
    if (e.status === 0 && typeof queueOfflinePunch === 'function') return queueOfflinePunch(payload, w);
    punchBlockedResult(e);
  }
}

// ---- Offline punch (BRD R19, §11 screen 7: "Allowed only inside the site. Send within
// 12 hours with the original time.") The punch is kept on the phone with Android's
// tamper-proof elapsed clock (not the wall clock); the server works out the real time
// and runs every normal check when it arrives. The inside-site check here is only so the
// worker isn't told "saved" for a punch the server will refuse.
const OFFLINE_KEY = 'tsg_offline_punches';
function offlineQueue() { try { return JSON.parse(localStorage.getItem(OFFLINE_KEY) || '[]'); } catch (e) { return []; } }
function setOfflineQueue(q) { try { localStorage.setItem(OFFLINE_KEY, JSON.stringify(q)); } catch (e) { /* storage full */ } }

async function queueOfflinePunch(payload, w) {
  const loc = w && w.location;
  if (!loc || haversineMeters(payload.lat, payload.lng, loc.lat, loc.lng) > loc.radius) {
    return showResult(false, 'नेटवर्क नहीं है', 'No network', [bi('बिना नेटवर्क पंच सिर्फ़ साइट के अंदर होता है', 'Offline punch is allowed only inside the site')]);
  }
  const clock = window.TSGNative.deviceClock ? await window.TSGNative.deviceClock() : { ok: false };
  if (!clock.ok) return showResult(false, 'नेटवर्क नहीं है', 'No network', [bi('नेटवर्क आने पर फिर पंच करें', 'Punch again when the network is back')]);
  const q = offlineQueue();
  q.push({ clientId: 'off_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), workerId: w.id, payload,
    capturedElapsedMs: clock.elapsedMs, capturedBootCount: clock.bootCount, capturedAt: Date.now() });
  setOfflineQueue(q);
  showResult('queued', 'फ़ोन में सेव हुआ', 'Saved on phone', [
    `${bi('समय', 'Time')}: <b>${fmtTime(Date.now())}</b>`,
    bi('नेटवर्क आते ही अपने-आप भेज दिया जाएगा (12 घंटे के अंदर)', 'Sent automatically when the network is back (within 12 hours)'),
  ]);
}

// Upload queued punches; runs on app start, when the network returns, and every minute
// while anything is waiting. A refusal by the server (4xx) is final and shown once.
let offlineSyncing = false;
async function syncOfflinePunches() {
  if (offlineSyncing) return;
  const s = getSession();
  if (!s || s.role !== 'worker' || s.assisted) return;
  const q = offlineQueue().filter(i => i.workerId === s.workerId);
  if (!q.length) return;
  offlineSyncing = true;
  try {
    for (const item of q) {
      const clock = await window.TSGNative.deviceClock();
      if (!clock.ok) break;
      try {
        await window.Api.offlinePunch({ ...item.payload, clientId: item.clientId, capturedElapsedMs: item.capturedElapsedMs,
          capturedBootCount: item.capturedBootCount, nowElapsedMs: clock.elapsedMs, nowBootCount: clock.bootCount });
        toast(`${bi('पंच भेज दिया', 'Offline punch sent')} (${fmtTime(item.capturedAt)})`, 'success');
      } catch (e) {
        if (e.status === 0) break; // still offline - try again later
        // Only a definitive refusal (bad request, forbidden, already punched, failed a
        // check) drops the punch. A 401 (session expired), 429 or any server/OpenAI
        // outage keeps it queued - it was being deleted on those too, losing real days.
        if (![400, 403, 409, 422].includes(e.status)) { if (e.status === 401) toast(bi('सेशन खत्म - दोबारा लॉगिन करें, पंच सुरक्षित है', 'Session expired - sign in again, your punch is kept'), 'error'); break; }
        toast(`${item.payload.type === 'in' ? bi('पंच इन', 'Punch-in') : bi('पंच आउट', 'Punch-out')} ${fmtTime(item.capturedAt)} ${bi('स्वीकार नहीं हुआ', 'not accepted')}: ${e.message}`, 'error');
      }
      setOfflineQueue(offlineQueue().filter(i => i.clientId !== item.clientId));
    }
  } finally { offlineSyncing = false; }
  if (location.hash === '#/w/home') renderWorkerHome();
}
window.addEventListener('online', syncOfflinePunches);
setInterval(() => { if (offlineQueue().length) syncOfflinePunches(); }, 60000);

// ---- Full-screen result, read aloud (BRD §7 rule 7, R11, §11 screens 3/5/6) ----
function showResult(ok, titleHi, titleEn, lines, onClose) {
  stopVoice();
  const el = document.createElement('div');
  el.className = 'result-screen ' + (ok === 'queued' ? 'queued' : ok ? 'ok' : 'bad');
  el.innerHTML = `
    <div class="result-mark">${ok === 'queued' ? '⏳' : ok ? '✓' : '✕'}</div>
    <div class="result-title">${bi(esc(titleHi), esc(titleEn))}</div>
    ${(lines || []).filter(Boolean).map(l => `<div class="result-line">${l}</div>`).join('')}
    <button class="btn secondary result-close">${bi('ठीक है', 'OK')}</button>`;
  document.body.appendChild(el);
  // Haptics: TTS can be off or drowned out at a gate; the pattern alone tells the worker.
  try { if (navigator.vibrate) navigator.vibrate(ok === 'queued' ? [120, 80, 120] : ok ? [220] : [90, 60, 90, 60, 220]); } catch (e) { /* unsupported */ }
  const close = () => { el.remove(); stopVoice(); if (onClose) onClose(); else renderWorkerHome(); };
  el.querySelector('.result-close').onclick = close;
  speak(`${titleHi}. ${(lines || []).map(l => String(l).replace(/<[^>]+>/g, '')).join('. ')}`, `${titleEn}. ${(lines || []).map(l => String(l).replace(/<[^>]+>/g, '')).join('. ')}`, true);
  return el;
}
function punchDoneResult(type, ts, openIn) {
  if (type === 'in') {
    showResult(true, 'पंच इन हो गया', 'Punched in', [`${bi('समय', 'Time')}: <b>${fmtTime(ts)}</b>`]);
  } else {
    const hours = openIn ? Math.round((ts - openIn.ts) / 360000) / 10 : null;
    showResult(true, 'पंच आउट हो गया', 'Punched out', [
      `${bi('समय', 'Time')}: <b>${fmtTime(ts)}</b>`,
      hours != null ? `${bi('काम के घंटे', 'Hours worked')}: <b>${hours}</b>` : '',
    ]);
  }
}
const BLOCK_REASON = {
  outside_geofence: ['आप साइट से बाहर हैं', 'You are outside the site'],
  low_accuracy: ['GPS कमज़ोर है - खुली जगह में जाएँ', 'Weak GPS - move to an open area'],
  device_mismatch: ['यह आपका रजिस्टर्ड फ़ोन नहीं है', 'This is not your registered phone'],
  face_mismatch: ['चेहरा मेल नहीं खाया', "Face didn't match"],
  spoof_suspected: ['असली सेल्फ़ी लें, फोटो की फोटो नहीं', 'Take a live selfie, not a photo of a photo'],
  fake_gps: ['नकली लोकेशन ऐप बंद करें', 'Turn off the fake-location app'],
};
function punchBlockedResult(e) {
  const d = e.data || {};
  const [hi, en] = BLOCK_REASON[d.reason] || ['पंच नहीं हुआ', 'Punch not saved'];
  const detail = d.distanceM != null ? `${d.distanceM} m · GPS ±${Math.round(d.accuracy || 0)} m` : '';
  showResult(false, hi, en, [esc(e.message), detail, d.reason ? bi('टीम लीड को सूचना दी गई', 'Team Lead / Security informed') : '']);
}

function renderWorkerAttendance() {
  if (!requireWorker()) return;
  loadWorkerAttendance();
}

// ---- My days (BRD §11 screen 9, R12): monthly calendar - green present, red absent,
// yellow missed punch, grey off day. Tap a day for its in/out times. Worker cannot edit
// (screen 10): the missed-punch button calls Team Lead.
async function loadWorkerAttendance() {
  renderShell(`<div class="card">${spinnerRow('Loading…')}</div>`);
  try {
    const [me, punches, myRegs] = await Promise.all([window.Api.getMe(), window.Api.myPunches(), window.Api.myRegularisations()]);
    const s = getSession();
    if (s && s.designation !== me.designation) setSessionData({ ...s, designation: me.designation });
    // Guards the route itself, not just the nav tab - a normal field worker who still has
    // this hash saved/bookmarked gets sent back to punch in/out instead of the calendar.
    if (!isOfficeDesignation(me.designation)) { location.hash = '#/w/home'; render(); return; }
    window._myWorker = me;
    window._calData = { me, punches, myRegs };
    if (!window._calMonth) window._calMonth = todayStr(Date.now()).slice(0, 7);
    renderWorkerCalendar();
  } catch (e) {
    if (e.status === 401) return sessionEnded(e.message);
    renderShell(`<div class="card">${errorState(e.message)}</div>`);
  }
}
function dayInfo(dayStr) {
  const { me, punches, myRegs } = window._calData;
  const today = todayStr(Date.now());
  const st = attendanceStatusForDay(punches, dayStr);
  const reg = myRegs.find(r => r.date === dayStr);
  const weeklyOff = me.location && me.location.weekly_off != null ? me.location.weekly_off : null;
  const dow = new Date(dayStr + 'T12:00:00Z').getUTCDay();
  const startDay = todayStr(me.created_at || 0);
  let kind;
  if (dayStr > today) kind = 'future';
  else if (st.status === 'present' || st.status === 'half_day') kind = 'present';
  else if (reg && reg.status === 'approved') kind = 'present';
  else if (st.status === 'missed_punch_out') kind = dayStr === today ? 'present' : 'missed';
  else if (weeklyOff === dow) kind = 'off';
  else if (dayStr < startDay || dayStr === today) kind = 'future'; // before joining / today not over yet
  else kind = 'absent';
  return { kind, st, reg };
}
function renderWorkerCalendar() {
  const month = window._calMonth;
  const [y, m] = month.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = first.getUTCDay(); // 0 = Sunday
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<div class="cal-cell empty"></div>');
  const counts = { present: 0, absent: 0, missed: 0, off: 0 };
  for (let d = 1; d <= daysInMonth; d++) {
    const dayStr = `${month}-${String(d).padStart(2, '0')}`;
    const { kind } = dayInfo(dayStr);
    if (counts[kind] != null) counts[kind]++;
    cells.push(`<button class="cal-cell ${kind}" onclick="showCalDay('${dayStr}')">${d}</button>`);
  }
  const shift = (delta) => { const dt = new Date(Date.UTC(y, m - 1 + delta, 1)); return dt.toISOString().slice(0, 7); };
  const locale = currentLang === 'en' ? 'en-IN' : 'hi-IN';
  const monthName = first.toLocaleDateString(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  // Hindi weekday initials, Sunday first (same column order as the English S M T W T F S).
  const dowLetters = currentLang === 'en' ? ['S', 'M', 'T', 'W', 'T', 'F', 'S'] : ['र', 'सो', 'मं', 'बु', 'गु', 'शु', 'श'];
  renderShell(`
    <div class="card">
      <h3>${bi('मेरे दिन', 'My days')}</h3>
      <div class="worker-summary" style="text-align:center;margin-bottom:12px">
        <div style="font-size:40px;font-weight:800;line-height:1;color:var(--primary-dark)">${counts.present}</div>
        <div class="muted small">${bi('इस महीने हाज़िर दिन', 'Present days this month')}</div>
      </div>
      <div class="cal-head">
        <button class="btn secondary small" onclick="window._calMonth='${shift(-1)}';renderWorkerCalendar()">‹</button>
        <b>${monthName}</b>
        <button class="btn secondary small" ${month >= todayStr(Date.now()).slice(0, 7) ? 'disabled' : ''} onclick="window._calMonth='${shift(1)}';renderWorkerCalendar()">›</button>
      </div>
      <div class="cal-grid">${dowLetters.map(x => `<div class="cal-dow">${x}</div>`).join('')}${cells.join('')}</div>
      <div class="cal-legend">
        <span><i class="present"></i>${bi('हाज़िर', 'Present')} ${counts.present}</span>
        <span><i class="absent"></i>${bi('ग़ैरहाज़िर', 'Absent')} ${counts.absent}</span>
        <span><i class="missed"></i>${bi('पंच छूटा', 'Missed punch')} ${counts.missed}</span>
        <span><i class="off"></i>${bi('छुट्टी', 'Off day')} ${counts.off}</span>
      </div>
      <div id="calDay"></div>
      <p class="muted small" style="margin-top:10px">${t('missedPunchHint')}</p>
    </div>
  `);
}
function formatCalDate(dayStr) {
  const d = new Date(dayStr + 'T12:00:00Z');
  const locale = currentLang === 'en' ? 'en-IN' : 'hi-IN';
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'long', timeZone: 'UTC' });
}
function showCalDay(dayStr) {
  const { kind, st, reg } = dayInfo(dayStr);
  const label = { present: ['हाज़िर', 'Present'], absent: ['ग़ैरहाज़िर', 'Absent'], missed: ['पंच आउट छूटा', 'Missed punch-out'], off: ['छुट्टी', 'Off day'], future: ['-', '-'] }[kind];
  document.getElementById('calDay').innerHTML = `
    <div class="worker-summary">
      <b>${esc(formatCalDate(dayStr))}</b> · ${bi(label[0], label[1])}
      <div class="small">${biText('इन', 'In')} ${fmtTime(st.inTime)} · ${biText('आउट', 'Out')} ${fmtTime(st.outTime)}${st.hours ? ` · ${st.hours} h` : ''}</div>
      ${reg ? `<div class="small muted">${biText('मिस्ड-पंच अनुरोध', 'Missed-punch request')}: ${esc(reg.status)}</div>` : ''}
    </div>`;
}
function renderWorkerMenu() {
  if (!requireWorker()) return;
  withLoading(() => window.Api.getMe(), (w) => {
    const s = getSession();
    if (s && s.designation !== w.designation) setSessionData({ ...s, designation: w.designation });
    // Field workers have no Menu tab (see renderNav) - guards a stale deep link too.
    if (!isOfficeDesignation(w.designation)) { location.hash = '#/w/home'; render(); return; }
    renderShell(`
      <div class="card">
        <div class="profile-header">
          ${avatarHtml(w)}
          <div class="profile-text">
            <h3>${esc(w.name)}</h3>
            <div class="muted small">${esc(w.vendor && w.vendor.name)} · ${esc(w.location && w.location.name)}</div>
          </div>
        </div>
      </div>
      <div class="card">
        <details open><summary class="link-btn">${t('myDetails')}</summary>
          <table class="tbl">
            <tr><td class="muted">${t('mobileNumber')}</td><td>${esc(w.mobile)}</td></tr>
            <tr><td class="muted">${t('fatherName')}</td><td>${esc(w.father_name||'-')}</td></tr>
            <tr><td class="muted">${t('dob')}</td><td>${esc(w.dob||'-')}</td></tr>
            <tr><td class="muted">${t('designation')}</td><td>${esc(w.designation||'-')}</td></tr>
            <tr><td class="muted">${t('doj')}</td><td>${esc(w.doj||'-')}</td></tr>
            <tr><td class="muted">Aadhaar</td><td>${w.aadhaar_masked ? esc(w.aadhaar_masked) : '-'}</td></tr>
            <tr><td class="muted">PAN</td><td>${w.pan_number ? '••••••' + esc(w.pan_number.slice(-4)) : '-'}</td></tr>
          </table>
          <p class="muted small">${t('detailsViewOnly')}</p>
        </details>
        <div style="margin-top:14px">
          <label>${t('language')}</label><br/>
          <div class="lang-toggle">
            <button class="lang-btn on-light ${currentLang==='en'?'active':''}" onclick="switchLang('en')">EN</button>
            <button class="lang-btn on-light ${currentLang==='hi'?'active':''}" onclick="switchLang('hi')">HI</button>
          </div>
        </div>
        <button class="btn danger block" style="margin-top:14px" onclick="location.hash='#/w/logout-confirm';render()">${t('logout')}</button>
      </div>
    `);
  });
}

function renderLogoutConfirm() {
  if (!requireWorker()) return;
  renderShell(`
    <div class="card center-card">
      <h3>${t('logoutConfirmTitle')}</h3>
      <p class="muted">${t('logoutConfirmBody')}</p>
      <button class="btn danger block" onclick="doLogout()">${t('yesLogout')}</button>
      <button class="btn secondary block" onclick="history.back()">${t('noStay')}</button>
    </div>
  `);
}

// ---------------- HR: login ----------------

// Email + the user's own password. Accounts (and first-time passwords) come from a System
// Admin on the Users screen - the login form never creates anything.
function startHrLogin(roleHint) {
  clearSessionData();
  loginState = { step: 'password', roleHint: roleHint || null };
  const last = localStorage.getItem('tsg_last_hr_email') || '';
  const tile = ADMIN_ROLE_TILES.find(r => r.role === roleHint);
  renderShell(`
    <div class="card center-card">
      <div class="login-mark">${icon(tile ? tile.icon : 'shield')}</div>
      <h3>${tile ? bi(tile.hi, tile.en) : t('hrUser')}</h3>
      <p class="login-sub">${biText('कंपनी ईमेल और अपना पासवर्ड', 'Company email and your own password')}</p>
      ${tile ? `<button class="link-btn small" style="margin-top:-8px;margin-bottom:10px" onclick="location.hash='#/';render()">${bi('वापस', 'Back')}</button>` : ''}
      <label>Email</label>
      <input id="hrEmail" class="input" type="email" autocomplete="username" placeholder="name@thesachdevgroup.com" value="${esc(last)}" />
      <label>${t('password')}</label>
      <div class="pw-wrap">
        <input id="hrPassword" class="input" type="password" autocomplete="current-password" onkeydown="if(event.key==='Enter')hrLogin()" />
        <button type="button" class="pw-eye" onclick="togglePw('hrPassword', this)" aria-label="Show password">${icon('eye')}</button>
      </div>
      <button class="btn primary block" id="hrLoginBtn" onclick="hrLogin()">${t('signIn')}</button>
      <p class="muted small" style="margin-top:12px">${t('forgotPwHint')}</p>
    </div>
  `);
  const el = document.getElementById(last ? 'hrPassword' : 'hrEmail'); if (el) el.focus();
}
function togglePw(id, btn) {
  const el = document.getElementById(id); if (!el) return;
  el.type = el.type === 'password' ? 'text' : 'password';
  btn.innerHTML = icon(el.type === 'password' ? 'eye' : 'eyeOff');
}
async function hrLogin() {
  const email = document.getElementById('hrEmail').value.trim();
  const password = document.getElementById('hrPassword').value;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast('Enter a valid email', 'error'); return; }
  if (!password) { toast(t('password') + '?', 'error'); return; }
  const btn = document.getElementById('hrLoginBtn'); if (btn) btn.disabled = true;
  try {
    const result = await window.Api.hrLogin(email, password);
    localStorage.setItem('tsg_last_hr_email', email);
    // The role tile picked before login is only a shortcut to the same form - the
    // account's real role (server-decided) always wins. If they differ, say so once
    // instead of silently landing somewhere the picked tile didn't promise.
    const roleHint = loginState.roleHint;
    setSessionData({ token: result.token, role: result.hrUser.role, permissions: result.permissions, email: result.hrUser.email, name: result.hrUser.name, mustChangePassword: !!result.mustChangePassword });
    loginState = {};
    // A temporary password (set by a System Admin) has to be replaced before anything else.
    location.hash = result.mustChangePassword ? '#/hr/account' : adminHomeHash(); render();
    if (result.mustChangePassword) toast(biText('पहले अपना नया पासवर्ड चुनें', 'Choose your own password first'), 'info');
    else if (roleHint && roleHint !== result.hrUser.role) {
      const tile = ADMIN_ROLE_TILES.find(r => r.role === result.hrUser.role);
      toast(biText(`यह खाता ${tile ? tile.hi : result.hrUser.role} के रूप में सेट है`, `This account is set up as ${tile ? tile.en : result.hrUser.role}`), 'info');
    }
  } catch (e) { toast(e.message, 'error'); if (btn) btn.disabled = false; }
}
async function hrChangePassword() {
  const cur = document.getElementById('cp_current').value, nw = document.getElementById('cp_new').value, again = document.getElementById('cp_again').value;
  if (!cur || !nw) { toast('Fill in both passwords', 'error'); return; }
  if (nw !== again) { toast(biText('नए पासवर्ड दोनों बार एक जैसे नहीं हैं', 'New passwords do not match'), 'error'); return; }
  try {
    await window.Api.hrChangePassword(cur, nw);
    const s = getSession(); if (s) setSessionData({ ...s, mustChangePassword: false });
    toast(biText('पासवर्ड बदल गया', 'Password changed'), 'success');
    location.hash = adminHomeHash(); render();
  } catch (e) { toast(e.message, 'error'); }
}

// Admin screens: must be signed in as an admin, and the role must be allowed to open
// the current screen - otherwise land on the role's own home screen instead.
function requireHr() {
  const s = getSession();
  if (!isAdminSession(s)) { location.hash = '#/'; render(); return null; }
  // A temporary password must be replaced before any other admin screen opens.
  if (s.mustChangePassword && location.hash !== '#/hr/account' && location.hash !== '#/hr/logout-confirm') { location.hash = '#/hr/account'; render(); return null; }
  if (!canOpenAdminRoute(location.hash)) { location.hash = adminHomeHash(); render(); return null; }
  return s;
}

// Pick up role/permission changes a System Admin made since this session signed in
// (the server already enforces them; this just keeps the visible screens in sync).
async function refreshAdminPermissions() {
  const s = getSession();
  if (!isAdminSession(s)) return;
  try {
    const me = await window.Api.getAdminMe();
    if (me.hrUser.role !== s.role || JSON.stringify(me.permissions) !== JSON.stringify(s.permissions) || !!me.mustChangePassword !== !!s.mustChangePassword) {
      setSessionData({ ...s, role: me.hrUser.role, permissions: me.permissions, mustChangePassword: !!me.mustChangePassword });
      render();
    }
  } catch (e) { /* offline or signed out - the next API call surfaces it */ }
}

// Fetches only what the signed-in role is allowed to read; anything else comes back
// empty instead of failing the whole screen with a 403.
function fetchIfAllowed(perm, fetcher) { return hasPerm(perm) ? fetcher() : Promise.resolve([]); }

// Role dashboards (renderHrDashboard, renderLocationHeadDashboard, renderFinanceDashboard
// and the per-role screens behind them) live in dashboards.js.

async function loadHrContext() {
  const [workers, locations, vendors, punches, regularisations] = await Promise.all([
    fetchIfAllowed('workers.read', () => window.Api.listWorkers()), window.Api.listLocations(), window.Api.listVendors(),
    fetchIfAllowed('punches.read', () => window.Api.listPunches()), fetchIfAllowed('regularisations.read', () => window.Api.listRegularisations()),
  ]);
  return { workers, locations, vendors, punches, regularisations };
}
// ---- Reports (R16, BRD §16): Excel downloads filtered by date, brand, location, vendor, job ----
function renderHrReports() {
  const s = requireHr(); if (!s) return;
  withLoading(() => window.Api.reportFilters(), (opts) => {
    const today = todayStr(Date.now());
    const sel = (id, label, items) => `<label>${label}</label><select id="${id}" class="input"><option value="">All</option>${items.map(i => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join('')}</select>`;
    renderShell(`
      <div class="card">
        <h3>Reports</h3>
        <p class="muted small">Excel files, limited to the workers you can see.</p>
        ${sel('rf_brand', 'Brand', opts.brands.map(b => ({ id: b, name: b })))}
        ${sel('rf_location', 'Location', opts.locations)}
        ${sel('rf_vendor', 'Vendor', opts.vendors)}
        ${sel('rf_job', 'Job', opts.jobs)}
      </div>
      <div class="card">
        <h3>Day-wise attendance</h3>
        <label>From</label><input id="rf_from" type="date" class="input" value="${today.slice(0, 8)}01" max="${today}" />
        <label>To</label><input id="rf_to" type="date" class="input" value="${today}" max="${today}" />
        <button class="btn primary block" onclick="downloadReport('attendance')">⬇ Attendance (Excel)</button>
      </div>
      <div class="card">
        <h3>Muster roll</h3>
        <label>Month</label><input id="rf_month" type="month" class="input" value="${today.slice(0, 7)}" max="${today.slice(0, 7)}" />
        <button class="btn primary block" onclick="downloadReport('muster')">⬇ Muster roll (Excel)</button>
        ${hasPerm('billing.read') ? `<button class="btn secondary block" onclick="downloadReport('vendor-bill')">⬇ Vendor bill check (Excel)</button>` : ''}
      </div>`);
  });
}
async function downloadReport(kind) {
  const q = new URLSearchParams();
  for (const [k, id] of [['brand', 'rf_brand'], ['locationId', 'rf_location'], ['vendorId', 'rf_vendor'], ['jobId', 'rf_job']]) if (fieldVal(id)) q.set(k, fieldVal(id));
  let path, name;
  if (kind === 'attendance') { q.set('from', fieldVal('rf_from')); q.set('to', fieldVal('rf_to')); path = '/api/reports/attendance.xlsx'; name = `attendance-${fieldVal('rf_from')}-to-${fieldVal('rf_to')}.xlsx`; }
  else { q.set('month', fieldVal('rf_month')); path = `/api/reports/${kind}.xlsx`; name = `${kind}-${fieldVal('rf_month')}.xlsx`; }
  try { await window.Api.downloadCsv(`${path}?${q}`, name); toast('Downloaded ' + name, 'success'); }
  catch (e) { toast(e.message, 'error'); }
}

function renderHrApprovals() {
  const s = requireHr(); if (!s) return;
  // Two-step approval (Harpreet, 2026-11-13): Admin department's first check
  // ('pending_admin') comes before Central HR's final approval ('pending'). A viewer
  // only ever acts on the stage their own permission covers; super_admin holds both.
  const canFirstApprove = hasPerm('workers.first_approve');
  const canApprove = hasPerm('workers.approve');
  // Reporting-manager picker is only needed for the final-approval form below.
  withLoading(() => Promise.all([window.Api.listWorkers(), canApprove ? window.Api.listReportingManagers() : Promise.resolve([])]), ([all, managers]) => {
    window._knownManagers = managers;
    const pending = all.filter(w =>
      (canFirstApprove && w.status === 'pending_admin') ||
      (canApprove && (w.status === 'pending' || w.status === 'sent_back')));
    window._approvalWorkers = pending;
    renderShell(`
      <div class="card">
        <h3>${t('pendingApprovals')}</h3>
        <datalist id="mgrEmails">${managers.map(m => `<option value="${esc(m.email)}">${esc(m.name)}</option>`).join('')}</datalist>
        ${pending.length === 0 ? emptyState('All caught up - no registrations waiting for approval.', 'check') : pending.map(w => `
          <div class="approval-row" id="approvalRow_${w.id}">
            <a href="javascript:void(0)" onclick="viewWorker('${w.id}')">${thumbHtml(w.photo_data_url, w.name)}</a>
            <div class="approval-info">
              <b><a href="javascript:void(0)" onclick="viewWorker('${w.id}')" style="color:inherit">${esc(w.name)}</a></b> ${statusBadge(w.status)}<br/>
              <span class="muted small">${esc(w.mobile)} · ${esc(w.designation||'')}</span><br/>
              <span class="muted small">Aadhaar: ${w.aadhaar_verified ? '✅' : '⏳'} · PAN: ${w.pan_verified ? '✅' : '⏳'}</span>
              ${faceCheckLine(w)}
              ${panTamperLine(w)}
              ${w.registered_by ? `<br/><span class="muted small">Registered in person by ${esc(w.registered_by)}</span>` : ""}
            </div>
            <div class="approval-actions">
              ${w.status === 'sent_back' ? `<span class="muted small">Waiting for the worker to resubmit</span>` :
                w.status === 'pending_admin' ? `<button class="btn primary small" onclick="hrFirstApprove('${w.id}')">First approve</button>
              <button class="btn secondary small" onclick="hrSendBack('${w.id}')">${t('sendBack')}</button>` : `<button class="btn primary small" onclick="hrApprove('${w.id}')">${t('approve')}</button>
              <button class="btn secondary small" onclick="hrSendBack('${w.id}')">${t('sendBack')}</button>`}
              <button class="btn danger small" onclick="hrReject('${w.id}')">${t('reject')}</button>
            </div>
          </div>
        `).join('')}
      </div>
    `);
  });
}
// Admin department's first check - no reporting-manager form, just a confirm (the
// server itself has no document/face-check gate at this stage, see routes/workers.js).
async function hrFirstApprove(id) {
  const ok = await askConfirm('First approve this worker?', 'Confirms this is genuinely the person who showed up/joined. Central HR still does the final approval after this.');
  if (!ok) return;
  try { await window.Api.firstApproveWorker(id); toast('First approved', 'success'); renderHrApprovals(); }
  catch (e) { toast(e.message, 'error'); }
}
// R06: result of the server's duplicate/blacklist face check at submit. Anything other
// than a clean "no match" is highlighted so HR compares the photos before approving.
function faceCheckLine(w) {
  if (!w.face_check_note) return '';
  const clean = /^face check: no match/.test(w.face_check_note);
  return `<br/><span class="small" style="color:${clean ? 'var(--ok, #16a34a)' : 'var(--warn, #b45309)'}">${clean ? '✅' : '⚠️'} ${esc(w.face_check_note)}</span>`;
}
// AI document-tamper flag from the PAN photo OCR call - heuristic, never auto-rejects on
// its own, just surfaced here so HR looks at the actual card before approving.
function panTamperLine(w) {
  if (!w.pan_tamper_note) return '';
  return `<br/><span class="small" style="color:var(--warn, #b45309)">⚠️ PAN photo: ${esc(w.pan_tamper_note)}</span>`;
}

// R08: approval needs the worker's reporting manager, so "Approve" opens a small form
// under the row instead of approving straight away.
function hrApprove(id) {
  const row = document.getElementById('approvalRow_' + id); if (!row) return;
  if (document.getElementById('mgrForm_' + id)) return;
  const form = document.createElement('div');
  form.id = 'mgrForm_' + id;
  form.className = 'worker-summary';
  form.style.width = '100%';
  const pw = (window._approvalWorkers || []).find(x => x.id === id) || {};
  // BRD §12: approve only when the checks pass; a face check that isn't clean needs HR to
  // compare the photos and say so (the server enforces this).
  // The automatic duplicate-face check didn't give a clean verdict, so the server will
  // refuse the approval until HR says they compared the photos themselves - make that
  // a visible requirement, not an easy-to-skip optional box.
  const faceNote = pw.face_check_status && pw.face_check_status !== 'clear'
    ? `<div class="gps-status warn" style="margin-top:12px">
         <b>⚠️ ${esc(biText('फोटो खुद मिलाएँ', 'Compare the photos yourself'))}</b>
         <div class="small" style="margin-top:6px">${esc(biText('रजिस्ट्रेशन फोटो को आधार/पैन से मिलाकर नीचे एक लाइन लिखें - इसके बिना अप्रूव नहीं होगा।', 'Compare the registration photo with the Aadhaar/PAN, then write one line below - approval is blocked until you do.'))}</div>
         <div class="small muted" style="margin-top:6px">${esc(biText('ऑटो चेक', 'Auto check'))}: ${esc(pw.face_check_note || 'not run')}</div>
       </div>
       <label>${esc(biText('आपकी जाँच का नोट', 'Your review note'))} <span style="color:var(--bad)">*</span></label>
       <input id="faceNote_${id}" class="input" placeholder="${esc(biText('जैसे: फोटो आधार से मिलती है, वही व्यक्ति है', 'e.g. Photo matches Aadhaar, same person'))}" />` : '';
  form.innerHTML = reportingManagerFields(id, {}) + faceNote + `
    <div class="wizard-actions">
      <button class="btn secondary small" onclick="document.getElementById('mgrForm_${id}').remove()">${t('cancel')}</button>
      <button class="btn primary small" onclick="hrConfirmApprove('${id}')">${t('approve')}</button>
    </div>`;
  row.after(form);
}
function reportingManagerFields(id, current) {
  return `
    <label>Reporting manager email</label>
    <input id="mgrEmail_${id}" class="input" list="mgrEmails" value="${esc(current.email || '')}" placeholder="manager@thesachdevgroup.com" oninput="fillManagerName('${id}')" />
    <label>Reporting manager name</label>
    <input id="mgrName_${id}" class="input" value="${esc(current.name || '')}" />`;
}
// Picking a known manager's email from the list fills their name in.
function fillManagerName(id) {
  const email = document.getElementById('mgrEmail_' + id).value.trim().toLowerCase();
  const known = (window._knownManagers || []).find(m => m.email === email);
  const nameEl = document.getElementById('mgrName_' + id);
  if (known && !nameEl.value) nameEl.value = known.name;
}
function readManagerFields(id) {
  return { reportingManagerEmail: document.getElementById('mgrEmail_' + id).value.trim(), reportingManagerName: document.getElementById('mgrName_' + id).value.trim() };
}
async function hrConfirmApprove(id) {
  const noteEl = document.getElementById('faceNote_' + id);
  // Same rule the server enforces - but caught here, with the cursor put in the box,
  // instead of a round trip ending in a long red toast.
  if (noteEl && !noteEl.value.trim()) {
    noteEl.focus(); noteEl.scrollIntoView({ block: 'center' });
    toast(biText('पहले फोटो मिलाकर नोट लिखें', 'Compare the photos and write a note first'), 'error');
    return;
  }
  try { await window.Api.approveWorker(id, { ...readManagerFields(id), faceReviewNote: noteEl ? noteEl.value.trim() : undefined }); toast('Approved', 'success'); renderHrApprovals(); }
  catch (e) { toast(e.message, 'error'); }
}
async function hrSendBack(id) {
  const reason = await askReason('Send back for correction', 'The worker sees this reason and can fix and resubmit.'); if (!reason) return;
  try { await window.Api.sendBackWorker(id, reason); toast('Sent back', 'success'); renderHrApprovals(); }
  catch (e) { toast(e.message, 'error'); }
}
async function hrReject(id) {
  const reason = await askReason('Reject this registration', 'The worker is sent this reason and cannot punch. Use "Send back" instead if they can fix something.', { danger: true, confirmLabel: 'Reject' });
  if (!reason) return;
  if (reason.trim().length < 3) { toast('Give a reason', 'error'); return; }
  try { await window.Api.rejectWorker(id, reason.trim()); toast('Rejected - worker notified', 'success'); renderHrApprovals(); }
  catch (e) { toast(e.message, 'error'); }
}
async function hrConfirmReferencePhoto(workerId, punchId) {
  const ok = await askConfirm('Confirm this is the same person?', 'This selfie will replace the Aadhaar photo for every future punch-in face check for this worker — use this only when you are sure, e.g. the Aadhaar photo is old and no longer looks like them.');
  if (!ok) return;
  try { await window.Api.confirmReferencePhoto(workerId, punchId); toast('Reference photo updated — ask them to punch in again', 'success'); renderHrExceptions(); }
  catch (e) { toast(e.message, 'error'); }
}

function renderHrAttendance() {
  const s = requireHr(); if (!s) return;
  const dateSel = window._hrAttDate || todayStr(Date.now());
  withLoading(
    () => Promise.all([window.Api.listWorkers('approved'), window.Api.listPunches({ date: dateSel }), fetchIfAllowed('regularisations.read', () => window.Api.listRegularisations())]),
    ([workers, punches, regs]) => {
      const rows = workers.map(w => {
        const wPunches = punches.filter(p => p.worker_id === w.id);
        const st = attendanceStatusForDay(wPunches, dateSel);
        const reg = regs.find(r => r.worker_id === w.id && r.date === dateSel);
        return { w, st, regularised: reg && reg.status === 'approved', regPending: reg && reg.status === 'pending' };
      });
      renderShell(`
        <div class="card">
          <h3>${t('hrAttendance')}</h3>
          ${hasPerm('punches.assist_in') ? `<a class="btn primary block" href="#/hr/assist-punch">${bi('कर्मी का पंच इन', 'Assist punch-in')}</a>` : ''}
          <input type="date" class="input" value="${dateSel}" max="${todayStr(Date.now())}" onchange="window._hrAttDate=this.value;renderHrAttendance()" />
          <table class="tbl">
            <thead><tr><th>${t('worker')}</th><th>In</th><th>Out</th><th>${t('status')}</th><th></th></tr></thead>
            <tbody>
              ${rows.map(r => `<tr>
                <td><a href="javascript:void(0)" onclick="viewWorker('${r.w.id}')">${esc(r.w.name)}</a></td>
                <td>${fmtTime(r.st.inTime)}</td><td>${fmtTime(r.st.outTime)}</td>
                <td>${r.regularised && r.st.status!=='present' ? statusBadge('present') + ' <span class="badge badge-neutral">Regularised</span>' : statusBadge(r.st.status)}</td>
                <td>${(r.st.status==='absent' || r.st.status==='missed_punch_out') && !r.regularised ?
                  (r.regPending ? `<span class="muted small">Pending</span>` : hasPerm('regularisations.raise') ? `<button class="btn secondary small" onclick="hrRaiseRegularisation('${r.w.id}','${dateSel}')">${t('raiseRegularisation')}</button>` : '')
                  : ''}</td>
              </tr>`).join('')}
            </tbody>
          </table>
          <p class="muted small">${t('raiseHint')}</p>
        </div>
      `);
    }
  );
}
// ---- Transfer / exit requests (proposal process 3) ----
// Managers / Team Lead ask; the new site's Team Lead accepts a transfer; Central HR completes.
function renderRequestCard(w, locations, vendors) {
  if (!hasPerm('requests.raise') || hasPerm('workers.manage') || w.status !== 'approved') return '';
  return `<div class="card">
    <h3>Request a change</h3>
    <p class="muted small">Central HR carries it out. A move to another site is first accepted by that site's HR.</p>
    <details><summary class="link-btn">Request transfer</summary>
      <label>${t('location')}</label><select id="rq_loc" class="input"><option value="">(same)</option>${locations.filter(l => l.id !== w.location_id).map(l => `<option value="${l.id}">${esc(l.name)}</option>`).join('')}</select>
      <label>${t('vendor')}</label><select id="rq_ven" class="input"><option value="">(same)</option>${vendors.filter(v => v.id !== w.vendor_id).map(v => `<option value="${v.id}">${esc(v.name)}</option>`).join('')}</select>
      <label>${t('reason')}</label><input id="rq_treason" class="input" />
      <button class="btn primary small" onclick="raiseRequest('${w.id}', 'transfer')">Send request</button>
    </details>
    <details><summary class="link-btn" style="color:var(--bad, #b91c1c)">Report exit (same day)</summary>
      <label>Last working day</label><input id="rq_date" type="date" class="input" value="${todayStr(Date.now())}" />
      <label>${t('reason')}</label><input id="rq_ereason" class="input" />
      <label class="consent-row"><input type="checkbox" id="rq_bl" /><span>Misconduct - suggest blacklisting</span></label>
      <button class="btn danger small" onclick="raiseRequest('${w.id}', 'exit')">Inform Central HR</button>
    </details>
  </div>`;
}
async function raiseRequest(workerId, type) {
  const body = type === 'transfer'
    ? { workerId, type, toLocationId: fieldVal('rq_loc') || undefined, toVendorId: fieldVal('rq_ven') || undefined, reason: fieldVal('rq_treason').trim() }
    : { workerId, type, exitDate: fieldVal('rq_date'), reason: fieldVal('rq_ereason').trim(), blacklist: document.getElementById('rq_bl').checked };
  try { await window.Api.raiseWorkerRequest(body); toast(type === 'exit' ? 'Central HR informed' : 'Transfer requested', 'success'); renderHrWorkerDetail(); }
  catch (e) { toast(e.message, 'error'); }
}
function renderHrRequests() {
  const s = requireHr(); if (!s) return;
  withLoading(() => window.Api.listWorkerRequests(), (list) => {
    const me = getSession();
    const canComplete = hasPerm('workers.manage');
    const label = { pending: ['badge-warn', 'Waiting for new site'], accepted: ['badge-warn', 'Waiting for Central HR'], done: ['badge-ok', 'Done'], rejected: ['badge-neutral', 'Rejected'] };
    renderShell(`
      <div class="card">
        <h3>Transfer & exit requests</h3>
        ${list.length === 0 ? emptyState('No transfer or exit requests yet.', 'doc') : list.map(r => `
          <div class="worker-summary">
            <b>${esc(r.worker_name)}</b> - ${r.type === 'transfer' ? `transfer ${esc(r.from_location || '')} → ${esc(r.to_location || r.from_location || '')}${r.to_vendor ? ` (vendor ${esc(r.to_vendor)})` : ''}` : `exit${r.exit_date ? ' on ' + esc(r.exit_date) : ''}${r.blacklist_suggested ? ' · blacklist suggested' : ''}`}
            <span class="badge ${label[r.status][0]}">${label[r.status][1]}</span>
            <div class="small muted">${esc(r.reason)} · by ${esc(r.raised_by)} · ${new Date(r.raised_at).toLocaleDateString()}${r.decision_note ? ` · ${esc(r.decision_note)}` : ''}</div>
            <div style="margin-top:6px">
              ${r.status === 'pending' && r.type === 'transfer' && (me.role === 'site_hr' || canComplete) ? `<button class="btn primary small" onclick="requestAction('${r.id}', 'accept')">Accept at new site</button>` : ''}
              ${canComplete && (r.status === 'accepted' || (r.type === 'exit' && r.status === 'pending')) ? `<button class="btn primary small" onclick="requestAction('${r.id}', 'complete')">${r.type === 'exit' ? 'Deactivate worker' : 'Update location'}</button>` : ''}
              ${(r.status === 'pending' || r.status === 'accepted') && (canComplete || me.role === 'site_hr') ? `<button class="btn secondary small" onclick="requestAction('${r.id}', 'reject')">Reject</button>` : ''}
            </div>
          </div>`).join('')}
      </div>`);
  });
}
async function requestAction(id, action) {
  let reason;
  if (action === 'reject') { reason = await askReason('Reject this request', 'The requester sees this reason.', { danger: true, confirmLabel: 'Reject' }); if (!reason) return; }
  if (action === 'complete' && !(await askConfirm('Carry out this request now?', 'The transfer / exit takes effect immediately.', { confirmLabel: 'Carry out' }))) return;
  try { await window.Api.workerRequestAction(id, action, reason ? { reason } : undefined); toast('Done', 'success'); renderHrRequests(); }
  catch (e) { toast(e.message, 'error'); }
}

// ---- Worker history (BRD §13: "Day-wise in and out time. Selfie and map open on tap.") ----
function renderDayHistory(w, punches) {
  const days = {};
  for (const p of punches) { const d = todayStr(p.ts); (days[d] = days[d] || []).push(p); }
  const keys = Object.keys(days).sort().reverse().slice(0, 31);
  if (!keys.length) return '';
  return `<div class="card">
    <h3>Day-wise history</h3>
    <table class="tbl">
      <thead><tr><th>${t('date')}</th><th>In</th><th>Out</th><th>Hrs</th><th>${t('status')}</th></tr></thead>
      <tbody>${keys.map(d => {
        const st = attendanceStatusForDay(days[d], d);
        const blocked = days[d].filter(p => p.result === 'blocked').length;
        return `<tr onclick="showPunchDay('${d}')" style="cursor:pointer">
          <td>${d}</td><td>${fmtTime(st.inTime)}</td><td>${fmtTime(st.outTime)}</td><td>${st.hours || '-'}</td>
          <td>${statusBadge(st.status)}${blocked ? ` <span class="badge badge-bad">${blocked} blocked</span>` : ''}${days[d].some(p => p.offline) ? ' <span class="badge badge-neutral">offline</span>' : ''}</td></tr>
          <tr><td colspan="5" id="pday_${d}" style="padding:0"></td></tr>`;
      }).join('')}</tbody>
    </table>
    <p class="muted small">Tap a day to see the selfies and where each punch was made.</p>
  </div>`;
}
function showPunchDay(d) {
  const cell = document.getElementById('pday_' + d);
  if (cell.innerHTML) { cell.innerHTML = ''; return; }
  const w = window._histWorker;
  const ps = (window._histPunches || []).filter(p => todayStr(p.ts) === d).sort((a, b) => a.ts - b.ts);
  cell.innerHTML = `<div style="padding:8px">
    <div class="day-detail">${ps.map(p => `<div class="compare-item">
      ${p.selfie_data_url ? `<img src="${imgSrc(p.selfie_data_url)}" alt="" />` : `<div class="compare-placeholder">${icon('camera')}</div>`}
      <span class="small">${p.type.toUpperCase()} ${fmtTime(p.ts)} ${p.result === 'blocked' ? '⛔ ' + esc(p.reason) : '✅'} ${p.distance_m != null ? p.distance_m + ' m' : ''}</span></div>`).join('')}</div>
    <div id="pmap_${d}" class="day-map"></div></div>`;
  const loc = w && w.location;
  const pts = ps.filter(p => p.lat != null);
  if (!window.L || (!loc && !pts.length)) return;
  const center = loc ? [loc.lat, loc.lng] : [pts[0].lat, pts[0].lng];
  const map = L.map('pmap_' + d, { zoomControl: false }).setView(center, 17);
  L.tileLayer(CARTO_TILE_URL, { maxZoom: 19, attribution: CARTO_ATTRIBUTION }).addTo(map);
  if (loc) L.circle([loc.lat, loc.lng], { radius: loc.radius, color: '#1e40af', fillOpacity: 0.1 }).addTo(map);
  pts.forEach(p => L.circleMarker([p.lat, p.lng], { radius: 7, color: p.result === 'ok' ? '#16a34a' : '#b91c1c', fillOpacity: 0.9 }).addTo(map).bindPopup(`${p.type} ${fmtTime(p.ts)}`));
  if (pts.length) map.fitBounds(L.latLngBounds([...(loc ? [[loc.lat, loc.lng]] : []), ...pts.map(p => [p.lat, p.lng])]).pad(0.4));
  setTimeout(() => map.invalidateSize(), 100);
}

// ---- R14: transfer / exit / blacklist, and R03 phone change ----
// Every action needs a reason; the server records it in the worker's history.
function renderManageWorkerCard(w, locations, vendors) {
  if (w.status === 'exited') {
    return `<div class="card"><h3>Manage worker</h3><p class="muted">Exited on ${esc(w.exit_date || '?')} - ${esc(w.exit_reason || '')}${w.blacklisted ? ' · <b>Blacklisted</b>' : ''}</p></div>`;
  }
  const approved = w.status === 'approved';
  return `
    <div class="card">
      <h3>Manage worker</h3>
      ${approved ? `
      <details><summary class="link-btn">Transfer to another location / vendor</summary>
        <label>${t('location')}</label>
        <select id="tr_location" class="input">${locations.map(l => `<option value="${l.id}" ${l.id === w.location_id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>
        <label>${t('vendor')}</label>
        <select id="tr_vendor" class="input">${vendors.map(v => `<option value="${v.id}" ${v.id === w.vendor_id ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select>
        <label>${t('reason')}</label><input id="tr_reason" class="input" />
        <button class="btn primary small" onclick="hrTransfer('${w.id}')">Transfer</button>
      </details>` : ''}
      ${w.device_id ? `
      <details><summary class="link-btn">Approve phone change</summary>
        <p class="muted small">Clears the registered phone. The worker's next punch registers their new phone.</p>
        <label>${t('reason')}</label><input id="dev_reason" class="input" placeholder="e.g. phone lost, new phone" />
        <button class="btn warn small" onclick="hrResetDevice('${w.id}')">Clear registered phone</button>
      </details>` : ''}
      <details><summary class="link-btn" style="color:var(--bad, #b91c1c)">Exit worker</summary>
        <label>Exit date</label><input id="ex_date" type="date" class="input" value="${todayStr(Date.now())}" />
        <label>${t('reason')}</label><input id="ex_reason" class="input" />
        <label class="consent-row"><input type="checkbox" id="ex_blacklist" /><span>Blacklist (misconduct) - this Aadhaar, PAN and face can never register again, through any vendor</span></label>
        <button class="btn danger small" onclick="hrExit('${w.id}')">Exit worker</button>
      </details>
    </div>`;
}
const fieldVal = id => (document.getElementById(id) || {}).value || '';
async function hrTransfer(id) {
  try {
    await window.Api.transferWorker(id, { locationId: fieldVal('tr_location'), vendorId: fieldVal('tr_vendor'), reason: fieldVal('tr_reason').trim() });
    toast('Transferred', 'success'); renderHrWorkerDetail();
  } catch (e) { toast(e.message, 'error'); }
}
async function hrResetDevice(id) {
  try { await window.Api.resetWorkerDevice(id, fieldVal('dev_reason').trim()); toast('Phone cleared', 'success'); renderHrWorkerDetail(); }
  catch (e) { toast(e.message, 'error'); }
}
async function hrExit(id) {
  const blacklist = document.getElementById('ex_blacklist').checked;
  const ok = blacklist
    ? await askConfirm('Exit and blacklist this worker?', 'Their Aadhaar, PAN and face are blocked from registering again, at every TSG site. This cannot be undone from the app.', { danger: true, confirmLabel: 'Blacklist', typed: 'BLACKLIST' })
    : await askConfirm('Exit this worker?', 'They stop being able to punch from today. Attendance history is kept for billing.', { danger: true, confirmLabel: 'Exit worker' });
  if (!ok) return;
  try {
    await window.Api.exitWorker(id, { exitDate: fieldVal('ex_date'), reason: fieldVal('ex_reason').trim(), blacklist });
    toast('Worker exited', 'success'); renderHrWorkerDetail();
  } catch (e) { toast(e.message, 'error'); }
}

// ---- Workers directory: every worker in the caller's scope, searchable, any status ----
// A site like Galaxy Toyota can have hundreds of workers across departments - rendering
// every single row into the DOM at once (as this screen used to) is exactly the kind of
// table that "breaks" once real data arrives. Shown in batches with a "Load more" button
// instead, which is the natural mobile pattern (vs. desktop-style page numbers).
const WK_PAGE_SIZE = 40;
let _wkShowCount = WK_PAGE_SIZE;
function renderHrWorkers() {
  const s = requireHr(); if (!s) return;
  _wkShowCount = WK_PAGE_SIZE; // opening the screen fresh always starts at the top
  withLoading(() => window.Api.listWorkers(), (all) => {
    window._allWorkers = all;
    renderShell(`
      <div class="card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
          <h3 style="margin:0">Workers</h3>
          ${hasPerm('workers.create_direct') ? `<button class="btn primary small" onclick="location.hash='#/hr/add-worker';render()">+ ${bi('वर्कर जोड़ें', 'Add worker')}</button>` : ''}
        </div>
        <input id="wk_search" class="input" placeholder="Search name or mobile" oninput="filterWorkerList(true)" />
        <div class="filter-row">
          <select id="wk_status" class="input" onchange="filterWorkerList(true)">
            ${['', 'approved', 'pending', 'sent_back', 'draft', 'exited', 'rejected'].map(st => `<option value="${st}">${st ? st.replace('_', ' ') : 'All statuses'}</option>`).join('')}
          </select>
          <select id="wk_vendor" class="input" onchange="filterWorkerList(true)">
            <option value="">All vendors</option>
            ${[...new Set((window._allWorkers || []).map(w => w.vendor_name).filter(Boolean))].sort().map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join('')}
          </select>
        </div>
        <div id="wk_count" class="muted small" style="margin:-6px 0 8px"></div>
        <div id="wk_list"></div>
      </div>`);
    filterWorkerList();
  });
}
// `resetPaging`: true when a filter/search changed (always start the batch over from the
// top of the new result set) - false/omitted for the "Load more" button, which only grows
// _wkShowCount and re-renders the same filtered set further down.
function filterWorkerList(resetPaging) {
  if (resetPaging) _wkShowCount = WK_PAGE_SIZE;
  const q = fieldVal('wk_search').trim().toLowerCase();
  const st = fieldVal('wk_status'), ven = fieldVal('wk_vendor');
  const allRows = (window._allWorkers || []).filter(w => (!st || w.status === st) && (!ven || w.vendor_name === ven) && (!q || (w.name || '').toLowerCase().includes(q) || (w.mobile || '').includes(q)));
  const rows = allRows.slice(0, _wkShowCount);
  const countEl = document.getElementById('wk_count');
  if (countEl) countEl.textContent = `${allRows.length} worker${allRows.length === 1 ? '' : 's'}${ven ? ` from ${ven}` : ''}${allRows.length > rows.length ? ` · showing first ${rows.length}` : ''}`;
  document.getElementById('wk_list').innerHTML = (rows.length === 0 ? emptyState('No workers match these filters.', 'user') : rows.map(w => `
    <div class="approval-row">
      <a href="javascript:void(0)" onclick="viewWorker('${w.id}')">${thumbHtml(w.photo_data_url)}</a>
      <div class="approval-info">
        <b><a href="javascript:void(0)" onclick="viewWorker('${w.id}')" style="color:inherit">${esc(w.name || w.mobile)}</a></b> ${statusBadge(w.status)} ${w.blacklisted ? '<span class="badge badge-bad">Blacklisted</span>' : ''}<br/>
        <span class="muted small">${w.name ? esc(w.mobile) + (w.designation ? ' · ' + esc(w.designation) : '') : 'Registration not completed'}</span>
        ${w.vendor_name || w.location_name ? `<br/><span class="small"><span class="icon-inline">${icon('building')}</span>${esc(w.vendor_name || 'No vendor')}${w.location_name ? ` <span class="muted">· ${esc(w.location_name)}</span>` : ''}</span>` : ''}
      </div>
    </div>`).join('')) +
    (allRows.length > rows.length ? `<button type="button" class="btn secondary block" style="margin-top:10px" onclick="_wkShowCount+=WK_PAGE_SIZE;filterWorkerList()">Load more (${allRows.length - rows.length} more)</button>` : '');
}

async function hrSaveManager(id) {
  try { await window.Api.setReportingManager(id, readManagerFields(id)); toast('Reporting manager updated', 'success'); renderHrWorkerDetail(); }
  catch (e) { toast(e.message, 'error'); }
}
function viewWorker(id) {
  window._viewWorkerId = id;
  location.hash = '#/hr/worker';
  render();
}
async function checkAbsenteeismRisk(id) {
  const el = document.getElementById('absRiskResult');
  if (!el) return;
  el.innerHTML = spinnerRow('Reading attendance pattern…');
  try {
    const r = await window.Api.absenteeismRisk(id);
    const color = r.level === 'high' ? 'var(--bad, #b91c1c)' : r.level === 'medium' ? 'var(--warn, #b45309)' : 'var(--accent, #19a974)';
    el.innerHTML = `<div class="gps-status" style="border-color:${color}">
      <b style="color:${color};text-transform:uppercase">${esc(r.level)} risk</b> - present ${r.presentDays}/${r.totalDays} days<br/>
      <span class="small">${esc(r.reason)}</span>
    </div>`;
  } catch (e) { el.innerHTML = errorState(e.message); }
}

function renderHrWorkerDetail() {
  const s = requireHr(); if (!s) return;
  const id = window._viewWorkerId;
  if (!id) { location.hash = '#/hr/workers'; render(); return; }
  withLoading(
    () => Promise.all([
      window.Api.getWorkerById(id),
      // Admin dept (workers.first_approve) sees the profile but has no punches.read -
      // their job is confirming identity, not reviewing attendance.
      hasPerm('punches.read') ? window.Api.listPunches({ workerId: id, full: '1' }) : Promise.resolve([]),
      window.Api.workerHistory(id),
      (hasPerm('workers.manage') || hasPerm('requests.raise')) ? Promise.all([window.Api.listLocations(), window.Api.listVendors()]) : Promise.resolve([[], []]),
    ]),
    ([w, punches, history, [locations, vendors]]) => {
      window._histWorker = w; window._histPunches = punches;
      const sorted = [...punches].sort((a, b) => b.ts - a.ts).slice(0, 20);
      renderShell(`
        <div class="card">
          <div class="profile-header">
            ${avatarHtml(w)}
            <div class="profile-text">
              <h3>${esc(w.name || w.mobile)}</h3>
              <div class="muted small">${esc(w.mobile)} · ${esc(w.vendor && w.vendor.name || '')} · ${esc(w.location && w.location.name || '')}</div>
            </div>
          </div>
          <div style="margin-top:10px">${statusBadge(w.status)} ${w.aadhaar_verified ? '<span class="badge badge-ok">Aadhaar ✓</span>' : '<span class="badge badge-warn">Aadhaar pending</span>'} ${w.pan_verified ? '<span class="badge badge-ok">PAN ✓</span>' : '<span class="badge badge-warn">PAN pending</span>'} ${w.blacklisted ? '<span class="badge badge-bad">Blacklisted</span>' : ''}${faceCheckLine(w)}${panTamperLine(w)}</div>
          <table class="tbl" style="margin-top:12px">
            <tr><td class="muted">${t('designation')}</td><td>${esc(w.designation||'-')}</td></tr>
            <tr><td class="muted">${t('doj')}</td><td>${esc(w.doj||'-')}</td></tr>
            <tr><td class="muted">Aadhaar</td><td>${w.aadhaar_masked ? esc(w.aadhaar_masked) : '-'}</td></tr>
            <tr><td class="muted">PAN</td><td>${w.pan_number ? '••••••' + esc(w.pan_number.slice(-4)) : '-'}</td></tr>
            <tr><td class="muted">Reporting manager</td><td>${w.reporting_manager_email ? `${esc(w.reporting_manager_name || '')}<br/><span class="muted small">${esc(w.reporting_manager_email)}</span>` : '-'}</td></tr>
          </table>
          ${hasPerm('workers.manage') ? `
            <details><summary class="link-btn">Change reporting manager</summary>
              ${reportingManagerFields(w.id, { name: w.reporting_manager_name, email: w.reporting_manager_email })}
              <button class="btn primary small" onclick="hrSaveManager('${w.id}')">${t('save')}</button>
            </details>` : ''}
        </div>
        ${hasPerm('workers.manage') ? renderManageWorkerCard(w, locations, vendors) : ''}
        ${renderRequestCard(w, locations, vendors)}
        <div class="card">
          <h3><span class="icon-inline" style="width:20px;height:20px;margin-right:6px">${icon('sparkle')}</span>AI attendance risk</h3>
          <p class="muted small">Reads this worker's last 30 days for a trend or pattern - not a prediction, just a pattern read. Runs only when you ask, not automatically.</p>
          <div id="absRiskResult"></div>
          <button class="btn secondary small" onclick="checkAbsenteeismRisk('${w.id}')">Check now</button>
        </div>
        <div class="card">
          <h3>History</h3>
          ${history.length === 0 ? `<p class="muted small">No transfers, exits or other changes yet.</p>` : `
          <table class="tbl">
            <thead><tr><th>${t('date')}</th><th>Change</th><th>${t('reason')}</th><th>By</th></tr></thead>
            <tbody>${history.map(e => `<tr><td class="small">${new Date(e.ts).toLocaleString()}</td><td class="wrap">${esc(e.detail)}</td><td class="wrap">${esc(e.reason || '')}</td><td class="small">${esc(e.by_user || '')}</td></tr>`).join('')}</tbody>
          </table>`}
        </div>
        ${renderDayHistory(w, punches)}
        <div class="card">
          <h3>${t('comparePhotos')}</h3>
          <p class="muted small">${t('comparePhotosHint')}</p>
          ${sorted.length === 0 ? emptyState(t('noData'), 'calendar') : sorted.map(p => `
            <div class="compare-row">
              <div class="compare-pair">
                <div class="compare-item">
                  ${w.photo_data_url ? `<img src="${imgSrc(w.photo_data_url)}" alt="" />` : `<div class="compare-placeholder">${icon('user')}</div>`}
                  <span>${t('registrationPhoto')}</span>
                </div>
                <div class="compare-item">
                  ${p.selfie_data_url ? `<img src="${imgSrc(p.selfie_data_url)}" alt="" />` : `<div class="compare-placeholder">${icon('camera')}</div>`}
                  <span>${t('punchSelfie')}</span>
                </div>
              </div>
              <div class="compare-meta">
                <span class="badge ${p.type==='in'?'badge-ok':'badge-warn'}">${p.type.toUpperCase()}</span>
                ${p.result === 'blocked' ? `<span class="badge badge-bad">${esc(reasonLabel(p.reason))}</span>` : ''}
                <span class="muted small">${new Date(p.ts).toLocaleString()}</span>
                ${p.distance_m != null ? `<span class="muted small"> · ${p.distance_m}m</span>` : ''}
              </div>
              ${aiNoteHtml(p.face_match_note)}
            </div>
          `).join('')}
        </div>
      `);
    }
  );
}

async function hrRaiseRegularisation(workerId, dateStr) {
  const reason = await askReason(t('regularisationReason'), dateStr ? `${bi('तारीख़', 'Date')}: ${dateStr}` : ''); if (!reason) return;
  try { await window.Api.raiseRegularisation(workerId, dateStr, reason); toast('Raised', 'success'); renderHrAttendance(); }
  catch (e) { toast(e.message, 'error'); }
}

const REG_CATEGORY_LABELS = { medical: 'Medical', personal: 'Personal', official_travel: 'Official travel', technical_device: 'Device/network', forgot_punch: 'Forgot to punch', other: 'Other' };
function renderHrRegularisations() {
  const s = requireHr(); if (!s) return;
  withLoading(
    () => Promise.all([window.Api.listRegularisations(), window.Api.listWorkers()]),
    ([list, workers]) => {
      const nameById = Object.fromEntries(workers.map(w => [w.id, w.name]));
      const sorted = [...list].sort((a, b) => b.created_at - a.created_at);
      renderShell(`
        <div class="card">
          <h3>${t('hrRegularisations')}</h3>
          ${sorted.length === 0 ? emptyState('No regularisation requests yet.', 'doc') : sorted.map(r => `
            <div class="approval-row">
              <div class="approval-info">
                <b><a href="javascript:void(0)" onclick="viewWorker('${r.worker_id}')" style="color:inherit">${esc(nameById[r.worker_id]||r.worker_id)}</a></b>
                <span class="muted small"> · ${r.date}</span> ${statusBadge(r.status)}
                <div style="margin-top:4px">${esc(r.reason)}${r.reason_category ? ` <span class="badge badge-neutral">${esc(REG_CATEGORY_LABELS[r.reason_category] || r.reason_category)}</span>` : ''}</div>
                ${r.ai_triage_note ? `<div class="muted small" style="margin-top:4px">🧠 ${esc(r.ai_triage_note)}</div>` : ''}
                <div class="muted small" style="margin-top:4px">Raised by ${esc(r.maker)}${r.checker ? ` · ${r.status} by ${esc(r.checker)}` : ''}</div>
              </div>
              ${r.status === 'pending' && hasPerm('regularisations.decide') ? `<div class="approval-actions">
                <button class="btn primary small" onclick="hrDecideReg('${r.id}','approved')">${t('approve')}</button>
                <button class="btn danger small" onclick="hrDecideReg('${r.id}','rejected')">${t('reject')}</button>
              </div>` : ''}
            </div>`).join('')}
        </div>
      `);
    }
  );
}
async function hrDecideReg(id, decision) {
  try { await window.Api.decideRegularisation(id, decision); toast('Done', 'success'); renderHrRegularisations(); }
  catch (e) { toast(e.message, 'error'); }
}

function renderHrExceptions() {
  const s = requireHr(); if (!s) return;
  withLoading(
    () => Promise.all([window.Api.listPunches({ result: 'blocked' }), window.Api.listPunches({ minRisk: 20 })]),
    ([blocked, risky]) => {
      // worker_name comes joined in from the server, so Security (no worker-list
      // access) still sees whose attempt it was; only roles that can open a worker
      // record get the name as a link.
      const canView = hasPerm('workers.read');
      const canConfirmFace = hasPerm('workers.approve');
      const sorted = [...blocked].sort((a, b) => b.ts - a.ts);
      const riskyOnly = risky.filter(p => p.result === 'ok').sort((a, b) => b.risk_score - a.risk_score);
      const nameLink = (p) => canView ? `<a href="javascript:void(0)" onclick="viewWorker('${p.worker_id}')" style="color:inherit">${esc(p.worker_name||p.worker_id)}</a>` : esc(p.worker_name||p.worker_id);
      renderShell(`
        <div class="card">
          <h3>${t('hrExceptions')}</h3>
          ${sorted.length === 0 ? emptyState('No blocked punches - every attempt passed its checks.', 'shield') : sorted.map(p => `
            <div class="approval-row">
              ${thumbHtml(p.selfie_data_url)}
              <div class="approval-info">
                <b>${nameLink(p)}</b> - ${p.type.toUpperCase()} <span class="badge badge-bad">${esc(reasonLabel(p.reason))}</span><br/>
                <span class="muted small">${new Date(p.ts).toLocaleString()} · GPS ±${p.accuracy != null ? Math.round(p.accuracy) : '?'}m · ${p.distance_m!=null?p.distance_m+'m from site':''}</span>
                ${aiNoteHtml(p.face_match_note)}
                ${canConfirmFace && p.reason === 'face_mismatch' ? `<div style="margin-top:6px"><button class="btn secondary small" onclick="hrConfirmReferencePhoto('${p.worker_id}','${p.id}')">Confirm — same person, use this photo going forward</button></div>` : ''}
              </div>
            </div>
          `).join('')}
        </div>
        <div class="card">
          <h3><span class="icon-inline" style="width:20px;height:20px;margin-right:6px">${icon('sparkle')}</span>AI risk triage</h3>
          <p class="muted small">Punches that were allowed - every check passed - but borderline on something. Worth a glance, not a block.</p>
          ${riskyOnly.length === 0 ? emptyState('Nothing flagged', 'shield') : riskyOnly.map(p => `
            <div class="approval-row">
              ${thumbHtml(p.selfie_data_url)}
              <div class="approval-info">
                <b>${nameLink(p)}</b> - ${p.type.toUpperCase()} <span class="badge ${p.risk_score >= 50 ? 'badge-bad' : 'badge-warn'}">risk ${p.risk_score}</span><br/>
                <span class="muted small">${new Date(p.ts).toLocaleString()} · ${esc(p.risk_reasons || '')}</span>
              </div>
            </div>
          `).join('')}
        </div>
      `);
    }
  );
}

function renderHrTimeGuard() {
  const s = requireHr(); if (!s) return;
  withLoading(loadHrContext, (ctx) => {
    const flags = computeTimeGuardFlags(ctx);
    const nameById = Object.fromEntries(ctx.workers.map(w => [w.id, w.name]));
    const flagLabels = {
      unusual_time: 'Unusual clock-in time', geofence_pattern: 'Repeated geofence violations',
      borderline_location: 'Borderline GPS accuracy', overtime_risk: 'Long shift / overtime risk',
      high_regularisation: 'High regularisation rate', shared_device: 'Possible shared device',
    };
    renderShell(`
      <div class="card">
        <h3><span class="icon-inline" style="width:20px;height:20px;margin-right:6px">${icon('shield')}</span>${t('timeGuard')}</h3>
        <p class="muted small">${t('timeGuardHint')}</p>
        ${flags.length === 0 ? emptyState(t('noFlagsFound'), 'shield') : flags.map(f => `
          <div class="approval-row">
            <span class="thumb placeholder" style="background:${f.severity === 'bad' ? 'var(--bad-tint)' : 'var(--warn-tint)'}; color:${f.severity === 'bad' ? 'var(--bad)' : 'var(--warn)'}"><span class="icon-inline" style="width:22px;height:22px">${icon('warn')}</span></span>
            <div class="approval-info">
              <b><a href="javascript:void(0)" onclick="viewWorker('${f.workerId}')" style="color:inherit">${esc(nameById[f.workerId]||f.workerId)}</a></b> <span class="badge ${f.severity === 'bad' ? 'badge-bad' : 'badge-warn'}">${f.severity === 'bad' ? 'Critical' : 'Review'}</span> <span class="badge badge-neutral">${flagLabels[f.type] || f.type}</span><br/>
              <span class="small">${esc(f.message)}</span><br/>
              <span class="muted small">${new Date(f.ts).toLocaleString()}</span>
            </div>
          </div>
        `).join('')}
      </div>
    `);
  });
}

function renderHrMore() {
  const s = requireHr(); if (!s) return;
  withLoading(loadHrContext, (ctx) => {
    const pendingReg = ctx.regularisations.filter(r => r.status === 'pending').length;
    const flagCount = computeTimeGuardFlags(ctx).length;
    const counts = { '#/hr/timeguard': flagCount, '#/hr/regularisations': pendingReg };
    const tiles = adminMoreScreens().map(x => [x.hash, x.icon, x.label(), counts[x.hash] || null]);
    renderShell(`
      <div class="more-grid">
        ${tiles.map(([href, iconName, label, count]) => `
          <a href="${href}" class="more-tile">
            <span class="more-tile-icon">${icon(iconName)}</span>
            <span class="more-tile-label">${label}</span>
            ${count ? `<span class="more-tile-count">${count}</span>` : ''}
          </a>
        `).join('')}
      </div>
    `);
  });
}

function renderHrMasters() {
  const s = requireHr(); if (!s) return;
  withLoading(
    () => Promise.all([window.Api.listVendors(), window.Api.listLocations(), window.Api.listJobs()]),
    ([vendors, locations, jobs]) => {
      window._hrVendors = vendors; window._hrLocations = locations;
      renderShell(`
        <div class="card">
          <h3>Vendors</h3>
          <table class="tbl">
            <thead><tr><th>${t('name')}</th><th>GSTIN</th><th>Contact</th><th>Contract</th><th></th></tr></thead>
            <tbody>${vendors.map(v => `<tr>
              <td>${esc(v.name)}${v.status === 'inactive' ? ' <span class="badge badge-neutral">Inactive</span>' : ''}</td>
              <td>${esc(v.gstin||'')}</td>
              <td>${esc(v.contact_person||'')}${v.phone ? `<br/><span class="muted small">${esc(v.phone)}</span>` : ''}${vendorKycBadge(v)}</td>
              <td>${contractCell(v)}</td>
              <td><button class="btn secondary small" onclick="startEditVendor('${v.id}')">Edit</button></td>
            </tr>`).join('')}</tbody>
          </table>
          ${editingVendor ? renderVendorForm() : `<button class="btn primary small" onclick="startEditVendor(null)">${t('addVendor')}</button>`}
        </div>
        <div class="card">
          <h3>Jobs</h3>
          <p class="muted small">The choices a worker sees at registration (BRD screen 8). Retired jobs stay on existing workers.</p>
          <table class="tbl">${jobs.map(j => `<tr><td>${esc(j.icon || '')}</td><td>${esc(j.name)}<br/><span class="muted small">${esc(j.name_hi || '')}</span></td>
            <td>${j.active ? '' : '<span class="badge badge-neutral">Retired</span>'}</td>
            <td><button class="btn secondary small" onclick="toggleJob('${j.id}', ${j.active ? 0 : 1})">${j.active ? 'Retire' : 'Restore'}</button></td></tr>`).join('')}</table>
          <details><summary class="link-btn">Add job</summary>
            <label>Name (English)</label><input id="nj_name" class="input" />
            <label>Name (Hindi)</label><input id="nj_hi" class="input" />
            <label>Icon (emoji)</label><input id="nj_icon" class="input" maxlength="4" />
            <button class="btn primary small" onclick="addJob()">${t('save')}</button>
          </details>
        </div>
        <div class="card">
          <h3>Locations</h3>
          <table class="tbl">
            <thead><tr><th>${t('name')}</th><th>Lat/Lng</th><th>${t('radius')}</th><th></th></tr></thead>
            <tbody>${locations.map(l => `<tr>
                <td>${esc(l.name)}</td><td>${l.lat.toFixed(5)}, ${l.lng.toFixed(5)}</td><td>${l.radius} m</td>
                <td>
                  <button class="btn secondary small" onclick="fixLocationToMyGps('${l.id}')">Set to my GPS now</button>
                  <button class="btn secondary small" onclick="startEditLocation('${l.id}')">Edit</button>
                </td>
              </tr>`).join('')}</tbody>
          </table>
          <p class="muted small">"Set to my GPS now" updates that location's coordinates to wherever this phone is standing right now.</p>
          ${editingLocation ? renderLocationEditForm() : ''}
          <details ontoggle="this.open && setTimeout(initAddLocationMap,50)"><summary class="link-btn">${t('addLocation')}</summary>
            <label>${t('name')}</label><input id="nl_name" class="input" />
            <label>Brand</label><input id="nl_brand" class="input" />
            <label>${t('setOnMap')}</label>
            <div id="mapAdd" class="map-box"></div>
            <button class="btn secondary small" onclick="useMyLocation()"><span class="icon-inline">${icon('pin')}</span> Use my current GPS</button>
            <label>${t('latitude')}</label><input id="nl_lat" type="number" step="any" class="input" />
            <label>${t('longitude')}</label><input id="nl_lng" type="number" step="any" class="input" />
            <label>${t('radius')}</label><input id="nl_radius" type="number" class="input" value="150" />
            <label>${t('accuracyTolerance')}</label><input id="nl_acc" type="number" class="input" value="100" />
            <p class="map-hint">${t('accuracyToleranceHint')}</p>
            <button class="btn primary" onclick="addLocation()">${t('save')}</button>
          </details>
        </div>
      `);
    }
  );
}

function setupLocationPicker(instanceKey, mapElId, latId, lngId, radiusId, initialLat, initialLng, initialRadius) {
  const mapEl = document.getElementById(mapElId);
  if (!mapEl || !window.L) return null;
  if (window[instanceKey]) { try { window[instanceKey].map.remove(); } catch (e) {} window[instanceKey] = null; }
  const hasPoint = initialLat != null && initialLng != null && !isNaN(initialLat) && !isNaN(initialLng);
  const center = hasPoint ? [initialLat, initialLng] : [22.9734, 78.6569];
  const map = L.map(mapEl).setView(center, hasPoint ? 17 : 5);
  L.tileLayer(CARTO_TILE_URL, { maxZoom: 19, attribution: CARTO_ATTRIBUTION }).addTo(map);
  const marker = L.marker(center, { draggable: true }).addTo(map);
  const circle = L.circle(center, { radius: initialRadius || 150, color: '#1e40af', fillOpacity: 0.12 }).addTo(map);
  function applyPoint(latlng) {
    marker.setLatLng(latlng); circle.setLatLng(latlng);
    document.getElementById(latId).value = latlng.lat.toFixed(6);
    document.getElementById(lngId).value = latlng.lng.toFixed(6);
  }
  marker.on('dragend', () => applyPoint(marker.getLatLng()));
  map.on('click', (e) => applyPoint(e.latlng));
  const radiusInput = document.getElementById(radiusId);
  if (radiusInput) radiusInput.addEventListener('input', () => circle.setRadius(parseInt(radiusInput.value, 10) || 150));
  const picker = { map, marker, circle, applyPoint };
  window[instanceKey] = picker;
  setTimeout(() => map.invalidateSize(), 150);
  return picker;
}
function initAddLocationMap() { setupLocationPicker('_addMap', 'mapAdd', 'nl_lat', 'nl_lng', 'nl_radius', null, null, 150); }

let editingLocation = null;
function startEditLocation(id) {
  const l = (window._hrLocations || []).find(x => x.id === id); if (!l) return;
  editingLocation = { ...l };
  renderHrMasters();
  setTimeout(() => setupLocationPicker('_editMap', 'mapEdit', 'el_lat', 'el_lng', 'el_radius', l.lat, l.lng, l.radius), 300);
}
function renderLocationEditForm() {
  const l = editingLocation;
  return `
    <div class="worker-summary">
      <h3>Edit: ${esc(l.name)}</h3>
      <label>${t('name')}</label><input id="el_name" class="input" value="${esc(l.name)}" />
      <label>Brand</label><input id="el_brand" class="input" value="${esc(l.brand||'')}" />
      <label>${t('setOnMap')}</label>
      <div id="mapEdit" class="map-box"></div>
      <button class="btn secondary small" onclick="useMyLocationEdit()"><span class="icon-inline">${icon('pin')}</span> Use my current GPS</button>
      <label>${t('latitude')}</label><input id="el_lat" type="number" step="any" class="input" value="${l.lat}" />
      <label>${t('longitude')}</label><input id="el_lng" type="number" step="any" class="input" value="${l.lng}" />
      <label>${t('radius')}</label><input id="el_radius" type="number" class="input" value="${l.radius}" />
      <label>${t('accuracyTolerance')}</label><input id="el_acc" type="number" class="input" value="${l.accuracy_limit||100}" />
      <label>Weekly off (shown grey on workers' calendars)</label>
      <select id="el_off" class="input"><option value="">None</option>${['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'].map((d, i) => `<option value="${i}" ${l.weekly_off === i ? 'selected' : ''}>${d}</option>`).join('')}</select>
      <p class="map-hint">${t('accuracyToleranceHint')}</p>
      <div class="wizard-actions">
        <button class="btn secondary" onclick="editingLocation=null;renderHrMasters()">${t('cancel')}</button>
        <button class="btn primary" onclick="saveEditLocation()">${t('save')}</button>
      </div>
    </div>
  `;
}
async function useMyLocationEdit() {
  const pos = await window.TSGNative.getPosition();
  if (!pos.ok) { toast('Could not get GPS: ' + pos.error, 'error'); return; }
  document.getElementById('el_lat').value = pos.lat.toFixed(6);
  document.getElementById('el_lng').value = pos.lng.toFixed(6);
  if (window._editMap) { window._editMap.applyPoint({ lat: pos.lat, lng: pos.lng }); window._editMap.map.setView([pos.lat, pos.lng], 18); }
}
async function saveEditLocation() {
  const lat = parseFloat(document.getElementById('el_lat').value);
  const lng = parseFloat(document.getElementById('el_lng').value);
  if (isNaN(lat) || isNaN(lng)) { toast('Latitude and longitude are required', 'error'); return; }
  try {
    await window.Api.updateLocation(editingLocation.id, {
      name: document.getElementById('el_name').value.trim(), brand: document.getElementById('el_brand').value.trim(),
      lat, lng, radius: parseInt(document.getElementById('el_radius').value, 10) || undefined,
      accuracyLimit: parseInt(document.getElementById('el_acc').value, 10) || undefined,
      weeklyOff: document.getElementById('el_off').value === '' ? null : Number(document.getElementById('el_off').value),
    });
    toast('Location updated', 'success');
    editingLocation = null;
    if (window._editMap) { try { window._editMap.map.remove(); } catch (e) {} window._editMap = null; }
    renderHrMasters();
  } catch (e) { toast(e.message, 'error'); }
}
async function fixLocationToMyGps(id) {
  const pos = await window.TSGNative.getPosition();
  if (!pos.ok) { toast('Could not get GPS: ' + pos.error, 'error'); return; }
  try {
    await window.Api.updateLocation(id, { lat: pos.lat, lng: pos.lng });
    toast(`Updated to your current location (accuracy ${Math.round(pos.accuracy||0)}m)`, 'success');
    renderHrMasters();
  } catch (e) { toast(e.message, 'error'); }
}
// ---- Jobs master (BRD §10 screen 8) ----
async function addJob() {
  const name = fieldVal('nj_name').trim();
  if (!name) { toast('Name required', 'error'); return; }
  try { await window.Api.createJob({ name, nameHi: fieldVal('nj_hi').trim(), icon: fieldVal('nj_icon').trim() }); toast('Job added', 'success'); renderHrMasters(); }
  catch (e) { toast(e.message, 'error'); }
}
async function toggleJob(id, active) {
  try { await window.Api.updateJob(id, { active: !!active }); renderHrMasters(); } catch (e) { toast(e.message, 'error'); }
}

// ---- Vendors (R01: name, GSTIN, contact, contract dates) ----
function contractCell(v) {
  if (!v.contract_start && !v.contract_end) return '<span class="muted small">not set</span>';
  const today = todayStr(Date.now());
  const soon = todayStr(Date.now() + 30 * 86400000);
  let badge = '';
  if (v.contract_end && v.contract_end < today) badge = '<span class="badge badge-bad">Expired</span>';
  else if (v.contract_start && v.contract_start > today) badge = '<span class="badge badge-neutral">Not started</span>';
  else if (v.contract_end && v.contract_end <= soon) badge = '<span class="badge badge-warn">Ends soon</span>';
  return `<span class="small">${esc(v.contract_start || '?')} → ${esc(v.contract_end || '?')}</span> ${badge}`;
}
let editingVendor = null; // null = closed; {} = new; {...row} = editing
function startEditVendor(id) {
  editingVendor = id ? { ...(window._hrVendors || []).find(v => v.id === id) } : {};
  vendorKyc = {};
  renderHrMasters();
}
function renderVendorForm() {
  const v = editingVendor;
  return `
    <div class="worker-summary">
      <h3>${v.id ? 'Edit: ' + esc(v.name) : t('addVendor')}</h3>
      <label>${t('name')}</label><input id="nv_name" class="input" value="${esc(v.name || '')}" />
      <label>GSTIN</label><input id="nv_gstin" class="input" maxlength="15" style="text-transform:uppercase" value="${esc(v.gstin || '')}" />
      <label>PAN</label><input id="nv_pan" class="input" maxlength="10" style="text-transform:uppercase" value="${esc(v.pan || '')}" />
      <label>Contact person</label><input id="nv_contact" class="input" value="${esc(v.contact_person || '')}" />
      <label>Contact phone</label><input id="nv_phone" class="input" maxlength="10" inputmode="numeric" value="${esc(v.phone || '')}" />
      <label>Contract start</label><input id="nv_cstart" type="date" class="input" value="${esc(v.contract_start || '')}" />
      <label>Contract end</label><input id="nv_cend" type="date" class="input" value="${esc(v.contract_end || '')}" />
      ${v.id ? `<label>${t('status')}</label><select id="nv_status" class="input">
        <option value="active" ${v.status !== 'inactive' ? 'selected' : ''}>Active</option>
        <option value="inactive" ${v.status === 'inactive' ? 'selected' : ''}>Inactive (no new registrations)</option></select>` : ''}
      ${renderVendorContactKyc(v)}
      <div class="wizard-actions">
        <button class="btn secondary" onclick="startEditVendorCancel()">${t('cancel')}</button>
        <button class="btn primary" onclick="saveVendor()">${t('save')}</button>
      </div>
    </div>`;
}
// Contact person's Aadhaar/PAN - Aadhaar is an individual document, so this verifies
// the vendor's authorized contact, not the company (the company itself is identified
// by GSTIN/PAN above). Same OCR/QR-scan pattern as worker KYC (regPanPhoto/regScanAadhaar),
// but captured by HR here instead of self-serve by the person.
function renderVendorContactKyc(v) {
  return `
    <h4 style="margin-top:16px">Contact person KYC (${esc(v.contact_person || 'authorized contact')})</h4>
    <p class="muted small">Aadhaar + PAN of the vendor's contact person - not the company (Aadhaar only exists for individuals).</p>
    ${v.contact_aadhaar_verified ? `<div class="kyc-status ok">✅ Verified through DigiLocker - ${esc(v.contact_aadhaar_masked || '')}${v.contact_aadhaar_name ? ` · ${esc(v.contact_aadhaar_name)}` : ''}${v.contact_pan_verified && v.contact_pan_number ? ` · PAN ${esc(v.contact_pan_number.slice(0, 2))}XXXXXXX${esc(v.contact_pan_number.slice(-1))}` : ''}</div>` : `
    <div class="kyc-status">${bi('सबसे आसान: DigiLocker से आधार + पैन एक साथ', 'Easiest: Aadhaar + PAN together through DigiLocker')}</div>
    <p class="muted small">${bi('लिंक संपर्क व्यक्ति के फ़ोन पर खोलें (या यहीं खोलें), वे आधार OTP डालें, फिर नीचे "Fetch result" दबाएँ।', 'Open the link on the contact person\'s phone (or here), they enter their Aadhaar OTP, then tap "Fetch result" below.')}</p>
    <button class="btn primary block" onclick="vendorDigilockerStart()">${vendorKyc.digiId ? bi('DigiLocker लिंक दोबारा खोलें', 'Open the DigiLocker link again') : bi('DigiLocker से सत्यापित करें', 'Verify via DigiLocker')}</button>
    ${vendorKyc.digiUrl ? `<button class="btn secondary block" onclick="vendorDigilockerShare()">${bi('लिंक WhatsApp पर भेजें', 'Send the link on WhatsApp')}</button>` : ''}
    ${vendorKyc.digiId ? `<button class="btn success block" onclick="vendorDigilockerComplete()">${bi('Fetch result (सत्यापन हो गया)', 'Fetch result (verification done)')}</button>` : ''}
    <details style="margin-top:10px"><summary class="link-btn small">${bi('DigiLocker नहीं हो पा रहा? कार्ड की फोटो से करें', 'DigiLocker not possible? Use card photos instead')}</summary>`}
    <div class="kyc-status ${v.contact_aadhaar_qr_at ? 'ok' : ''}" style="margin-top:8px">${v.contact_aadhaar_qr_at ? `✅ Aadhaar scanned - ${esc(v.contact_aadhaar_masked || '')}${v.contact_aadhaar_name ? ` · ${esc(v.contact_aadhaar_name)}` : ''}` : '⏳ Aadhaar not scanned yet'}</div>
    ${vendorKyc.qrHelp ? `<div class="gps-status warn" style="margin-top:8px">The live scanner couldn't read it (the Aadhaar QR is very dense). Use the photo button - that one works.</div>` : ''}
    <button class="btn secondary block" onclick="vendorPhotoAadhaarQr()">📷 ${v.contact_aadhaar_qr_at ? 'Take the photo again' : 'Take a photo of the Aadhaar QR'}</button>
    <button class="link-btn small" onclick="vendorScanAadhaar()">Try the live scanner instead</button>

    <div class="kyc-status ${v.contact_pan_verified ? 'ok' : ''}" style="margin-top:12px">${v.contact_pan_verified ? '✅ PAN verified' : (v.contact_pan_number ? '⏳ PAN read, not yet verified' : '⏳ PAN not read yet')}</div>
    ${v.contact_pan_photo_data_url ? `<img src="${esc(v.contact_pan_photo_data_url)}" alt="" class="selfie-preview" style="border-radius:8px;max-height:140px" />` : ''}
    ${v.contact_pan_number ? `<div class="kyc-status">PAN read from photo: <b>${esc(v.contact_pan_number)}</b>${v.contact_pan_name ? ` · ${esc(v.contact_pan_name)}` : ''}</div>` : ''}
    ${v.contact_pan_tamper_note ? `<div class="gps-status bad">⚠️ Possible tampering: ${esc(v.contact_pan_tamper_note)}</div>` : ''}
    <button class="btn secondary block" onclick="vendorPanPhoto()">📷 ${v.contact_pan_photo_data_url ? 'Retake PAN photo' : 'Take photo of PAN card'}</button>
    ${v.contact_pan_number && !v.contact_pan_verified ? `<button class="btn primary block" onclick="vendorVerifyPan()">Verify this PAN</button>` : ''}
    ${v.contact_aadhaar_verified ? '' : '</details>'}`;
}
async function vendorDigilockerStart() {
  snapshotVendorForm();
  try {
    if (!vendorKyc.digiUrl) {
      const r = await window.Api.vendorDigilockerInit(editingVendor && editingVendor.id);
      vendorKyc.digiId = r.id; vendorKyc.digiUrl = r.url;
    }
    window.open(vendorKyc.digiUrl, '_system');
    renderHrMasters();
  } catch (e) { toast(e.message, 'error'); }
}
function vendorDigilockerShare() {
  const name = (editingVendor && editingVendor.contact_person) || '';
  const text = `${name ? name + ', ' : ''}TSG Workforce vendor KYC: please open this link and verify your Aadhaar and PAN through DigiLocker: ${vendorKyc.digiUrl}`;
  const phone = (editingVendor && editingVendor.phone || '').replace(/\D/g, '');
  window.open(`https://wa.me/${phone ? '91' + phone.slice(-10) : ''}?text=${encodeURIComponent(text)}`, '_system');
}
async function vendorDigilockerComplete() {
  snapshotVendorForm();
  if (!vendorKyc.digiId) return;
  try {
    const r = await window.Api.vendorDigilockerComplete(vendorKyc.digiId);
    const c = r.contact || {};
    Object.assign(editingVendor, {
      contact_aadhaar_masked: c.aadhaarMasked, contact_aadhaar_key: c.aadhaarKey, contact_aadhaar_name: c.aadhaarName,
      contact_aadhaar_qr_at: editingVendor.contact_aadhaar_qr_at || Date.now(), contact_aadhaar_verified: 1,
      contact_pan_number: c.panNumber || editingVendor.contact_pan_number, contact_pan_name: c.panName || editingVendor.contact_pan_name,
      contact_pan_verified: c.panNumber ? 1 : editingVendor.contact_pan_verified, contact_digilocker_request_id: r.id,
    });
    if (!editingVendor.contact_person && c.aadhaarName) editingVendor.contact_person = c.aadhaarName;
    toast(c.nameMismatch ? `${biText('सत्यापित, लेकिन', 'Verified, but')}: ${c.nameMismatch}` : biText('संपर्क व्यक्ति का आधार + पैन सत्यापित', 'Contact person Aadhaar + PAN verified'), c.nameMismatch ? 'info' : 'success');
    vendorKyc = {};
    renderHrMasters();
  } catch (e) { toast(e.message, 'error'); }
}
function vendorKycBadge(v) {
  if (v.contact_pan_tamper_note) return `<br/><span class="small" style="color:var(--warn, #b45309)">⚠️ PAN tamper flag</span>`;
  const aadhaarOk = !!(v.contact_aadhaar_qr_at || v.contact_aadhaar_verified), panOk = !!v.contact_pan_verified;
  if (aadhaarOk && panOk) return `<br/><span class="small" style="color:var(--accent, #19a974)">✅ Contact KYC done</span>`;
  if (aadhaarOk || v.contact_pan_number) return `<br/><span class="small muted">⏳ Contact KYC partial</span>`;
  return '';
}
// Typed values in the vendor form survive the KYC actions' re-render only if they are
// copied into editingVendor first (the form renders from it).
function snapshotVendorForm() {
  if (!editingVendor) return;
  const val = id => { const el = document.getElementById(id); return el ? el.value.trim() : undefined; };
  const map = { nv_name: 'name', nv_gstin: 'gstin', nv_pan: 'pan', nv_contact: 'contact_person', nv_phone: 'phone', nv_cstart: 'contract_start', nv_cend: 'contract_end', nv_status: 'status' };
  for (const [id, key] of Object.entries(map)) { const v = val(id); if (v !== undefined) editingVendor[key] = v; }
}
let vendorKyc = {};
async function vendorPanPhoto() {
  snapshotVendorForm();
  const photo = await window.TSGNative.takeDocumentPhoto();
  if (!photo.ok) { toast('Camera failed: ' + photo.error, 'error'); return; }
  toast('Reading PAN card…', 'info');
  try {
    const r = await window.Api.vendorPanPhoto(await shrinkDataUrl(photo.dataUrl, 1600, 0.85));
    Object.assign(editingVendor, {
      contact_pan_photo_data_url: photo.dataUrl, contact_pan_number: r.panNumber, contact_pan_name: r.nameOnCard,
      contact_pan_tamper_note: r.tamperNote || null, contact_pan_verified: 0,
    });
    renderHrMasters();
  } catch (e) { toast(e.message, 'error'); }
}
async function vendorVerifyPan() {
  snapshotVendorForm();
  try {
    // vendorId lets the server persist the verified flag straight to the row (only it
    // can - see readVendor in masters.js); for a brand-new vendor not saved yet, there's
    // no row to persist to, so this only reflects locally until saved and re-verified.
    const r = await window.Api.vendorPanVerify(editingVendor.contact_pan_number, editingVendor.contact_aadhaar_name, editingVendor.id);
    editingVendor.contact_pan_verified = r.verified ? 1 : 0;
    if (r.fullName) editingVendor.contact_pan_name = r.fullName;
    toast(r.warning || 'PAN verified', r.warning ? 'error' : 'success');
    renderHrMasters();
  } catch (e) { toast(e.message, 'error'); }
}
async function vendorScanAadhaar() {
  snapshotVendorForm();
  const scan = await window.TSGNative.scanQrCode();
  if (!scan.ok) {
    vendorKyc.qrHelp = true;
    if (!scan.cancelled) toast(scan.error, 'error');
    renderHrMasters();
    return;
  }
  try { vendorAadhaarQrAccepted(await window.Api.vendorAadhaarQr(scan.text)); } catch (e) { toast(e.message, 'error'); }
}
async function vendorPhotoAadhaarQr() {
  snapshotVendorForm();
  const r = await window.TSGNative.scanQrFromPhoto();
  if (r.cancelled) return;
  toast('Reading the QR…', 'info');
  try {
    if (r.ok) return vendorAadhaarQrAccepted(await window.Api.vendorAadhaarQr(r.text));
    if (r.dataUrl) return vendorAadhaarQrAccepted(await window.Api.vendorAadhaarQrImage(r.dataUrl));
    toast(r.error || 'Could not take the photo', 'error');
  } catch (e) { toast(e.message, 'error'); }
}
function vendorAadhaarQrAccepted(result) {
  vendorKyc.qrHelp = false;
  Object.assign(editingVendor, {
    contact_aadhaar_masked: result.maskedNumber, contact_aadhaar_key: result.aadhaarKey, contact_aadhaar_name: result.name,
    contact_aadhaar_qr_format: result.format, contact_aadhaar_qr_signature: result.signature, contact_aadhaar_qr_at: Date.now(),
  });
  toast(result.warning || `Aadhaar scanned (${result.maskedNumber})`, result.warning ? 'error' : 'success');
  renderHrMasters();
}
function startEditVendorCancel() { editingVendor = null; renderHrMasters(); }
async function saveVendor() {
  const val = id => { const el = document.getElementById(id); return el ? el.value.trim() : undefined; };
  const body = {
    name: val('nv_name'), gstin: val('nv_gstin'), pan: val('nv_pan'), contactPerson: val('nv_contact'), phone: val('nv_phone'),
    contractStart: val('nv_cstart'), contractEnd: val('nv_cend'), status: val('nv_status'),
    contactPanPhotoDataUrl: editingVendor.contact_pan_photo_data_url, contactPanNumber: editingVendor.contact_pan_number,
    contactPanName: editingVendor.contact_pan_name, contactPanTamperNote: editingVendor.contact_pan_tamper_note,
    // contact_pan_verified is deliberately NOT sent - the server never accepts it from
    // the client (see readVendor in masters.js); it can only be set via a real
    // /vendor-kyc/pan-verify call, which persists it server-side directly.
    contactAadhaarMasked: editingVendor.contact_aadhaar_masked, contactAadhaarKey: editingVendor.contact_aadhaar_key,
    contactAadhaarName: editingVendor.contact_aadhaar_name, contactAadhaarQrFormat: editingVendor.contact_aadhaar_qr_format,
    contactAadhaarQrSignature: editingVendor.contact_aadhaar_qr_signature, contactAadhaarQrAt: editingVendor.contact_aadhaar_qr_at,
    // The server re-reads this DigiLocker result and sets both verified flags itself.
    contactDigilockerRequestId: editingVendor.contact_digilocker_request_id || undefined,
  };
  if (!body.name) { toast('Name required', 'error'); return; }
  try {
    if (editingVendor.id) await window.Api.updateVendor(editingVendor.id, body);
    else await window.Api.createVendor(body);
    toast('Vendor saved', 'success');
    editingVendor = null;
    renderHrMasters();
  } catch (e) { toast(e.message, 'error'); }
}
async function useMyLocation() {
  const pos = await window.TSGNative.getPosition();
  if (!pos.ok) { toast('Could not get GPS: ' + pos.error, 'error'); return; }
  document.getElementById('nl_lat').value = pos.lat.toFixed(6);
  document.getElementById('nl_lng').value = pos.lng.toFixed(6);
  if (window._addMap) { window._addMap.applyPoint({ lat: pos.lat, lng: pos.lng }); window._addMap.map.setView([pos.lat, pos.lng], 18); }
}
async function addLocation() {
  const name = document.getElementById('nl_name').value.trim();
  const lat = parseFloat(document.getElementById('nl_lat').value);
  const lng = parseFloat(document.getElementById('nl_lng').value);
  if (!name || isNaN(lat) || isNaN(lng)) { toast('Name, latitude and longitude are required', 'error'); return; }
  try {
    await window.Api.createLocation({
      name, brand: document.getElementById('nl_brand').value.trim(), lat, lng,
      radius: parseInt(document.getElementById('nl_radius').value, 10) || 150,
      accuracyLimit: parseInt(document.getElementById('nl_acc').value, 10) || 100,
    });
    toast('Location added', 'success');
    if (window._addMap) { try { window._addMap.map.remove(); } catch (e) {} window._addMap = null; }
    renderHrMasters();
  } catch (e) { toast(e.message, 'error'); }
}

// ---------------- Gate check (proposal: "No HR approval, no entry") ----------------
// Security looks a person up at the gate: big green ALLOWED / red NOT ALLOWED with the
// registered photo to compare against the face in front of them.
function renderHrGate() {
  const s = requireHr(); if (!s) return;
  renderShell(`
    <div class="card">
      <h3>Gate check</h3>
      <p class="muted small">No HR approval, no entry. Search by mobile number or name, then compare the photo with the person.</p>
      <input id="gate_q" class="input" placeholder="Mobile or name" onkeydown="if(event.key==='Enter')gateSearch()" />
      <button class="btn primary block" onclick="gateSearch()">Check</button>
      <div id="gate_results"></div>
    </div>`);
}
async function gateSearch() {
  const el = document.getElementById('gate_results');
  el.innerHTML = spinnerRow('Checking…');
  try {
    const rows = await window.Api.gateCheck(fieldVal('gate_q').trim());
    el.innerHTML = rows.length === 0 ? `<div class="gps-status bad" style="font-size:18px">❌ Not registered - no entry</div>` : rows.map(r => `
      <div class="worker-summary" style="border-left:6px solid ${r.entryAllowed ? 'var(--ok, #16a34a)' : 'var(--bad, #b91c1c)'}">
        <div class="profile-header">
          ${r.photo ? `<img src="${imgSrc(r.photo)}" alt="" class="avatar" style="width:72px;height:72px" />` : `<div class="avatar">?</div>`}
          <div class="profile-text">
            <h3>${esc(r.name || '-')}</h3>
            <div class="muted small">…${esc(r.mobileLast4)} · ${esc(r.vendor || '')} · ${esc(r.location || '')} · ${esc(r.designation || '')}</div>
          </div>
        </div>
        <div style="font-size:20px;font-weight:700;margin-top:8px;color:${r.entryAllowed ? 'var(--ok, #16a34a)' : 'var(--bad, #b91c1c)'}">
          ${r.entryAllowed ? '✅ ENTRY ALLOWED' : `❌ NO ENTRY - ${r.blacklisted ? 'blacklisted' : r.status === 'exited' ? 'exited' : 'not approved by HR'}`}
        </div>
      </div>`).join('');
  } catch (e) { el.innerHTML = ''; toast(e.message, 'error'); }
}

// ---------------- Gate tablet / kiosk (R20: face punch for workers without phones) ----------------
// Paired once with a code from HR. Worker types the last 4 digits of their mobile, taps
// their own photo, looks at the camera. The server checks the face positively matches.
function renderKioskPair() {
  loginState = { step: 'kioskPair' }; // so the hardware back button returns to the chooser
  renderShell(`
    <div class="card center-card">
      <h3>🖥️ Gate tablet setup</h3>
      ${getAppMode() === 'kiosk' ? `<p class="gps-status warn small">${bi('इस टैबलेट की पेयरिंग हट गई है - HR से नया कोड लें।', 'This tablet is no longer paired - ask HR for a new code.')}</p>` : ''}
      <p class="muted small">Enter the 6-digit pairing code from HR (More → Gate tablets). This tablet then stays on this site's punch screen.</p>
      <input id="kp_code" class="input" maxlength="6" inputmode="numeric" />
      <button class="btn primary block" onclick="kioskPairNow()">Pair this tablet</button>
      ${getAppMode() === 'kiosk' ? '' : `<button class="link-btn small" onclick="location.hash='#/';render()">${t('back')}</button>`}
    </div>`);
}
async function kioskPairNow() {
  try {
    const r = await window.Api.kioskPair(fieldVal('kp_code').trim());
    setSessionData({ token: r.token, role: 'kiosk', kiosk: r.kiosk });
    loginState = {};
    location.hash = '#/kiosk'; render();
  } catch (e) { toast(e.message, 'error'); }
}
let kioskState = { digits: '' };
function renderKiosk() {
  const s = getSession();
  if (!s || s.role !== 'kiosk') { location.hash = '#/'; render(); return; }
  kioskState = { digits: '' };
  clearTimeout(kioskIdleTimer);
  kioskNative(true);
  speak('अपने मोबाइल नंबर के आख़िरी चार अंक दबाएँ', 'Type the last 4 digits of your mobile number');
  renderKioskKeypad();
}
function renderKioskKeypad() {
  const s = getSession();
  const d = kioskState.digits;
  renderShell(`
    <div class="card center-card kiosk">
      <div class="muted">${esc(s.kiosk.name)} · ${esc(s.kiosk.location ? s.kiosk.location.name : '')}</div>
      <h3>${bi('मोबाइल नंबर के आख़िरी 4 अंक', 'Last 4 digits of your mobile')}</h3>
      <div class="kiosk-digits">${[0, 1, 2, 3].map(i => `<span>${d[i] || ''}</span>`).join('')}</div>
      <div class="kiosk-pad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '✓'].map(k => `<button class="btn ${k === '✓' ? 'success' : 'secondary'}" onclick="kioskKey('${k}')">${k}</button>`).join('')}</div>
    </div>`);
}
async function kioskKey(k) {
  if (k === '⌫') kioskState.digits = kioskState.digits.slice(0, -1);
  else if (k === '✓') { if (kioskState.digits.length === 4) return kioskFind(); }
  else if (kioskState.digits.length < 4) kioskState.digits += k;
  renderKioskKeypad();
  if (kioskState.digits.length === 4) kioskFind();
}
async function kioskFind() {
  try {
    const list = await window.Api.kioskCandidates(kioskState.digits);
    if (!list.length) { showResult(false, 'नंबर नहीं मिला', 'Not found', [bi('इस साइट पर इस नंबर का कोई कर्मचारी नहीं', 'No worker at this site with that number')], renderKiosk); return; }
    speak('अपनी फोटो पर टैप करें', 'Tap your photo');
    renderShell(`
      <div class="card center-card kiosk">
        <h3>${bi('अपनी फोटो पर टैप करें', 'Tap your photo')}</h3>
        <div class="tile-grid">${list.map(c => `
          <button class="tile" ${c.next === 'done' ? 'disabled' : ''} onclick="kioskPunch('${c.id}', '${c.next}')">
            ${c.photo ? `<img src="${imgSrc(c.photo)}" alt="" class="avatar" style="width:90px;height:90px" />` : `<span class="tile-icon">🙂</span>`}
            <span class="tile-hi">${esc(c.firstName)}</span>
            <span class="tile-en">${c.next === 'in' ? 'Punch in' : c.next === 'out' ? 'Punch out' : 'Day complete'}</span>
          </button>`).join('')}</div>
        <button class="btn secondary block" onclick="renderKiosk()">${t('back')}</button>
      </div>`);
    kioskArmIdle();
  } catch (e) { if (e.status === 401) { clearSessionData(); location.hash = '#/'; render(); } toast(e.message, 'error'); renderKiosk(); }
}
let kioskBusy = false;
async function kioskPunch(workerId, next) {
  if (kioskBusy) return; // a double tap on a tile started two camera sessions
  kioskBusy = true;
  clearTimeout(kioskIdleTimer);
  try {
    const selfie = await scanFaceForPunch();
    if (!selfie.ok) { if (!selfie.cancelled) toast(selfie.error, 'error'); return renderKiosk(); }
    await sendKioskPunch({ workerId, type: next, selfieDataUrl: await shrinkDataUrl(selfie.dataUrl, 960, 0.8), livenessFrameDataUrl: selfie.livenessFrameDataUrl || undefined });
  } catch (e) {
    toast(e.message, 'error');
    renderKiosk();
  } finally { kioskBusy = false; }
}

async function sendKioskPunch(punch) {
  renderShell(`<div class="card center-card">${spinnerRow(bi('चेहरा मिलाया जा रहा है…', 'Checking face…'))}</div>`);
  try {
    const r = await window.Api.kioskPunch(punch);
    const el = showResult(true, r.type === 'in' ? 'पंच इन हो गया' : 'पंच आउट हो गया', r.type === 'in' ? 'Punched in' : 'Punched out', [esc(r.worker), `${bi('समय', 'Time')}: <b>${fmtTime(r.ts)}</b>`], renderKiosk);
    setTimeout(() => { if (el.isConnected) el.querySelector('.result-close').onclick(); }, 6000); // next person
  } catch (e) {
    if (e.status === 0 || e.status === 502 || e.status === 504) {
      renderShell(`<div class="card center-card">
        <h3>${bi('पंच की पुष्टि नहीं मिली', 'Punch confirmation unavailable')}</h3>
        <p>${bi('नेटवर्क आने पर वही पंच दोबारा भेजें।', 'Reconnect, then retry the same punch.')}</p>
        <button class="btn primary block" id="retryKioskPunch">${bi('वही पंच दोबारा भेजें', 'Retry same punch')}</button>
        <button class="btn secondary block" id="cancelKioskRetry">${t('back')}</button>
      </div>`);
      document.getElementById('retryKioskPunch').onclick = async () => {
        if (kioskBusy) return;
        kioskBusy = true;
        try { await sendKioskPunch(punch); } finally { kioskBusy = false; }
      };
      document.getElementById('cancelKioskRetry').onclick = renderKiosk;
      return;
    }
    const d = e.data || {};
    const [hi, en] = BLOCK_REASON[d.reason] || ['पंच नहीं हुआ', 'Punch not saved'];
    // Second line tells the guard what to do, not just what failed.
    const el = showResult(false, hi, en, [esc(e.message), bi('दोबारा कोशिश करें या गार्ड/टीम लीड को बताएँ', 'Try again, or tell the guard / Team Lead')], renderKiosk);
    setTimeout(() => { if (el.isConnected) el.querySelector('.result-close').onclick(); }, 8000);
  }
}
// Kiosk housekeeping: the candidate screen must not sit showing the previous person's
// photos, and the tablet must never sleep or need relaunching after a reboot.
let kioskIdleTimer = null;
function kioskArmIdle() {
  clearTimeout(kioskIdleTimer);
  kioskIdleTimer = setTimeout(() => { if (location.hash === '#/kiosk' && !document.querySelector('.scan-overlay')) renderKiosk(); }, 30000);
}
function kioskNative(on) {
  const n = window.TSGNative || {};
  try { if (n.setKeepAwake) n.setKeepAwake(on); } catch (e) { /* older native bundle */ }
  try {
    if (!n.setKioskMode) return;
    Promise.resolve(n.setKioskMode(on)).then(r => {
      // Once per pairing: make the app the tablet's home screen, so a reboot, a Home
      // press or a crash all come back to the punch screen (OEMs often drop the
      // BOOT_COMPLETED broadcast, so the home-app route is the dependable one).
      if (on && r && r.ok && r.isHomeApp === false && n.requestHomeLauncher && !localStorage.getItem('tsg_kiosk_home_asked')) {
        localStorage.setItem('tsg_kiosk_home_asked', '1');
        toast(biText('अगली स्क्रीन पर "TSG Workforce" चुनें → हमेशा (Always)', 'On the next screen choose "TSG Workforce" → Always'), 'info');
        setTimeout(() => n.requestHomeLauncher(), 1500);
      }
      if (!on) localStorage.removeItem('tsg_kiosk_home_asked');
    }).catch(() => {});
  } catch (e) { /* older native bundle */ }
}

// Admin: set up gate tablets (kiosks.manage).
function renderHrKiosks() {
  const s = requireHr(); if (!s) return;
  withLoading(() => Promise.all([window.Api.listKiosks(), window.Api.listLocations()]), ([kiosks, locations]) => {
    renderShell(`
      <div class="card">
        <h3>Gate tablets</h3>
        <p class="muted small">A tablet at the gate lets workers without a phone punch with their face (R20). Pair it with the code shown here; the code works once, for 24 hours.</p>
        ${window._newKioskCode ? `<div class="gps-status ok">Pairing code for <b>${esc(window._newKioskCode.name)}</b>: <b style="font-size:24px;letter-spacing:4px">${window._newKioskCode.code}</b><br/><span class="small">On the tablet: open the app → Gate tablet (kiosk) → enter this code.</span></div>` : ''}
        <table class="tbl">${kiosks.map(k => `<tr><td>${esc(k.name)}<br/><span class="muted small">${esc(k.location_name || '')}</span></td>
          <td>${k.status === 'active' ? (k.paired_at ? '<span class="badge badge-ok">Paired</span>' : '<span class="badge badge-warn">Waiting for pairing</span>') : '<span class="badge badge-neutral">Retired</span>'}</td>
          <td><button class="btn secondary small" onclick="kioskNewCode('${k.id}', '${esc(k.name)}')">New code</button>
          ${k.status === 'active' ? `<button class="btn danger small" onclick="kioskRetire('${k.id}')">Retire</button>` : ''}</td></tr>`).join('')}</table>
        <details><summary class="link-btn">Add gate tablet</summary>
          <label>Name</label><input id="nk_name" class="input" placeholder="e.g. Main gate" />
          <label>${t('location')}</label><select id="nk_loc" class="input">${locations.map(l => `<option value="${l.id}">${esc(l.name)}</option>`).join('')}</select>
          <button class="btn primary small" onclick="kioskCreate()">Create and get pairing code</button>
        </details>
      </div>`);
  });
}
async function kioskCreate() {
  try { const r = await window.Api.createKiosk({ name: fieldVal('nk_name').trim(), locationId: fieldVal('nk_loc') }); window._newKioskCode = { name: r.name, code: r.pairingCode }; renderHrKiosks(); }
  catch (e) { toast(e.message, 'error'); }
}
async function kioskNewCode(id, name) {
  if (!(await askConfirm('Issue a new pairing code?', `${name ? name + ': ' : ''}the tablet paired now stops working until it is paired again with the new code.`, { confirmLabel: 'New code' }))) return;
  try { const r = await window.Api.kioskNewCode(id); window._newKioskCode = { name, code: r.pairingCode }; renderHrKiosks(); } catch (e) { toast(e.message, 'error'); }
}
async function kioskRetire(id) {
  if (!(await askConfirm('Retire this gate tablet?', 'It stops working immediately. Workers at that gate punch on their phones until a new tablet is paired.', { danger: true, confirmLabel: 'Retire' }))) return;
  try { await window.Api.setKioskStatus(id, 'retired'); renderHrKiosks(); } catch (e) { toast(e.message, 'error'); }
}

// ---------------- Team Lead: register a worker on the Team Lead's phone (BRD design rule 8) ----------------
// The worker's own OTP (sent to their mobile) unlocks a short-lived "assisted" worker
// session; this phone then runs the normal registration wizard for them. HR's own
// session is set aside and restored when the registration is submitted or HR exits.
const ASSIST_BACKUP_KEY = 'tsg_assist_hr_session';
function isAssisted() { const s = getSession(); return !!(s && s.assisted); }

function renderHrAssistPunch() {
  const session = requireHr(); if (!session) return;
  withLoading(() => window.Api.assistedPunchRoster(), roster => {
    if (location.hash !== '#/hr/assist-punch' || getSession()?.token !== session.token) return;
    renderShell(`
      <div class="card">
        <h3>${bi('कर्मी का पंच इन', 'Assist punch-in')}</h3>
        <p class="muted small">${bi('साइट पर मौजूद कर्मी का लाइव फोटो लें।', 'Take a live photo of the worker at the work site.')}</p>
        <label for="assistPunchSearch">${bi('कर्मी खोजें', 'Find a worker')}</label>
        <input type="search" class="input" id="assistPunchSearch" placeholder="${biText('नाम या मोबाइल के आखिरी 4 अंक', 'Name, mobile last 4, vendor or site')}" />
      </div>
      <div class="card" id="assistPunchRoster"></div>
    `);
    const search = document.getElementById('assistPunchSearch');
    const list = document.getElementById('assistPunchRoster');
    const time = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
    function showWorkers() {
      const query = search.value.trim().toLowerCase();
      const rows = roster.filter(w => [w.name, w.mobile_last4, w.vendor, w.site].some(value => (value || '').toLowerCase().includes(query)));
      list.innerHTML = rows.map((w, index) => {
        const detail = [w.site, w.vendor, w.mobile_last4 && `••${w.mobile_last4}`].filter(Boolean).join(' · ');
        const reason = w.punched_in_at ? biText('पंच इन हो चुका है', `Punched in at ${time.format(w.punched_in_at)} IST`) :
          !w.site ? biText('साइट चुननी होगी', 'Site assignment needed') : !w.face_ready ? biText('सत्यापित फोटो चाहिए', 'Verified photo needed') : '';
        return `<div class="item">
          <b>${esc(w.name || 'Worker')}</b><div class="muted small">${esc(detail)}</div>
          ${reason ? `<span class="badge badge-neutral">${esc(reason)}</span>` : `<button type="button" class="btn secondary small" data-punch-worker="${index}" aria-label="Punch in ${esc(w.name || 'worker')}">${bi('पंच इन', 'Punch in')}</button>`}
        </div>`;
      }).join('') || emptyState(biText('कोई कर्मी नहीं मिला', 'No matching approved workers'), 'user');
      list.querySelectorAll('[data-punch-worker]').forEach(button => {
        button.onclick = () => submitHrAssistPunch(rows[Number(button.dataset.punchWorker)], button, session.token);
      });
    }
    search.oninput = showWorkers;
    showWorkers();
  });
}

let hrAssistPunchBusy = false;
async function submitHrAssistPunch(worker, button, token) {
  if (!hasPerm('punches.assist_in') || hrAssistPunchBusy) return;
  const camera = window.TSGNative;
  const stillHere = () => location.hash === '#/hr/assist-punch' && getSession()?.token === token;
  if (!camera?.takeSelfie || !camera?.getPosition) return toast('Camera or location unavailable', 'error');
  hrAssistPunchBusy = true;
  button.disabled = true;
  const idleLabel = button.innerHTML;
  try {
    const photo = await camera.takeSelfie('REAR');
    if (!stillHere()) return;
    if (photo.cancelled) return;
    if (!photo.ok) return toast(photo.error, 'error');
    button.textContent = t('checkingLocation');
    const pos = await camera.getPosition();
    if (!stillHere()) return;
    if (!pos.ok) return toast(pos.error, 'error');
    const selfieDataUrl = await shrinkDataUrl(photo.dataUrl, 960, 0.8);
    if (!stillHere()) return;
    button.textContent = biText('पंच सेव हो रहा है…', 'Saving punch…');
    const result = await window.Api.assistedPunchIn({ workerId: worker.id, lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy, selfieDataUrl });
    clearWithLoadingCache();
    if (stillHere()) showResult(true, 'पंच इन हो गया', 'Punch-in saved', [esc(worker.name), esc(result.location)], renderHrAssistPunch);
  } catch (e) {
    if (e.status === 401) return sessionEnded(e.message);
    if (stillHere()) showResult(false, 'पंच इन नहीं हुआ', 'Punch-in could not be saved', [esc(e.message)], renderHrAssistPunch);
  } finally {
    hrAssistPunchBusy = false;
    button.disabled = false;
    button.innerHTML = idleLabel;
  }
}

function renderHrAssist() {
  const s = requireHr(); if (!s) return;
  renderShell(`
    <div class="card center-card">
      <h3>Register a worker</h3>
      <p class="muted small">The worker must be with you. An OTP goes to <b>the worker's</b> mobile - they read it out to you. Then fill the registration with them, including a live photo of their face.</p>
      <label>${t('mobileNumber')} (worker's)</label>
      <input id="as_mobile" class="input" maxlength="10" inputmode="numeric" placeholder="98xxxxxxxx" />
      <button class="btn primary block" onclick="assistRequestOtp()">${t('sendOtp')}</button>
      <div id="as_otp"></div>
    </div>`);
}
async function assistRequestOtp(channel) {
  const mobile = fieldVal('as_mobile').trim();
  if (!/^\d{10}$/.test(mobile)) { toast(t('invalidMobile'), 'error'); return; }
  try {
    const r = await window.Api.assistOtpRequest(mobile, channel);
    window._assistMobile = mobile;
    // Mirrors workerRequestOtp: while SKIP_WORKER_OTP=1 is set (no WhatsApp/SMS gateway
    // yet), the server echoes the code back (devOtp) instead of delivering it - skip
    // straight to verifying with that code so Team Leads never see an OTP step at all.
    if (r.devOtp) return assistVerifyOtp(r.devOtp);
    document.getElementById('as_otp').innerHTML = `
      ${otpSentLine(r, mobile, "assistRequestOtp('sms')")}
      <label>OTP from the worker's phone</label>
      <input id="as_code" class="input" maxlength="6" inputmode="numeric" />
      <button class="btn primary block" onclick="assistVerifyOtp()">${t('verify')}</button>`;
  } catch (e) { toast(e.message, 'error'); }
}
async function assistVerifyOtp(otpOverride) {
  try {
    const r = await window.Api.assistOtpVerify(window._assistMobile, otpOverride || fieldVal('as_code').trim());
    const hr = getSession();
    localStorage.setItem(ASSIST_BACKUP_KEY, JSON.stringify(hr));
    setSessionData({ token: r.token, role: 'worker', mobile: r.worker.mobile, workerId: r.worker.id, assisted: true, assistedBy: hr.name });
    regState = { step: 1 };
    location.hash = '#/w/register'; render();
  } catch (e) { toast(e.message, 'error'); }
}
// ---- Add worker directly (team lead creates the login; worker only logs in and
// clears KYC themselves — see rbac.js workers.create_direct) ----
function renderHrAddWorker() {
  const s = requireHr(); if (!s) return;
  withLoading(
    () => Promise.all([window.Api.listVendors(), window.Api.listJobs(), s.role === 'central_hr' ? window.Api.listLocations() : Promise.resolve(null)]),
    ([vendors, jobs, locations]) => {
      const opt = (x) => `<option value="${x.id}">${esc(x.name)}</option>`;
      renderShell(`
        <div class="card">
          <h3>${bi('वर्कर जोड़ें', 'Add worker')}</h3>
          <p class="muted small">${bi('यहाँ भरी जानकारी से वर्कर का लॉगिन बन जाता है। वर्कर खुद अपने मोबाइल नंबर और OTP से लॉगिन करके आधार/पैन पूरा करेगा - उसके बाद ही पंच-इन शुरू होगा।', "This creates the worker's login. They log in themselves with their mobile number and OTP, then complete Aadhaar/PAN - only after that can they punch in.")}</p>
          <label>${t('name')}</label><input id="aw_name" class="input" />
          <label>${t('mobileNumber')}</label><input id="aw_mobile" class="input" maxlength="10" inputmode="numeric" placeholder="98xxxxxxxx" />
          <label>${t('designation')}</label>
          <select id="aw_job" class="input"><option value="">${biText('- चुनें -', '- Select -')}</option>${jobs.map(opt).join('')}</select>
          <label>${t('vendor')}</label>
          <select id="aw_vendor" class="input"><option value="">${biText('- चुनें -', '- Select -')}</option>${vendors.map(opt).join('')}</select>
          ${locations ? `
          <label>${t('location')}</label>
          <select id="aw_location" class="input"><option value="">${biText('- चुनें -', '- Select -')}</option>${locations.map(opt).join('')}</select>` :
          `<p class="muted small">${bi('साइट अपने आप आपकी लोकेशन पर सेट होगी।', 'Site is set to your own location automatically.')}</p>`}
          <button class="btn primary block" onclick="hrAddWorkerSubmit()">${bi('वर्कर जोड़ें', 'Add worker')}</button>
        </div>`);
    });
}
async function hrAddWorkerSubmit() {
  const name = fieldVal('aw_name').trim();
  const mobile = fieldVal('aw_mobile').trim();
  if (!name) { toast(biText('नाम ज़रूरी है', 'Name is required'), 'error'); return; }
  if (!/^\d{10}$/.test(mobile)) { toast(t('invalidMobile'), 'error'); return; }
  try {
    const w = await window.Api.createWorkerDirect({
      name, mobile,
      jobId: fieldVal('aw_job') || null,
      vendorId: fieldVal('aw_vendor') || null,
      locationId: fieldVal('aw_location') || null,
    });
    toast(biText(`${w.name} जुड़ गए - अब वे लॉगिन कर सकते हैं`, `${w.name} added - they can now log in`), 'success');
    renderHrAddWorker();
  } catch (e) { toast(e.message, 'error'); }
}

async function endAssistedSession() {
  try { await window.Api.logout(); } catch (e) { /* ended or offline - the server idles it out */ }
  let hr = null;
  try { hr = JSON.parse(localStorage.getItem(ASSIST_BACKUP_KEY) || 'null'); } catch (e) { /* corrupt */ }
  localStorage.removeItem(ASSIST_BACKUP_KEY);
  regState = { step: 1 };
  if (hr) { setSessionData(hr); location.hash = '#/hr/assist'; } else { clearSessionData(); location.hash = '#/'; }
  render();
}

// ---------------- R16: vendor bill check + month-end lock ----------------
// System days (computed by the server from punches + approved corrections) against what
// each vendor invoiced; any gap is highlighted. Finance enters invoice days once Central
// HR has locked the month.
function lastMonthStr() { const [y, m] = todayStr(Date.now()).split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; }
const BILL_STATUS = {
  overbilled: ['badge-bad', 'Overbilled'], underbilled: ['badge-warn', 'Underbilled'],
  match: ['badge-ok', 'Matches'], no_invoice: ['badge-neutral', 'No invoice yet'],
};
function renderHrBilling() {
  const s = requireHr(); if (!s) return;
  const month = window._billMonth || lastMonthStr();
  withLoading(() => window.Api.vendorBill(month), (data) => {
    const canEdit = hasPerm('billing.write') && data.locked;
    renderShell(`
      <div class="card">
        <h3>Vendor bill check</h3>
        <p class="muted small">Vendors are paid only on system days. Gap = invoice days − system days.</p>
        <input type="month" class="input" value="${month}" max="${todayStr(Date.now()).slice(0, 7)}" onchange="window._billMonth=this.value;renderHrBilling()" />
        <div class="gps-status ${data.locked ? 'ok' : 'warn'}" style="margin:8px 0">
          ${data.locked ? `🔒 Attendance locked by ${esc(data.lock.locked_by)} on ${new Date(data.lock.locked_at).toLocaleDateString()}` : '🔓 Attendance not locked yet - Central HR locks the month, then invoices are entered'}
          ${hasPerm('attendance.lock') ? (data.locked
            ? `<button class="btn secondary small" style="margin-top:6px" onclick="billUnlock('${month}')">Unlock</button>`
            : `<button class="btn primary small" style="margin-top:6px" onclick="billLock('${month}')">Lock ${month}</button>`) : ''}
        </div>
        ${data.rows.length === 0 ? emptyState(`No attendance recorded for ${month} - nothing to bill yet.`, 'ledger') : `
        <table class="tbl">
          <thead><tr><th>${t('vendor')}</th><th>Workers</th><th>System days</th><th>Invoice days</th><th>Gap</th><th></th></tr></thead>
          <tbody>${data.rows.map(r => `<tr>
            <td><a href="javascript:void(0)" onclick="billDetail('${r.vendorId}','${esc(r.vendorName)}')">${esc(r.vendorName)}</a></td>
            <td>${r.workers}</td>
            <td><b>${r.systemDays}</b></td>
            <td>${canEdit
              ? `<input id="inv_${r.vendorId}" class="input" type="number" step="0.5" min="0" style="width:80px;margin:0" value="${r.invoiceDays ?? ''}" />
                 <button class="btn secondary small" onclick="billSaveInvoice('${r.vendorId}','${month}')">${t('save')}</button>`
              : (r.invoiceDays ?? '-')}</td>
            <td>${r.gap == null ? '' : `<b style="color:${r.gap > 0 ? 'var(--bad, #b91c1c)' : r.gap < 0 ? 'var(--warn, #b45309)' : 'inherit'}">${r.gap > 0 ? '+' : ''}${r.gap}</b>`}</td>
            <td><span class="badge ${BILL_STATUS[r.status][0]}">${BILL_STATUS[r.status][1]}</span></td>
          </tr>`).join('')}</tbody>
        </table>
        <button class="btn secondary small" style="margin-top:8px" onclick="billDownload('${month}')">Download (Excel CSV)</button>`}
        <div id="billDetail"></div>
      </div>
    `);
  });
}
async function billLock(month) {
  if (!(await askConfirm(`Lock attendance for ${month}?`, 'No more corrections can be made for this month. Finance can then enter vendor invoices.', { confirmLabel: 'Lock month' }))) return;
  try { await window.Api.lockMonth(month); toast('Month locked', 'success'); renderHrBilling(); } catch (e) { toast(e.message, 'error'); }
}
async function billUnlock(month) {
  const reason = await askReason(`Unlock ${month}?`, 'Unlocking reopens corrections for a month vendors may already have been billed on. This is audited.', { danger: true, confirmLabel: 'Unlock', typed: month }); if (!reason) return;
  try { await window.Api.unlockMonth(month, reason); toast('Month unlocked', 'success'); renderHrBilling(); } catch (e) { toast(e.message, 'error'); }
}
async function billSaveInvoice(vendorId, month) {
  const v = document.getElementById('inv_' + vendorId).value;
  if (v === '') { toast('Enter the invoice days', 'error'); return; }
  try { await window.Api.saveVendorInvoice({ vendorId, month, invoiceDays: Number(v) }); toast('Invoice days saved', 'success'); renderHrBilling(); }
  catch (e) { toast(e.message, 'error'); }
}
async function billDetail(vendorId, vendorName) {
  const month = window._billMonth || lastMonthStr();
  const el = document.getElementById('billDetail');
  el.innerHTML = spinnerRow('Loading…');
  try {
    const d = await window.Api.vendorBillWorkers(vendorId, month);
    el.innerHTML = `<h3 style="margin-top:16px">${esc(vendorName)} - day-wise</h3>
      <table class="tbl"><thead><tr><th>${t('worker')}</th><th>Days</th><th>Dates</th></tr></thead>
      <tbody>${d.rows.map(r => `<tr><td>${esc(r.name)}</td><td>${r.days}</td><td class="small wrap">${esc(r.dates)}</td></tr>`).join('')}</tbody></table>`;
    labelTables(el);
  } catch (e) { el.innerHTML = errorState(e.message); }
}
async function billDownload(month) {
  try { await window.Api.downloadCsv('/api/reports/vendor-bill?format=csv&month=' + month, `vendor-bill-check-${month}.csv`); }
  catch (e) { toast(e.message, 'error'); }
}

// ---------------- R15: automatic emails (Central HR sets them once) ----------------
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// ---- AI assistant - ask attendance questions in plain language (see
// src/services/aiAssistant.js: answers are always grounded in real, scoped data, the
// model never writes SQL or invents a number). ----
let hrAskHistory = [];
let hrAskBusy = false;
const HR_ASK_EXAMPLES = ['Aaj kitne workers present hain?', 'How many blocked punches this week?', 'Vinay ki attendance kaisi hai?', 'Which location has the most absences this month?'];

function renderHrAsk() {
  const s = requireHr(); if (!s) return;
  renderShell(`
    <div class="card">
      <h3><span class="icon-inline" style="width:20px;height:20px;margin-right:6px">${icon('sparkle')}</span>Ask AI</h3>
      <p class="muted small">Attendance ke baare mein kuch bhi poocho - Hindi, English, dono. Answer hamesha real data se aata hai.</p>
      ${hrAskHistory.length === 0 ? `<div class="filter-row" style="display:flex;flex-wrap:wrap;gap:8px">${HR_ASK_EXAMPLES.map(q => `<button class="btn secondary small" onclick="hrAskQuick('${esc(q).replace(/'/g, "\\'")}')">${esc(q)}</button>`).join('')}</div>` : ''}
    </div>
    ${hrAskHistory.map((h, i) => `
      <div class="card">
        <p style="font-weight:700">${esc(h.question)}</p>
        ${h.error ? `<p class="muted small" style="color:var(--bad)">${esc(h.error)}</p>` : h.answer ? `<p>${esc(h.answer)}</p>` : `<div class="spinner-row"><div class="spinner"></div><span>Soch raha hoon…</span></div>`}
      </div>`).reverse().join('')}
    <div class="card" style="position:sticky;bottom:calc(76px + env(safe-area-inset-bottom, 0px))">
      <div class="filter-row" style="display:flex;gap:8px">
        <input id="hrAskInput" class="input" style="margin:0;flex:1" placeholder="Apna sawal yahan likho…" ${hrAskBusy ? 'disabled' : ''} onkeydown="if(event.key==='Enter')hrAskSubmit()" />
        <button class="btn primary" ${hrAskBusy ? 'disabled' : ''} onclick="hrAskSubmit()">Ask</button>
      </div>
    </div>`);
  const inp = document.getElementById('hrAskInput');
  if (inp) inp.focus();
}
function hrAskQuick(q) {
  document.getElementById('hrAskInput').value = q;
  hrAskSubmit();
}
async function hrAskSubmit() {
  const inp = document.getElementById('hrAskInput');
  const question = (inp.value || '').trim();
  if (!question || hrAskBusy) return;
  hrAskBusy = true;
  const priorTurns = hrAskHistory.filter(h => h.answer).slice(-3);
  const entry = { question };
  hrAskHistory.push(entry);
  renderHrAsk();
  try {
    const r = await window.Api.askAssistant(question, priorTurns);
    entry.answer = r.answer;
  } catch (e) {
    entry.error = e.message;
  }
  hrAskBusy = false;
  renderHrAsk();
}

function renderHrEmails() {
  const s = requireHr(); if (!s) return;
  withLoading(() => window.Api.emailReports(), (data) => {
    window._emailReports = data.reports;
    renderShell(`
      <div class="card">
        <h3>Automatic emails</h3>
        <p class="muted small">Each email includes an Excel file. Times are IST.</p>
        ${!data.delivery.email ? `<div class="gps-status warn">Email sending isn't set up yet (no SMTP in the server's .env) - reports are built and logged but not delivered.</div>` : ''}
        ${!data.delivery.whatsapp ? `<p class="muted small">WhatsApp copy of the manager's email: not set up (WATI).</p>` : ''}
      </div>
      ${data.reports.map(r => `
        <div class="card">
          <h3>${esc(r.title)} ${r.enabled ? '<span class="badge badge-ok">On</span>' : '<span class="badge badge-neutral">Off</span>'}</h3>
          <p class="muted small">${esc(r.shows)} · To: ${esc(r.to)}</p>
          <div class="filter-row">
            <div><label>Time</label><input id="et_${r.key}" type="time" class="input" value="${r.time}" /></div>
            ${r.schedule === 'weekly' ? `<div><label>Day</label><select id="ew_${r.key}" class="input">${WEEKDAYS.map((d, i) => `<option value="${i}" ${r.weekday === i ? 'selected' : ''}>${d}</option>`).join('')}</select></div>`
              : `<div><label>When</label><div class="input" style="background:none;border:none">${r.schedule === 'monthly' ? '1st of the month' : 'Every day'}</div></div>`}
          </div>
          <label>Extra receivers (comma-separated emails)</label>
          <input id="ex_${r.key}" class="input" value="${esc(r.extraRecipients.join(', '))}" />
          <label class="consent-row"><input type="checkbox" id="en_${r.key}" ${r.enabled ? 'checked' : ''} /><span>Send automatically</span></label>
          <div class="wizard-actions">
            <button class="btn secondary small" onclick="sendEmailNow('${r.key}')">Send now</button>
            <button class="btn primary small" onclick="saveEmailSetting('${r.key}')">${t('save')}</button>
          </div>
        </div>`).join('')}
      <div class="card">
        <h3>Recent sends</h3>
        ${data.runs.length === 0 ? `<p class="muted small">Nothing sent yet.</p>` : `<table class="tbl"><tbody>${data.runs.slice(0, 15).map(x => `<tr><td class="small">${new Date(x.ran_at).toLocaleString()}</td><td>${esc((data.reports.find(r => r.key === x.report) || {}).title || x.report)}</td><td class="small">${esc(x.trigger)}</td><td class="small">${esc(x.note || '')}</td></tr>`).join('')}</tbody></table>`}
      </div>`);
  });
}
async function saveEmailSetting(key) {
  const wd = document.getElementById('ew_' + key);
  const body = {
    time: fieldVal('et_' + key), enabled: document.getElementById('en_' + key).checked,
    extraRecipients: fieldVal('ex_' + key).split(',').map(x => x.trim()).filter(Boolean),
    ...(wd ? { weekday: Number(wd.value) } : {}),
  };
  try { await window.Api.updateEmailReport(key, body); toast('Saved', 'success'); renderHrEmails(); } catch (e) { toast(e.message, 'error'); }
}
async function sendEmailNow(key) {
  try { const r = await window.Api.sendEmailReportNow(key); toast(r.note, r.sent === r.messages ? 'success' : 'info'); renderHrEmails(); }
  catch (e) { toast(e.message, 'error'); }
}

// ---------------- System Admin: admin-portal users ----------------
// Create users with a role and, for location/vendor-scoped roles, the site or vendor
// they can see. Which roles need which scope comes from the server (/admin-users/roles).

let editingUser = null; // null = not editing; {} = new user; {...row} = editing that user
function renderHrUsers() {
  const s = requireHr(); if (!s) return;
  withLoading(
    () => Promise.all([window.Api.listAdminUsers(), window.Api.listAdminRoles(), window.Api.listLocations(), window.Api.listVendors()]),
    ([users, roles, locations, vendors]) => {
      window._adminRoles = roles;
      const locName = Object.fromEntries(locations.map(l => [l.id, l.name]));
      const vendorName = Object.fromEntries(vendors.map(v => [v.id, v.name]));
      const scopeText = (u) => u.location_id ? locName[u.location_id] || '?' : u.vendor_id ? vendorName[u.vendor_id] || '?' : '';
      renderShell(`
        <div class="card">
          <h3>Users</h3>
          <table class="tbl">
            <thead><tr><th>${t('name')}</th><th>Role</th><th>Site / vendor</th><th>${t('status')}</th><th></th></tr></thead>
            <tbody>${users.map(u => `<tr>
              <td>${esc(u.name)}<br/><span class="muted small">${esc(u.email)}</span></td>
              <td>${esc(ROLE_LABELS[u.role] || u.role)}</td>
              <td>${esc(scopeText(u))}</td>
              <td>${u.status === 'active' ? '<span class="badge badge-ok">Active</span>' : '<span class="badge badge-bad">Inactive</span>'}</td>
              <td><button class="btn secondary small" onclick="startEditUser('${u.id}')">Edit</button></td>
            </tr>`).join('')}</tbody>
          </table>
          <button class="btn primary" onclick="startEditUser(null)">Add user</button>
        </div>
        <div class="card"><h3>Database backups</h3><p class="muted small">Taken automatically every night (BRD: backed up daily).</p><div id="backupList">${spinnerRow('Loading…')}</div>
          <button class="btn secondary small" onclick="backupNow()">Back up now</button></div>
      `);
      window._adminUsers = users;
      window._adminLocations = locations;
      window._adminVendors = vendors;
      loadBackups();
    }
  );
}
// Edit/Add user opens as a popup over the list (rather than expanding the page inline) -
// a form this long pushed the Save button under the keyboard/bottom-nav when it lived
// on the page itself.
function openUserModal() {
  const back = document.createElement('div');
  back.className = 'dialog-backdrop';
  back.id = 'userModalBackdrop';
  back.innerHTML = `<div class="dialog">${renderUserForm(window._adminRoles || [], window._adminLocations || [], window._adminVendors || [])}</div>`;
  back.addEventListener('click', (e) => { if (e.target === back) closeUserModal(); });
  document.body.appendChild(back);
  syncUserScopeFields();
}
function closeUserModal() {
  const back = document.getElementById('userModalBackdrop');
  if (back) back.remove();
  editingUser = null;
}
function refreshUserModal() {
  const back = document.getElementById('userModalBackdrop');
  if (!back) return;
  back.querySelector('.dialog').innerHTML = renderUserForm(window._adminRoles || [], window._adminLocations || [], window._adminVendors || []);
  syncUserScopeFields();
}
async function loadBackups() {
  const el = document.getElementById('backupList'); if (!el) return;
  try {
    const r = await window.Api.listBackups();
    el.innerHTML = r.backups.length ? `<p class="small">Last: <b>${new Date(r.backups[0].at).toLocaleString()}</b> (${Math.round(r.backups[0].bytes / 1024)} KB) · ${r.backups.length} kept in <code>${esc(r.dir)}</code></p>` : '<p class="small">No backup yet.</p>';
  } catch (e) { el.innerHTML = esc(e.message); }
}
async function backupNow() {
  try { const r = await window.Api.backupNow(); toast('Backup saved: ' + r.file, 'success'); loadBackups(); } catch (e) { toast(e.message, 'error'); }
}
function startEditUser(id) {
  editingUser = id ? { ...(window._adminUsers || []).find(u => u.id === id) } : {};
  openUserModal();
}
function renderUserForm(roles, locations, vendors) {
  const u = editingUser, isNew = !u.id;
  return `
    <div class="worker-summary">
      <h3>${isNew ? 'Add user' : 'Edit: ' + esc(u.email)}</h3>
      <label>${t('name')}</label><input id="au_name" class="input" value="${esc(u.name || '')}" />
      ${isNew ? `<label>Email</label><input id="au_email" class="input" placeholder="name@thesachdevgroup.com" />` : ''}
      <label>Mobile</label><input id="au_phone" class="input" maxlength="10" inputmode="numeric" value="${esc(u.phone || '')}" />
      <label>Role</label>
      <select id="au_role" class="input" onchange="syncUserScopeFields()">${roles.map(r => `<option value="${r.id}" ${u.role === r.id ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}</select>
      <div id="au_loc_wrap"><label>${t('location')}</label>
        <select id="au_location" class="input"><option value="">-</option>${locations.map(l => `<option value="${l.id}" ${u.location_id === l.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></div>
      <div id="au_vendor_wrap"><label>${t('vendor')}</label>
        <select id="au_vendor" class="input"><option value="">-</option>${vendors.map(v => `<option value="${v.id}" ${u.vendor_id === v.id ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></div>
      <p class="muted small" id="au_scope_hint"></p>
      ${isNew ? `
        <label>Temporary password <span class="muted">(they must change it at first login)</span></label>
        <div class="pw-wrap">
          <input id="au_password" class="input" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="At least 8 characters, letters + numbers" value="${esc(u.tempPassword || '')}" />
          <button type="button" class="pw-eye" title="Suggest one" onclick="suggestUserPassword()">${icon('sparkle')}</button>
        </div>` : `
        <label>${t('status')}</label>
        <select id="au_status" class="input">
          <option value="active" ${u.status === 'active' ? 'selected' : ''}>Active</option>
          <option value="inactive" ${u.status === 'inactive' ? 'selected' : ''}>Inactive (cannot log in)</option>
        </select>
        ${u.tempPassword ? `
          <div class="pw-temp"><div><div class="small muted">New temporary password - share it with ${esc(u.name || u.email)}, they must change it at first login</div><code>${esc(u.tempPassword)}</code></div><button class="btn secondary small" onclick="copyText('${esc(u.tempPassword)}')">Copy</button></div>` : `
          <button class="btn secondary block" onclick="resetUserPassword('${u.id}')"><span class="nav-icon" style="vertical-align:-3px;margin-right:6px">${icon('key')}</span>Reset password${u.has_password === false ? ' (none set yet)' : ''}</button>`}`}
      <div class="wizard-actions">
        <button class="btn secondary" onclick="closeUserModal()">${t('cancel')}</button>
        <button class="btn primary" onclick="saveUser()">${t('save')}</button>
      </div>
    </div>
  `;
}
async function suggestUserPassword() {
  try { const r = await window.Api.suggestPassword(); const el = document.getElementById('au_password'); if (el) el.value = r.password; } catch (e) { toast(e.message, 'error'); }
}
async function resetUserPassword(id) {
  const u = (window._adminUsers || []).find(x => x.id === id) || {};
  if (!(await askConfirm(`Reset the password for ${u.email}?`, 'Their old password stops working immediately; you get a temporary one to pass on.', { confirmLabel: 'Reset password' }))) return;
  try {
    const r = await window.Api.resetAdminPassword(id);
    editingUser = { ...u, tempPassword: r.password };
    refreshUserModal();
    toast('Temporary password set', 'success');
  } catch (e) { toast(e.message, 'error'); }
}
function copyText(text) {
  (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast('Copied', 'success'), () => toast(text, 'info'));
}
// Show only the scope picker the selected role actually uses.
function syncUserScopeFields() {
  const roleEl = document.getElementById('au_role'); if (!roleEl) return;
  const role = (window._adminRoles || []).find(r => r.id === roleEl.value) || {};
  document.getElementById('au_loc_wrap').style.display = role.scope === 'location' ? '' : 'none';
  document.getElementById('au_vendor_wrap').style.display = role.scope === 'vendor' ? '' : 'none';
  const hints = {
    manager: 'Sees workers whose reporting manager email is this user\'s email.',
    all: 'Sees workers at every location.',
    none: 'No access to worker data - sets up vendors, locations and users.',
  };
  document.getElementById('au_scope_hint').textContent = hints[role.scope] || '';
}
async function saveUser() {
  const val = id => { const el = document.getElementById(id); return el ? el.value.trim() : undefined; };
  const body = { name: val('au_name'), role: val('au_role'), locationId: val('au_location') || null, vendorId: val('au_vendor') || null, phone: val('au_phone') || null };
  try {
    if (editingUser.id) {
      await window.Api.updateAdminUser(editingUser.id, { ...body, status: val('au_status') });
      closeUserModal();
      renderHrUsers();
    } else {
      const created = await window.Api.createAdminUser({ ...body, email: val('au_email'), password: val('au_password') });
      // Keep the modal open on the new user so the temporary password stays on screen to share.
      editingUser = { ...created, tempPassword: val('au_password') };
      refreshUserModal();
    }
    toast('User saved', 'success');
  } catch (e) { toast(e.message, 'error'); }
}

function renderHrAudit() {
  const s = requireHr(); if (!s) return;
  withLoading(() => window.Api.listAudit(), (rows) => {
    renderShell(`
      <div class="card">
        <h3>${t('hrAudit')}</h3>
        ${rows.length === 0 ? emptyState(t('noData'), 'ledger') : rows.map(a => `
          <div class="log-row">
            <div class="log-meta"><span class="badge badge-neutral">${esc(String(a.action).replace(/_/g, ' '))}</span><span class="muted small">${new Date(a.ts).toLocaleString()} · ${esc(a.user)}</span></div>
            ${a.detail ? `<div class="log-detail">${esc(a.detail)}</div>` : ''}
          </div>`).join('')}
      </div>
    `);
  });
}

function renderHrAccount() {
  const s = requireHr(); if (!s) return;
  const initials = (s.name || '?').trim().split(/\s+/).map(p => p[0]).slice(0, 2).join('').toUpperCase();
  renderShell(`
    <div class="card center-card">
      <div alt="" class="avatar" style="margin:0 auto 12px; width:64px; height:64px; font-size:22px">${esc(initials)}</div>
      <h3>${esc(s.name)}</h3>
      <p class="muted">${esc(s.email)}</p>
      <span class="badge badge-neutral">${esc(ROLE_LABELS[s.role] || s.role)}</span>
      <details class="pw-change" ${s.mustChangePassword ? 'open' : ''} style="margin:16px 0; text-align:left">
        <summary>${t('changePassword')}</summary>
        ${s.mustChangePassword ? `<p class="muted small">${biText('आपको अस्थायी पासवर्ड मिला है - आगे बढ़ने से पहले अपना पासवर्ड चुनें।', 'You were given a temporary password - choose your own before continuing.')}</p>` : ''}
        <label>${t('currentPassword')}</label><input id="cp_current" class="input" type="password" autocomplete="current-password" />
        <label>${t('newPassword')}</label><input id="cp_new" class="input" type="password" autocomplete="new-password" placeholder="${biText('कम से कम 8 अक्षर, अक्षर + अंक', 'At least 8 characters, letters + numbers')}" />
        <label>${t('newPasswordAgain')}</label><input id="cp_again" class="input" type="password" autocomplete="new-password" onkeydown="if(event.key==='Enter')hrChangePassword()" />
        <button class="btn primary block" onclick="hrChangePassword()">${t('changePassword')}</button>
      </details>
      <div style="margin:16px 0">
        <label>${t('language')}</label><br/>
        <div class="lang-toggle">
          <button class="lang-btn on-light ${currentLang==='en'?'active':''}" onclick="switchLang('en')">EN</button>
          <button class="lang-btn on-light ${currentLang==='hi'?'active':''}" onclick="switchLang('hi')">HI</button>
        </div>
      </div>
      <button class="link-btn small" onclick="location.hash='#/settings';render()">${t('serverSettings')}</button>
      <button class="btn danger block" style="margin-top:12px" onclick="location.hash='#/hr/logout-confirm';render()">${t('logout')}</button>
    </div>
  `);
}
function renderHrLogoutConfirm() {
  const s = requireHr(); if (!s) return;
  renderShell(`
    <div class="card center-card">
      <h3>${t('logoutConfirmTitle')}</h3>
      <p class="muted">${t('hrLogoutConfirmBody')}</p>
      <button class="btn danger block" onclick="doLogout()">${t('yesLogout')}</button>
      <button class="btn secondary block" onclick="history.back()">${t('noStay')}</button>
    </div>
  `);
}

// ---------------- Router ----------------

function render() {
  // Redirects update location.hash (so the URL/back-button stays correct) but never
  // rely on the resulting 'hashchange' event to trigger the actual re-render - on at
  // least one real device that event did not reliably fire after a programmatic hash
  // change, which left the screen permanently blank with no error at all. Falling
  // through to render the target screen directly, in the same call, fixes that.
  let hash = location.hash || '#/';
  if (hash !== '#/settings' && !getApiBase()) { location.hash = hash = '#/settings'; }
  const s = getSession();
  // Assisted registration only ever shows the registration wizard (never punching).
  if (s && s.assisted && hash !== '#/w/register') { location.hash = hash = '#/w/register'; }
  // A paired gate tablet only ever shows the kiosk screen (R20).
  if (s && s.role === 'kiosk' && hash !== '#/kiosk') { location.hash = hash = '#/kiosk'; }
  if (hash === '#/' || hash === '') {
    if (s && s.role === 'worker') { location.hash = hash = '#/w/home'; }
    else if (isAdminSession(s)) { location.hash = hash = adminHomeHash(); }
    else return renderSplash();
  }
  const routes = {
    '#/settings': renderSettings,
    '#/w/register': renderRegister,
    '#/w/pending': renderPending,
    '#/w/home': renderWorkerHome,
    '#/w/attendance': renderWorkerAttendance,
    '#/w/menu': renderWorkerMenu,
    '#/w/logout-confirm': renderLogoutConfirm,
    '#/hr/dashboard': renderHrDashboard,
    '#/hr/location-dashboard': renderLocationHeadDashboard,
    '#/hr/finance-dashboard': renderFinanceDashboard,
    '#/hr/approvals': renderHrApprovals,
    '#/hr/attendance': renderHrAttendance,
    '#/hr/regularisations': renderHrRegularisations,
    '#/hr/exceptions': renderHrExceptions,
    '#/hr/masters': renderHrMasters,
    '#/hr/audit': renderHrAudit,
    '#/hr/more': renderHrMore,
    '#/hr/timeguard': renderHrTimeGuard,
    '#/hr/ask': renderHrAsk,
    '#/hr/account': renderHrAccount,
    '#/hr/worker': renderHrWorkerDetail,
    '#/hr/users': renderHrUsers,
    '#/hr/workers': renderHrWorkers,
    '#/hr/billing': renderHrBilling,
    '#/hr/reports': renderHrReports,
    '#/hr/emails': renderHrEmails,
    '#/hr/kiosks': renderHrKiosks,
    '#/hr/requests': renderHrRequests,
    '#/kiosk': renderKiosk,
    '#/hr/assist': renderHrAssist,
    '#/hr/assist-punch': renderHrAssistPunch,
    '#/hr/add-worker': renderHrAddWorker,
    '#/hr/gate': renderHrGate,
    '#/hr/logout-confirm': renderHrLogoutConfirm,
  };
  // Reusing the same scroll container across navigations (see renderShell) means the
  // page no longer gets a fresh element at a 0 scroll position - without this, opening
  // a new screen could land mid-scroll wherever the previous one had been left.
  if (hash !== _lastRenderedHash) window.scrollTo(0, 0);
  _lastRenderedHash = hash;
  const fn = routes[hash];
  if (fn) fn(); else renderSplash();
}
let _lastRenderedHash = null;

window.addEventListener('hashchange', render);
// Don't rely solely on DOMContentLoaded firing after this listener attaches - on some
// WebViews the event can already have fired by the time this script (loaded after
// several others) finishes parsing, which left the screen permanently blank with no
// error. If the document is already ready, render immediately instead of waiting.
if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', render);
} else {
  render();
}
refreshAdminPermissions();

// Last-resort safety net: if anything ever throws uncaught during rendering, show a
// visible error instead of silently leaving a blank screen.
window.addEventListener('error', (e) => {
  const app = document.getElementById('app');
  if (app && !app.innerHTML.trim()) {
    app.innerHTML = `<div style="padding:24px;font-family:sans-serif;color:#b91c1c">
      <h3>Something went wrong loading the app</h3>
      <p style="font-size:13px;color:#475569">${(e.message || 'Unknown error').replace(/[<>]/g, '')}</p>
      <button onclick="location.reload()" style="margin-top:12px;padding:10px 16px;border:none;border-radius:8px;background:#1e40af;color:#fff;font-weight:700">Reload</button>
    </div>`;
  }
});

// ---------------- Hardware/gesture back button ----------------
// Capacitor's default, with nothing listening, is to just close the app whenever
// there's no browser history entry to pop - and several screens here (login
// sub-steps, the registration wizard) swap content directly instead of changing
// location.hash, so there's often no history entry at all. This owns every back
// press explicitly instead of relying on that default.
function handleBackButton() {
  // A paired gate tablet owns the whole screen: back never leaves or minimizes it.
  const kioskSession = getSession();
  if (kioskSession && kioskSession.role === 'kiosk') { if (location.hash !== '#/kiosk') { location.hash = '#/kiosk'; render(); } return; }
  // Login sub-steps never touch location.hash, so they have to be checked first,
  // independent of whatever the current hash happens to be.
  if (loginState && loginState.step === 'otp') {
    if (loginState.mobile !== undefined) startWorkerLogin(); else startHrLogin();
    return;
  }
  if (loginState && ['mobile', 'email', 'password', 'kioskPair'].includes(loginState.step)) {
    loginState = {};
    // A device already locked to a role has nothing behind its login screen - minimize.
    // Otherwise go back to the "who is this device for?" chooser.
    if (getAppMode()) { window.TSGNative.minimizeApp(); return; }
    location.hash = '#/'; render();
    return;
  }
  // Registration wizard steps also change in place, not via the hash.
  if (location.hash === '#/w/register' && regState && regState.step > 1) {
    renderRegStep(regState.step - 1);
    return;
  }

  const s = getSession();
  const hash = location.hash || '#/';
  if (!s) {
    if (hash !== '#/') { location.hash = '#/'; render(); return; }
    window.TSGNative.minimizeApp(); // at the true root with nothing to go back to - minimize, don't kill
    return;
  }
  const homeHash = s.role === 'worker' ? '#/w/home' : adminHomeHash();
  if (hash !== homeHash) { location.hash = homeHash; render(); return; }
  window.TSGNative.minimizeApp();
}
window.TSGNative.onBackButton(handleBackButton);
