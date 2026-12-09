// Small shared helpers: API calls, escaping, toasts, modals, icons, shared state.
import { authFetch } from './auth.js';

// These are live bindings: importers always see the current values.
export const prettyNumber = (n) => (String(n).startsWith('91') && String(n).length === 12
  ? `+91 ${String(n).slice(2, 7)} ${String(n).slice(7)}` : `+${n}`);
// When the API limits sending (test mode), it tells us which numbers may receive.
export let TEST_NUMBERS = [];
export const testMode = () => TEST_NUMBERS.length > 0;
export const canMessage = (phone) => !testMode() || TEST_NUMBERS.includes(String(phone));
export function setTestNumbers(list) {
  TEST_NUMBERS = Array.isArray(list) ? list.map(String) : [];
}

export const state = {
  status: null,      // /api/status
  flows: null,       // cached list from Meta
  templates: null,   // cached list from Meta
  section: null,     // current sidebar section { key, label, group, sub }
};

// Common page layout: header (title, description, actions) + body.
// title/sub default to the current section; pass HTML (already escaped).
export function page({ title, sub, back, actions = '', body = '', wide = false } = {}) {
  const s = state.section || {};
  const t = title ?? esc(s.label || '');
  const d = sub ?? esc(s.sub || '');
  return `<div class="page${wide ? ' wide' : ''}">
    <header class="page-head">
      ${back ? `<a href="${esc(back.href)}" class="btn ghost icon-btn" title="${esc(back.label || 'Back')}">${icon('left')}</a>` : ''}
      <div class="grow"><h2>${t}</h2>${d ? `<p>${d}</p>` : ''}</div>
      ${actions ? `<div class="page-actions">${actions}</div>` : ''}
    </header>
    <div class="page-body">${body}</div>
  </div>`;
}

// WhatsApp calls go to the Yii API (/v1) as the signed-in user.
// Old paths are mapped so views can keep using api('/api/...').
const API_MAP = [
  [/^\/api\/status$/, '/whatsapp/status'],
  [/^\/api\/config$/, '/whatsapp/config'],
  [/^\/api\/connections\//, '/accounts/'],
  [/^\/api\//, '/'],
];
export async function api(path, { method = 'GET', body } = {}) {
  const target = API_MAP.reduce((p, [re, to]) => (re.test(p) ? p.replace(re, to) : p), path);
  try {
    return await authFetch(target, { method, body });
  } finally {
    if (!path.startsWith('/api/activity')) document.dispatchEvent(new CustomEvent('api-called'));
  }
}

// API dates are UTC "YYYY-MM-DD HH:MM:SS"
export const utc = (s) => (s ? `${String(s).replace(' ', 'T')}${/Z|[+-]\d\d:?\d\d$/.test(s) ? '' : 'Z'}` : null);

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  document.getElementById('toasts').append(el);
  setTimeout(() => el.remove(), kind === 'bad' ? 6000 : 3500);
}

export function modal({ title, body, footer = '', wide = false, onMount, locked = false }) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal ${wide ? 'wide' : ''}">
    <div class="modal-h"><h3>${esc(title)}</h3>${locked ? '' : `<button class="btn sm ghost icon-btn" data-close aria-label="Close">${icon('x')}</button>`}</div>
    <div class="modal-b">${body}</div>
    ${footer ? `<div class="modal-f">${footer}</div>` : ''}
  </div>`;
  const onKey = (e) => { if (!locked && e.key === 'Escape' && bg === [...document.querySelectorAll('.modal-bg')].pop()) close(); };
  const close = () => { bg.remove(); document.removeEventListener('keydown', onKey); };
  document.addEventListener('keydown', onKey);
  bg.addEventListener('click', (e) => { if ((e.target === bg && !locked) || e.target.closest('[data-close]')) close(); });
  document.body.append(bg);
  onMount?.(bg.querySelector('.modal'), close);
  return close;
}

/**
 * Empty state for listings.
 * emptyState({ icon, title, text, actions: [{ label, icon, primary, attrs }], steps: ['…'], compact })
 * `text` and `steps` may contain HTML (already escaped by the caller).
 */
export function emptyState({ icon: ic = 'inbox', title = 'Nothing here yet', text = '', actions = [], steps = [], compact = false } = {}) {
  const btns = actions.filter(Boolean).map((a) => `<button class="btn ${a.primary ? 'primary' : ''}" ${a.attrs || ''}>${a.icon ? icon(a.icon) : ''} ${esc(a.label)}</button>`).join('');
  return `<div class="empty-state ${compact ? 'compact' : ''}">
    <div class="es-art" aria-hidden="true"><span class="es-ring"></span><span class="es-ring r2"></span><span class="es-icon">${icon(ic)}</span></div>
    <h4>${esc(title)}</h4>
    ${text ? `<p>${text}</p>` : ''}
    ${steps.length ? `<ol class="es-steps">${steps.map((x, i) => `<li><span>${i + 1}</span><div>${x}</div></li>`).join('')}</ol>` : ''}
    ${btns ? `<div class="es-actions">${btns}</div>` : ''}
  </div>`;
}

export function errorBox(e, title = 'Something went wrong') {
  const isToken = e?.code === 190 || /token/i.test(e?.error || e?.message || '');
  return `<div class="banner ${isToken ? 'warn' : 'bad'}">
    ${icon('alert')}
    <div><b>${esc(isToken ? 'Access token expired or invalid' : title)}</b>
    ${esc(e?.error || e?.message || String(e))}
    ${e?.hint ? `<div style="margin-top:4px">${esc(e.hint)}</div>` : ''}
    ${isToken && !e?.hint ? '<div style="margin-top:4px">Open <a href="#/accounts">WhatsApp accounts</a> and choose <b>Reconnect</b> to save a fresh token.</div>' : ''}
    </div></div>`;
}

export function copyText(text) {
  navigator.clipboard?.writeText(text).then(() => toast('Copied'));
}

export const timeAgo = (iso) => {
  const d = new Date(iso);
  const s = (Date.now() - d) / 1000;
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
};
export const clock = (iso) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export const statusPill = (status) => {
  const s = String(status || 'UNKNOWN').toUpperCase();
  const kind = { APPROVED: 'ok', PUBLISHED: 'ok', CONNECTED: 'ok', VERIFIED: 'ok', GREEN: 'ok',
    PENDING: 'warn', DRAFT: 'info', IN_APPEAL: 'warn', YELLOW: 'warn', THROTTLED: 'warn', NOT_VERIFIED: 'warn', UNVERIFIED: 'warn',
    REJECTED: 'bad', BLOCKED: 'bad', DEPRECATED: 'bad', DISABLED: 'bad', RED: 'bad', FLAGGED: 'bad', PAUSED: 'warn' }[s] || '';
  return `<span class="pill ${kind}">${esc(s.replace(/_/g, ' '))}</span>`;
};

// Lists come from our database. syncFlows()/syncTemplates() read Meta, save
// to the database (new ones added, saved ones updated), then reload.
export async function loadFlows(force = false) {
  if (!state.flows || force) {
    const r = await api('/api/flows');
    state.flows = r.data || [];
    state.flowsSyncedAt = r.syncedAt || null;
    state.flowResponseCounts = r.responseCounts || {};
  }
  return state.flows;
}
export async function loadTemplates(force = false) {
  if (!state.templates || force) {
    const r = await api('/api/templates');
    state.templates = r.data || [];
    state.templatesSyncedAt = r.syncedAt || null;
  }
  return state.templates;
}
export const syncSummary = (r, what) => {
  const parts = [r.added && `${r.added} new`, r.updated && `${r.updated} updated`, r.removed && `${r.removed} removed`].filter(Boolean);
  return `Synced ${r.total ?? r.count ?? 0} ${what} from WhatsApp${parts.length ? ` (${parts.join(', ')})` : ''}`;
};
export async function syncFlows() {
  const r = await api('/api/flows/sync', { method: 'POST' });
  await loadFlows(true);
  return syncSummary(r, 'flows');
}
export async function syncTemplates() {
  const r = await api('/api/templates/sync', { method: 'POST' });
  await loadTemplates(true);
  return syncSummary(r, 'templates');
}

// Feather-style inline icons
const P = {
  chart: '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
  tag: '<path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/>',
  paperclip: '<path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  userPlus: '<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/>',
  note: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M8 13h8M8 17h5"/>',
  pause: '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="M10.7 12.3 21 2"/><path d="m16 7 3 3"/><path d="m19 4 2 2"/>',
  megaphone: '<path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>',
  headphones: '<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
  pin: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
  capture: '<path d="M17 4h2a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-2M7 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h2"/><line x1="12" y1="6" x2="12" y2="18"/><line x1="9" y1="6" x2="15" y2="6"/><line x1="9" y1="18" x2="15" y2="18"/>',
  sparkles: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  plug: '<path d="M9 2v6M15 2v6"/><path d="M6 8h12v3a6 6 0 0 1-12 0z"/><path d="M12 17v5"/>',
  clipboard: '<rect x="5" y="4" width="14" height="18" rx="2"/><rect x="9" y="2" width="6" height="4" rx="1"/><line x1="9" y1="12" x2="15" y2="12"/><line x1="9" y1="16" x2="13" y2="16"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  filter: '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>',
  minus: '<line x1="5" y1="12" x2="19" y2="12"/>',
  maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  more: '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
  sidebar: '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="3" x2="9" y2="21"/>',
  menu: '<line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><polyline points="3 7 12 13 21 7"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><line x1="7" y1="7.5" x2="7.01" y2="7.5"/><line x1="7" y1="16.5" x2="7.01" y2="16.5"/>',
  left: '<polyline points="15 18 9 12 15 6"/>',
  right: '<polyline points="9 18 15 12 9 6"/>',
  eyeOff: '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>',
  fb: '<path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/>',
  unlink: '<path d="M18.84 12.25l1.72-1.71a4.82 4.82 0 0 0-6.82-6.82l-1.71 1.72"/><path d="M5.17 11.75l-1.71 1.71a4.82 4.82 0 0 0 6.82 6.82l1.71-1.71"/><line x1="8" y1="2" x2="8" y2="5"/><line x1="2" y1="8" x2="5" y2="8"/><line x1="16" y1="19" x2="16" y2="22"/><line x1="19" y1="16" x2="22" y2="16"/>',
  chat: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
  bot: '<rect x="3" y="11" width="18" height="10" rx="2"/><circle cx="12" cy="5" r="2"/><path d="M12 7v4"/><line x1="8" y1="16" x2="8" y2="16"/><line x1="16" y1="16" x2="16" y2="16"/>',
  flow: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><path d="M10 6.5h4a3 3 0 0 1 3 3V14"/>',
  briefcase: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
  template: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/>',
  send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
  activity: '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>',
  alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  refresh: '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>',
  up: '<polyline points="18 15 12 9 6 15"/>',
  down: '<polyline points="6 9 12 15 18 9"/>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
  target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  file: '<path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="13 2 13 9 20 9"/>',
  zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
  list: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  wa: '<path d="M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9L3 21"/><path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1"/>',
  external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
  inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  reply: '<polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>',
  forward: '<polyline points="15 14 20 9 15 4"/><path d="M4 20v-7a4 4 0 0 1 4-4h12"/>',
  mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/>',
  video: '<polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/>',
};
export const icon = (name, attrs = '') =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${attrs}>${P[name] || ''}</svg>`;

// Solid icons for the dark sidebar (easier to read than outlines there)
const F = {
  chat: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
  bot: '<circle cx="12" cy="4.5" r="2.2"/><rect x="11" y="6" width="2" height="5"/><path fill-rule="evenodd" d="M5 10h14a2.5 2.5 0 0 1 2.5 2.5v6A2.5 2.5 0 0 1 19 21H5a2.5 2.5 0 0 1-2.5-2.5v-6A2.5 2.5 0 0 1 5 10zm3.5 3.6a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2zm7 0a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2z"/>',
  flow: '<rect x="2.5" y="2.5" width="8" height="8" rx="2"/><rect x="13.5" y="13.5" width="8" height="8" rx="2"/><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" d="M10.5 6.5h3.5a3 3 0 0 1 3 3v4"/>',
  template: '<path fill-rule="evenodd" d="M6 2h8l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm2 10.2v2h8v-2zm0 4v2h5v-2z"/><path d="M14 2v4.5A1.5 1.5 0 0 0 15.5 8H20z" opacity=".55"/>',
  file: '<path d="M6 2h7v5.5A1.5 1.5 0 0 0 14.5 9H20v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z"/><path d="M15 2.6 19.4 7H15z"/>',
  briefcase: '<path fill-rule="evenodd" d="M8.5 2.5h7A1.5 1.5 0 0 1 17 4v3h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h3V4a1.5 1.5 0 0 1 1.5-1.5zM9 4.5V7h6V4.5z"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
  users: '<circle cx="17" cy="7.5" r="3.2" opacity=".6"/><path d="M17.5 13.5h.5a4.5 4.5 0 0 1 4.5 4.5V21h-4v-3a6.4 6.4 0 0 0-1-4.5z" opacity=".6"/><circle cx="9" cy="7" r="4.2"/><path d="M1.5 21v-2.5A4.5 4.5 0 0 1 6 14h6a4.5 4.5 0 0 1 4.5 4.5V21z"/>',
  key: '<path fill-rule="evenodd" d="M7.5 10.2a5.3 5.3 0 1 0 0 10.6 5.3 5.3 0 0 0 0-10.6zm0 3.3a2 2 0 1 1 0 4 2 2 0 0 1 0-4z"/><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-width="2.6" d="M11.2 12 21 2.2M16 7.2l3 3M18.8 4.4l2.2 2.2"/>',
  settings: '<path fill-rule="evenodd" d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1zM12 8.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8z"/>',
};
export const iconFill = (name, attrs = '') => (F[name]
  ? `<svg viewBox="0 0 24 24" fill="currentColor" ${attrs}>${F[name]}</svg>`
  : icon(name, attrs));

export const ticks = (status) => {
  if (status === 'failed') return '<span style="color:var(--bad)">!</span>';
  const read = status === 'read';
  const double = ['delivered', 'read'].includes(status);
  return `<svg class="ticks ${read ? '' : 'grey'}" width="16" height="11" viewBox="0 0 16 11" fill="none" stroke="currentColor" stroke-width="1.6">${double ? '<path d="M1 6l3 3 6-7M6 9l1 0 6-7"/>' : '<path d="M3 6l3 3 6-7"/>'}</svg>`;
};
