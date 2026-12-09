// The bell in the header: each person's notifications.
// "Live" without refreshing: it asks the API for anything newer every 15 seconds
// (every 60 s while the tab is hidden, and straight away when you come back to the tab).
import { api, esc, icon, toast, utc } from './core.js';

const FAST = 15_000;
const SLOW = 60_000;
const LEVEL = { info: 'info', success: 'ok', warning: 'warn', danger: 'bad' };

let items = [];
let latest = 0;
let unread = 0;
let loaded = false;
let more = true;
let timer = null;
let failures = 0;
let busy = false;
const $ = (id) => document.getElementById(id);

const ago = (s) => {
  const sec = Math.max(0, (Date.now() - Date.parse(utc(s))) / 1000);
  if (sec < 60) return 'just now';
  if (sec < 3600) return `${Math.floor(sec / 60)} min ago`;
  if (sec < 86400) return `${Math.floor(sec / 3600)} h ago`;
  if (sec < 7 * 86400) return `${Math.floor(sec / 86400)} d ago`;
  return new Date(utc(s)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

function badge() {
  $('notif-btn').innerHTML = `${icon('bell')}${unread ? `<span class="round-badge">${unread > 99 ? '99+' : unread}</span>` : ''}`;
  $('notif-btn').title = unread ? `Notifications (${unread} unread)` : 'Notifications';
  document.title = `${unread ? `(${unread > 99 ? '99+' : unread}) ` : ''}${document.title.replace(/^\(\d+\+?\) /, '')}`;
}

async function check() {
  if (busy) return;
  busy = true;
  try {
    const d = await api(`/api/me/notifications?limit=20${loaded ? `&after=${latest}` : ''}`);
    const fresh = d.items || [];
    if (loaded && fresh.length) {
      // New ones while you were here: show the newest few as toasts
      fresh.slice(0, 3).forEach((n) => toast(n.title, LEVEL[n.level] === 'bad' ? 'bad' : ''));
    }
    if (!loaded) more = fresh.length >= 20;
    const seen = new Set(items.map((n) => n.id));
    items = [...fresh.filter((n) => !seen.has(n.id)), ...items].slice(0, 200);
    latest = Math.max(latest, d.latest || 0);
    unread = d.unread || 0;
    loaded = true;
    failures = 0;
    badge();
    if (isOpen()) renderList();
  } catch {
    failures += 1; // signed out, offline… back off
  } finally {
    busy = false;
  }
}

function schedule() {
  clearTimeout(timer);
  const wait = (document.hidden ? SLOW : FAST) * Math.min(2 ** failures, 8);
  timer = setTimeout(async () => { await check(); schedule(); }, wait);
}

const isOpen = () => !$('notif-panel').classList.contains('hidden');

function renderList() {
  const list = $('notif-list');
  if (!items.length) {
    list.innerHTML = `<div class="notif-empty">${icon('bell')}<b>No notifications yet</b><span class="small muted">When something you should know about happens, it shows up here.</span></div>`;
    return;
  }
  list.innerHTML = items.map((n) => `
    <button class="ntf-item ${n.read ? '' : 'unread'} lvl-${LEVEL[n.level] || 'info'}" data-id="${esc(n.id)}" type="button">
      <span class="ntf-dot"></span>
      <span class="ntf-txt"><b>${esc(n.title)}</b>${n.body ? `<span>${esc(n.body)}</span>` : ''}<span class="faint small">${esc(ago(n.createdAt))}</span></span>
    </button>`).join('')
    + (more ? '<button class="btn sm ghost notif-more" data-more type="button">Show older</button>' : '');
  $('notif-readall').disabled = !unread;
}

async function older(btn) {
  btn.disabled = true;
  try {
    const low = Math.min(...items.map((n) => n.seq));
    const d = await api(`/api/me/notifications?limit=20&before=${low}`);
    items = [...items, ...(d.items || [])];
    more = (d.items || []).length >= 20;
    renderList();
  } catch (e) { toast(e.message, 'bad'); btn.disabled = false; }
}

async function open(n) {
  if (!n.read) {
    n.read = true;
    unread = Math.max(0, unread - 1);
    badge();
    api(`/api/me/notifications/${n.id}/read`, { method: 'POST' }).then((d) => { unread = d.unread; badge(); }).catch(() => {});
  }
  if (n.link?.startsWith('#/')) { close(); location.hash = n.link; } else if (n.link?.startsWith('https://')) window.open(n.link, '_blank', 'noopener');
  else renderList();
}

async function readAll() {
  try {
    const d = await api('/api/me/notifications/read', { method: 'POST', body: {} });
    items.forEach((n) => { n.read = true; });
    unread = d.unread;
    badge();
    renderList();
  } catch (e) { toast(e.message, 'bad'); }
}

function away(e) {
  if (!e.target.closest('#notif-panel, #notif-btn')) close();
}
function onKey(e) { if (e.key === 'Escape') close(); }
function close() {
  $('notif-panel').classList.add('hidden');
  $('notif-btn').setAttribute('aria-expanded', 'false');
  document.removeEventListener('pointerdown', away, true);
  document.removeEventListener('keydown', onKey);
}
function toggle() {
  if (isOpen()) { close(); return; }
  $('notif-panel').classList.remove('hidden');
  $('notif-btn').setAttribute('aria-expanded', 'true');
  renderList();
  document.addEventListener('pointerdown', away, true);
  document.addEventListener('keydown', onKey);
  check();
}

export function initBell() {
  if (!$('notif-btn')) return;
  badge();
  $('notif-btn').addEventListener('click', toggle);
  $('notif-readall').addEventListener('click', readAll);
  $('notif-list').addEventListener('click', (e) => {
    if (e.target.closest('[data-more]')) { older(e.target.closest('[data-more]')); return; }
    const b = e.target.closest('[data-id]');
    const n = b && items.find((x) => x.id === b.dataset.id);
    if (n) open(n);
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { check(); schedule(); } });
  document.addEventListener('notifications-check', () => check());
  window.addEventListener('hashchange', () => setTimeout(badge, 0)); // keep "(3)" in the tab title
  check().then(schedule);
}
