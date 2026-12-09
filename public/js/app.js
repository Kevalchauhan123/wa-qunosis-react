import { api, state, esc, icon, iconFill, clock, setTestNumbers, testMode, modal, toast } from './core.js';
import * as chats from './views/chats.js';
import * as flows from './views/flows.js';
import * as bot from './views/bot.js';
import * as accounts from './views/accounts.js';
import * as phones from './views/phones.js';

import * as templates from './views/templates.js';
import * as users from './views/users.js';
import * as roles from './views/roles.js';
import * as dashboard from './views/dashboard.js';
import * as contacts from './views/contacts.js';
import * as campaigns from './views/campaigns.js';
import * as quickReplies from './views/quick-replies.js';
import * as audit from './views/audit.js';
import * as company from './views/company.js';
import * as workspaces from './views/workspaces.js';
import * as onboarding from './views/onboarding.js';
import * as emails from './views/emails.js';
import * as emailTemplates from './views/email-templates.js';
import * as emailGateways from './views/email-gateways.js';
import * as notifications from './views/notifications.js';
import * as jobs from './views/jobs.js';
import { initBell } from './bell.js';
import { openConnect } from './connect.js';
import { verifySession, currentUser, can, logout, goToLogin, changePassword } from './auth.js';

// perm: what the signed-in user needs to see the page (from the API role)
const isPlatform = () => currentUser()?.role?.slug === 'platform_owner';
const SECTIONS = [
  { key: 'dashboard', label: 'Dashboard', icon: 'chart', view: dashboard, group: 'Overview', perm: 'analytics.view', sub: 'How your WhatsApp messaging is doing' },
  { key: 'onboarding', label: 'Get started', icon: 'zap', view: onboarding, group: 'Overview', perm: 'workspace.edit', sub: 'Set up your workspace in three steps', hidden: () => !!currentUser()?.workspace?.onboarded },
  { key: 'chats', label: 'Chats', icon: 'chat', view: chats, group: 'Messaging', perm: 'chats.view', sub: 'Inbox for all WhatsApp conversations' },
  { key: 'bot', label: 'Bot', icon: 'bot', view: bot, group: 'Messaging', perm: 'bots.view', sub: 'Chatbots built with a visual flow editor' },
  { key: 'contacts', label: 'Contacts', icon: 'users', view: contacts, group: 'Messaging', perm: 'contacts.view', sub: 'Everyone you message on WhatsApp' },
  { key: 'campaigns', label: 'Campaigns', icon: 'megaphone', view: campaigns, group: 'Messaging', perm: 'campaigns.view', sub: 'Send an approved template to many contacts at once' },
  { key: 'quick-replies', label: 'Quick replies', icon: 'zap', view: quickReplies, group: 'Library', perm: 'chats.view', sub: 'Saved answers your team can drop into a chat by typing /' },
  { key: 'flows', label: 'Flows', icon: 'flow', view: flows, group: 'Library', perm: 'flows.view', sub: 'Build, upload and send WhatsApp Flows (forms)' },
  { key: 'templates', label: 'Templates', icon: 'template', view: templates, group: 'Library', perm: 'templates.view', sub: 'Message templates for sending outside the 24-hour window' },
  { key: 'accounts', label: 'WhatsApp accounts', icon: 'briefcase', view: accounts, group: 'Setup', perm: 'accounts.view', sub: 'WhatsApp Business Accounts connected to Qunosis' },
  { key: 'phones', label: 'Phone numbers', icon: 'phone', view: phones, group: 'Setup', perm: 'phones.view', sub: 'Phone numbers under each WhatsApp Business Account' },
  { key: 'users', label: 'Users', icon: 'users', view: users, group: 'Settings', perm: 'users.view', sub: 'Team members and their roles' },
  { key: 'roles', label: 'Roles & Permissions', icon: 'key', view: roles, group: 'Settings', perm: 'roles.view', sub: 'What each role can do' },
  { key: 'company', label: 'Company', icon: 'briefcase', view: company, group: 'Settings', perm: 'workspace.view', sub: 'Your company profile and workspace details' },
  { key: 'audit', label: 'Audit log', icon: 'shield', view: audit, group: 'Settings', perm: 'audit.view', sub: 'Who did what, and when' },
  { key: 'workspaces', label: 'Workspaces', icon: 'briefcase', view: workspaces, group: 'Platform', platform: true, sub: 'Every customer company on Qunosis' },
  { key: 'emails', label: 'Emails', icon: 'mail', view: emails, group: 'Platform', platform: true, sub: 'Every email the platform sends, and its status' },
  { key: 'email-templates', label: 'Email templates', icon: 'template', view: emailTemplates, group: 'Platform', platform: true, sub: 'HTML emails with {{variables}}, used for notifications' },
  { key: 'email-gateways', label: 'Email gateways', icon: 'server', view: emailGateways, group: 'Platform', platform: true, sub: 'Mail servers (SMTP) the platform sends email through' },
  { key: 'notifications', label: 'Notifications', icon: 'bell', view: notifications, group: 'Platform', platform: true, sub: 'Tell people in the app when something happens' },
  { key: 'jobs', label: 'Jobs', icon: 'clock', view: jobs, group: 'Platform', platform: true, sub: 'Background jobs on the server: running, last run and history' },
];
const allowed = (s) => (s.platform ? isPlatform() : (!s.perm || can(s.perm)));
const listed = (s) => allowed(s) && !s.hidden?.();

// Sidebar layout. An object with children is an accordion.
const NAV = [
  { label: 'Overview', items: ['onboarding', 'dashboard'] },
  { label: 'Messaging', items: ['chats', 'contacts', 'campaigns', 'bot', { key: 'library', label: 'Library', icon: 'file', children: ['templates', 'flows', 'quick-replies'] }] },
  { label: 'Setup', items: ['accounts', 'phones', { key: 'settings', label: 'Settings', icon: 'settings', children: ['company', 'users', 'roles', 'audit'] }] },
  { label: 'Platform', items: ['workspaces', 'notifications', 'jobs', { key: 'email', label: 'Email', icon: 'mail', children: ['emails', 'email-templates', 'email-gateways'] }] },
];

const $ = (id) => document.getElementById(id);
let current = null;

const navLink = (s, sub = false) => `<a href="#/${s.key}" data-key="${s.key}" data-label="${s.label}" aria-label="${s.label}" class="${sub ? 'sub' : ''}">${iconFill(s.icon)}<span class="txt">${s.label}</span>${s.key === 'chats' ? '<span class="count hidden" id="nav-unread"></span>' : ''}</a>`;
const accOpen = (key) => localStorage.getItem(`qunosis.nav.${key}`) !== 'closed';

function renderNav() {
  const byKey = Object.fromEntries(SECTIONS.filter(listed).map((s) => [s.key, s]));
  $('nav').innerHTML = NAV.map((g) => {
    const items = g.items.map((it) => {
      if (typeof it === 'string') return byKey[it] ? navLink(byKey[it]) : '';
      const kids = it.children.filter((k) => byKey[k]);
      if (!kids.length) return '';
      return `<div class="nav-acc ${accOpen(it.key) ? 'open' : ''}" data-acc="${it.key}">
      <button class="nav-acc-h" type="button" aria-expanded="${accOpen(it.key)}">${iconFill(it.icon)}<span class="txt">${it.label}</span><span class="chev txt">${icon('down')}</span></button>
      <div class="nav-acc-b">${kids.map((k) => navLink(byKey[k], true)).join('')}</div>
    </div>`;
    }).join('');
    return items ? `<div class="nav-label">${g.label}</div>${items}` : '';
  }).join('');
  $('nav').querySelectorAll('.nav-acc-h').forEach((h) => h.addEventListener('click', () => {
    const acc = h.parentElement;
    const open = !acc.classList.contains('open');
    acc.classList.toggle('open', open);
    h.setAttribute('aria-expanded', String(open));
    localStorage.setItem(`qunosis.nav.${acc.dataset.acc}`, open ? 'open' : 'closed');
  }));
}

async function route() {
  if (root.classList.contains('nav-open')) setNavOpen(false);
  const first = SECTIONS.find(listed);
  const key = (location.hash.replace(/^#\/?/, '').split('/')[0]) || first?.key || 'chats';
  const s = SECTIONS.find((x) => x.key === key) || first || SECTIONS[0];
  document.querySelectorAll('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.key === s.key));
  document.querySelectorAll('.nav-acc').forEach((acc) => {
    const has = !!acc.querySelector(`a[data-key="${s.key}"]`);
    acc.classList.toggle('has-active', has);
    if (has) acc.classList.add('open');
  });
  $('page-title').textContent = s.label;
  $('page-group').textContent = s.group;
  document.title = `${s.label} · Qunosis Connect`;
  current?.view.unmount?.();
  $('view').className = 'content';
  current = s;
  state.section = s;
  const el = $('view');
  el.innerHTML = '';
  el.scrollTop = 0;
  if (!allowed(s)) {
    current = null;
    el.innerHTML = `<div class="page"><div class="card"><div class="empty">${icon('lock')}<h4>You don't have access to ${esc(s.label)}</h4>${s.platform ? 'Only a Qunosis Platform Owner can open this page.' : `Ask your workspace Owner to give your role the <code>${esc(s.perm)}</code> permission.`}</div></div></div>`;
    return;
  }
  await s.view.mount(el, { params: location.hash.split('/').slice(2) });
}

async function refreshStatus() {
  try {
    state.status = await api('/api/status');
  } catch (e) {
    state.status = { tokenValid: false, error: e.message };
  }
  const st = state.status;
  setTestNumbers(st.allowedRecipients);
  const ok = st.tokenValid;
  // Header shows a chip only when something needs attention
  const label = !st.account ? 'No WhatsApp account'
    : st.tokenSet === false ? 'No access token'
      : st.code === 190 ? 'Token expired' : 'WhatsApp error';
  $('token-chip').innerHTML = ok ? '' : `<span class="status-chip" title="${esc(st.hint || st.error || '')}"><span class="dot bad"></span>${label}</span>`;
  const p = st.phone;
  const guard = testMode() ? 'Test mode: sending is limited to allowed numbers' : '';
  $('side-foot').innerHTML = `
    <div class="txt">
      <div>Sending from</div>
      <div class="num">${esc(p?.display_phone_number || st.account?.name || 'No number yet')}</div>
      <div>${esc(p?.verified_name || (st.account && !ok ? 'Token needs attention' : ''))}</div>
    </div>
    ${guard ? `<div class="row guard" title="${esc(guard)}">${icon('shield', 'width="14" height="14"')}<span class="txt">Test mode</span></div>` : ''}`;
  document.dispatchEvent(new CustomEvent('status-changed'));
}

// ---- Activity drawer ----
let activityTimer;
async function renderActivity() {
  const list = $('activity-list');
  try {
    const { data } = await api('/api/activity');
    $('activity-btn').innerHTML = `${icon('activity')}${data.length ? `<span class="round-badge">${data.length > 99 ? '99+' : data.length}</span>` : ''}`;
    $('activity-btn').title = `API activity${data.length ? ` (${data.length} calls)` : ''}`;
    if (!$('drawer').classList.contains('open')) return;
    const openIds = new Set([...list.querySelectorAll('.act.expanded')].map((x) => x.dataset.id));
    list.innerHTML = data.length ? data.map((a) => `
      <div class="act ${openIds.has(String(a.id)) ? 'expanded' : ''}" data-id="${a.id}">
        <div class="act-h"><span class="m ${esc(a.method)}">${esc(a.method)}</span><span class="p" title="${esc(a.path)}">${esc(a.path)}</span>
          <span class="s ${a.ok ? 'ok' : 'bad'}">${a.status || 'ERR'}</span></div>
        <div class="lbl"><span>${esc(a.label || '')}</span><span>${clock(a.time)}</span>${a.ms != null ? `<span>${a.ms} ms</span>` : ''}</div>
        <div class="${openIds.has(String(a.id)) ? '' : 'hidden'} act-detail">
          ${a.query ? `<pre>?${esc(a.query)}</pre>` : ''}
          ${a.request ? `<pre><b>Request</b>\n${esc(JSON.stringify(a.request, null, 2))}</pre>` : ''}
          <pre><b>Response</b>\n${esc(JSON.stringify(a.response, null, 2))}</pre>
        </div>
      </div>`).join('') : '<div class="empty"><h4>No API calls yet</h4>Calls to the Graph API show up here.</div>';
  } catch { /* server down */ }
}

function initActivity() {
  $('activity-btn').addEventListener('click', () => { $('drawer').classList.toggle('open'); renderActivity(); });
  $('activity-close').addEventListener('click', () => $('drawer').classList.remove('open'));
  $('activity-clear').addEventListener('click', async () => { await api('/api/activity/clear', { method: 'POST' }); renderActivity(); });
  $('activity-list').addEventListener('click', (e) => {
    const h = e.target.closest('.act-h');
    if (!h) return;
    const act = h.parentElement;
    act.classList.toggle('expanded');
    act.querySelector('.act-detail').classList.toggle('hidden');
  });
  document.addEventListener('api-called', () => { clearTimeout(activityTimer); activityTimer = setTimeout(renderActivity, 250); });
}

// ---- Sidebar collapse + theme ----
// Desktop: the sidebar collapses to an icon rail (saved). Phones: it slides in over the page.
const root = document.documentElement;
const phone = matchMedia('(max-width: 760px)');
function syncSideToggle() {
  const btn = $('side-toggle');
  btn.innerHTML = icon(phone.matches ? 'menu' : 'sidebar');
  if (phone.matches) {
    const open = root.classList.contains('nav-open');
    btn.title = open ? 'Close menu' : 'Open menu';
    btn.setAttribute('aria-expanded', String(open));
  } else {
    const collapsed = root.classList.contains('side-collapsed');
    btn.title = `${collapsed ? 'Expand' : 'Collapse'} sidebar (Ctrl+B)`;
    btn.setAttribute('aria-expanded', String(!collapsed));
  }
}
function setNavOpen(open) {
  root.classList.toggle('nav-open', open && phone.matches);
  syncSideToggle();
}
function toggleSidebar() {
  if (phone.matches) return setNavOpen(!root.classList.contains('nav-open'));
  root.classList.toggle('side-collapsed');
  localStorage.setItem('qunosis.sidebar', root.classList.contains('side-collapsed') ? 'collapsed' : 'expanded');
  syncSideToggle();
}
// Switching between phone and desktop width: phones never use the icon rail
function syncSideMode() {
  if (phone.matches) root.classList.remove('side-collapsed');
  else {
    root.classList.remove('nav-open');
    root.classList.toggle('side-collapsed', localStorage.getItem('qunosis.sidebar') === 'collapsed'
      || (localStorage.getItem('qunosis.sidebar') === null && innerWidth < 900));
  }
  syncSideToggle();
}
function syncThemeToggle() {
  const dark = root.dataset.theme === 'dark';
  $('theme-toggle').innerHTML = icon(dark ? 'sun' : 'moon');
  $('theme-toggle').title = `Switch to ${dark ? 'light' : 'dark'} theme`;
}
function toggleTheme() {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  localStorage.setItem('qunosis.theme', root.dataset.theme);
  syncThemeToggle();
}
function initShell() {
  syncSideMode();
  syncThemeToggle();
  $('side-toggle').addEventListener('click', toggleSidebar);
  phone.addEventListener('change', syncSideMode);
  $('side-backdrop').addEventListener('click', () => setNavOpen(false));
  // Picking a page from the phone menu closes it
  $('nav').addEventListener('click', (e) => { if (e.target.closest('a')) setNavOpen(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && root.classList.contains('nav-open')) setNavOpen(false);
  });
  $('theme-toggle').addEventListener('click', toggleTheme);
  $('wa-connect').innerHTML = `${icon('wa')}<span>Connect WhatsApp</span>`;
  $('wa-connect').addEventListener('click', () => openConnect());
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b' && !e.target.closest?.('input, textarea, [contenteditable]')) {
      e.preventDefault();
      toggleSidebar();
    }
  });
  // Follow the OS theme until the user picks one
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
    if (localStorage.getItem('qunosis.theme')) return;
    root.dataset.theme = e.matches ? 'dark' : 'light';
    syncThemeToggle();
  });
}

// Floating labels need a placeholder to know when a field is empty
function ensurePlaceholders(root = document) {
  root.querySelectorAll?.('.field > span + input.input:not([placeholder]), .field > span + textarea.input:not([placeholder])')
    .forEach((x) => x.setAttribute('placeholder', ' '));
}
new MutationObserver((muts) => muts.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && ensurePlaceholders(n.parentElement || n))))
  .observe(document.body, { childList: true, subtree: true });

// ---- Signed-in user ----
const initials = (n) => String(n || '?').split(/\s+/).filter(Boolean).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
function renderUser() {
  const u = currentUser();
  if (!u) return;
  $('user-btn').innerHTML = `<span class="avatar xs">${esc(initials(u.name))}</span><span class="user-txt"><b>${esc(u.name)}</b><small>${esc(u.role?.name || '')}</small></span>${icon('down')}`;
  $('user-btn').title = `${u.name} (${u.username})`;
  $('wa-connect').classList.toggle('hidden', !can('accounts.create'));
}
function openUserMenu() {
  const u = currentUser();
  const old = document.querySelector('.user-menu');
  if (old) { old.remove(); $('user-btn').setAttribute('aria-expanded', 'false'); return; }
  const m = document.createElement('div');
  m.className = 'ctx-menu user-menu';
  m.setAttribute('role', 'menu');
  m.innerHTML = `<div class="um-head"><span class="avatar">${esc(initials(u.name))}</span><div><b>${esc(u.name)}</b><small>@${esc(u.username)}${u.email ? ` · ${esc(u.email)}` : ''}</small><span class="pill brand">${esc(u.role?.name || 'No role')}</span></div></div>
    <hr>
    <button data-um="logout" role="menuitem">${icon('left')} Sign out</button>
    <button data-um="all" role="menuitem">${icon('lock')} Sign out of all devices</button>`;
  $('user-btn').parentElement.append(m);
  $('user-btn').setAttribute('aria-expanded', 'true');
  const away = (e) => { if (!m.contains(e.target) && !$('user-btn').contains(e.target)) { m.remove(); $('user-btn').setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', away, true); } };
  setTimeout(() => document.addEventListener('pointerdown', away, true), 0);
  m.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-um]');
    if (!b) return;
    b.disabled = true;
    b.textContent = 'Signing out…';
    await logout({ everywhere: b.dataset.um === 'all' });
    location.replace('/login?reason=signedout');
  });
}

// Views call this after onboarding changes (the nav hides "Get started" once done)
document.addEventListener('session-changed', async () => {
  try { await verifySession(); } catch { /* keep */ }
  renderUser();
  renderNav();
  document.querySelectorAll('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.key === current?.key));
});

// New Owners get a temporary password: make them pick their own first
function forcePasswordChange() {
  modal({
    title: 'Choose your own password',
    body: `<p class="muted" style="margin:0 0 14px">You signed in with a temporary password. Pick a new one to continue.</p>
      <label class="field" data-f="current_password"><span>Temporary password</span><input class="input" type="password" name="current_password" autocomplete="current-password"><small class="f-err"></small></label>
      <label class="field" data-f="new_password"><span>New password</span><input class="input" type="password" name="new_password" autocomplete="new-password" maxlength="72"><small>8+ characters with an uppercase letter, a lowercase letter and a number.</small><small class="f-err"></small></label>
      <label class="field" data-f="confirm"><span>Repeat new password</span><input class="input" type="password" name="confirm" autocomplete="new-password" maxlength="72"><small class="f-err"></small></label>
      <div class="f-err-general banner bad hidden"></div>`,
    footer: '<button class="btn ghost" id="pw-out">Sign out</button><button class="btn primary" id="pw-save">Save password</button>',
    locked: true,
    onMount: (el, close) => {
      const show = (errors = {}, general = '') => {
        el.querySelectorAll('[data-f]').forEach((f) => {
          const m = (errors[f.dataset.f] || []).join(' ');
          f.querySelector('.f-err').textContent = m;
          f.classList.toggle('has-err', !!m);
        });
        const g = el.querySelector('.f-err-general');
        g.textContent = general;
        g.classList.toggle('hidden', !general);
      };
      el.querySelector('#pw-out').addEventListener('click', async () => { await logout(); location.replace('/login?reason=signedout'); });
      const btn = el.querySelector('#pw-save');
      btn.addEventListener('click', async () => {
        const v = (n) => el.querySelector(`[name=${n}]`).value;
        if (!v('current_password')) return show({ current_password: ['Enter the temporary password.'] });
        if (v('new_password') !== v('confirm')) return show({ confirm: ["The passwords don't match."] });
        btn.disabled = true;
        try {
          await changePassword(v('current_password'), v('new_password'));
          close();
          toast('Password changed', 'ok');
          renderUser();
        } catch (e) {
          show(e.errors || {}, e.errors ? '' : e.message);
          btn.disabled = false;
        }
      });
      setTimeout(() => el.querySelector('[name=current_password]').focus(), 0);
    },
  });
}

// Check the session with the API before showing anything
try {
  if (!(await verifySession())) goToLogin('expired');
} catch {
  // API unreachable: keep the stored session so the app still opens
}
if (!currentUser()) throw new Error('Not signed in');

try { setTestNumbers((await api('/api/config')).testNumbers); } catch { /* use default */ }
renderUser();
$('user-btn').addEventListener('click', openUserMenu);
renderNav();
initShell();
initActivity();
initBell();
window.addEventListener('hashchange', route);
refreshStatus(); // don't block the first render on the token check
renderActivity();
// Owners who haven't finished setting up land on "Get started" (once per visit)
if (!currentUser().workspace?.onboarded && can('workspace.edit') && !sessionStorage.getItem('qunosis.onboardingSeen')) {
  sessionStorage.setItem('qunosis.onboardingSeen', '1');
  if (!location.hash || location.hash === '#/' || location.hash === '#/dashboard') location.hash = '#/onboarding';
}
route();
if (currentUser().must_change_password) forcePasswordChange();
setInterval(refreshStatus, 60_000);
// Connected, disconnected or token changed: update the header and clear cached lists
document.addEventListener('wa-connected', () => { state.flows = null; state.templates = null; refreshStatus(); });
