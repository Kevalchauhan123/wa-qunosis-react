// Settings → Users: team members from the API (/v1/users).
import { esc, toast, modal, icon, copyText } from '../core.js';
import { listPage, actionButtons, popupMenu, fmtDate } from '../ui/data-table.js';
import { authFetch, can, currentUser } from '../auth.js';

const STATUS = { active: 'Active', invited: 'Invited', disabled: 'Disabled' };
const STATUS_PILL = { active: 'ok', invited: 'warn', disabled: 'plain' };
const STATUS_HINT = {
  active: 'Can sign in and use the platform.',
  invited: 'Account is set up but they haven\'t signed in yet. They can sign in.',
  disabled: 'Can\'t sign in. Their open sessions are signed out.',
};
const VERIFY = { 1: 'Verified', 0: 'Not verified' };
const tick = (on, what) => (on
  ? `<span class="vf ok" title="${what} verified">${icon('check')}</span>`
  : `<span class="vf" title="${what} not verified">!</span>`);
const COLORS = ['#7c5cbf', '#2f6fde', '#1f9d55', '#c27c0e', '#d23b3b', '#0f8b8d', '#cf3f2b'];
const initials = (n) => String(n || '?').split(/\s+/).filter(Boolean).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
const color = (s) => COLORS[[...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
import { utc } from '../core.js';

export { utc };

let list = null;
let rows = [];
let roles = [];
let alive = false;

async function fetchAllUsers() {
  const out = [];
  for (let page = 1; page < 50; page += 1) {
    const d = await authFetch(`/users?per-page=100&page=${page}`); // eslint-disable-line no-await-in-loop
    out.push(...d.items);
    if (page >= d._meta.pageCount) break;
  }
  return out;
}

async function load() {
  try {
    rows = await fetchAllUsers();
    list?.setBanner('');
  } catch (e) {
    list?.setBanner(`<div class="banner bad">${icon('alert')}<div><b>Could not load users</b> ${esc(e.message)}</div></div>`);
  }
  if (alive) list?.refresh();
}

export async function mount(el) {
  alive = true;
  el.innerHTML = '<div class="page"><div class="card"><div class="card-b"><div class="skeleton" style="width:40%"></div><div class="skeleton" style="width:70%;margin-top:10px"></div></div></div></div>';
  try { roles = await authFetch('/roles'); } catch { roles = []; }
  if (!alive) return;
  const me = currentUser();
  list = listPage(el, {
    title: 'Users',
    icon: 'users',
    newLabel: 'Add user',
    onNew: can('users.create') ? () => openUser() : null,
    getData: () => rows.map((u) => ({ ...u, roleName: u.role?.name || 'No role', roleId: u.role?.id })),
    searchText: (u) => `${u.name} ${u.username} ${u.email || ''} ${u.phone || ''} ${u.roleName}`,
    empty: { icon: 'users', title: 'No users yet', text: can('users.create') ? 'Add your team so they can chat with customers and manage WhatsApp.' : '' },
    filters: [
      { key: 'role', label: 'Role', options: roles.map((r) => [String(r.id), r.name]), get: (u) => String(u.roleId) },
      { key: 'status', label: 'Status', options: Object.entries(STATUS), get: (u) => u.status },
      { key: 'ev', label: 'Email', options: [['1', 'Verified'], ['0', 'Not verified']], get: (u) => (u.email_verified ? '1' : '0') },
      { key: 'pv', label: 'Phone', options: [['1', 'Verified'], ['0', 'Not verified']], get: (u) => (u.phone_verified ? '1' : '0') },
    ],
    initialSort: [{ column: 'name', dir: 'asc' }],
    onRefresh: load,
    columns: [
      { title: 'Name', field: 'name', minWidth: 240, widthGrow: 3, formatter: (c) => {
        const u = c.getRow().getData();
        return `<div class="row" style="gap:10px;min-width:0"><span class="avatar sm" style="background:${color(u.username)}">${esc(initials(u.name))}</span>
          <div class="cell-2l"><b>${esc(u.name)}${u.id === me?.id ? ' <span class="pill plain">You</span>' : ''}</b><span class="small muted">@${esc(u.username)}${u.email ? ` · ${esc(u.email)} ${tick(u.email_verified, 'Email')}` : ''}</span></div></div>`;
      } },
      { title: 'Phone', field: 'phone', width: 175, formatter: (c) => (c.getValue() ? `+${esc(c.getValue())} ${tick(c.getRow().getData().phone_verified, 'Phone')}` : '<span class="faint">—</span>') },
      { title: 'Role', field: 'roleName', width: 160, formatter: (c) => `<span class="pill ${c.getRow().getData().role?.slug === 'platform_owner' ? 'brand' : 'plain'}">${esc(c.getValue())}</span>` },
      { title: 'Status', field: 'status', width: 120, formatter: (c) => `<span class="pill ${STATUS_PILL[c.getValue()] || 'plain'}">${STATUS[c.getValue()] || esc(c.getValue())}</span>` },
      { title: 'Last login', field: 'last_login_at', width: 170, sorter: (a, b) => Date.parse(utc(a) || 0) - Date.parse(utc(b) || 0), formatter: (c) => (c.getValue() ? fmtDate(utc(c.getValue())) : '<span class="faint">Never</span>') },
      { title: 'Added', field: 'created_at', width: 160, sorter: (a, b) => Date.parse(utc(a)) - Date.parse(utc(b)), formatter: (c) => fmtDate(utc(c.getValue())) },
      { width: 120, actions: (u) => actionButtons([
        can('users.edit') && { act: 'edit', icon: 'edit', title: 'Edit', kind: 'ok' },
        (can('users.edit') || can('users.delete')) && u.id !== me?.id && { act: 'more', icon: 'more', title: 'More', kind: '' },
      ]) },
    ],
    onAction: (act, u, btn) => {
      const full = rows.find((x) => x.id === u.id);
      if (act === 'edit' && can('users.edit')) openUser(full);
      if (act === 'more') moreMenu(full, btn);
    },
    onRowClick: (u) => details(rows.find((x) => x.id === u.id) || u),
  });
  load();
}

// ---------------------------------------------------------------------------
// Details modal (click a row), same layout as WhatsApp accounts
// ---------------------------------------------------------------------------
const when = (s) => (s ? fmtDate(utc(s)) : '—');
const copyable = (v) => (v ? `<span class="mono copy" data-copy="${esc(v)}" title="Copy">${esc(v)}</span>` : '—');
const dl = (k, v) => `<dt>${k}</dt><dd>${v}</dd>`;
const verified = (on) => (on ? '<span class="pill ok">Verified</span>' : '<span class="pill">Not verified</span>');
const MODULE_NAMES = { users: 'Users', roles: 'Roles', accounts: 'WhatsApp accounts', phones: 'Phone numbers', templates: 'Templates', flows: 'Flows', chats: 'Chats', bots: 'Bots', contacts: 'Contacts', campaigns: 'Campaigns', analytics: 'Analytics', audit: 'Audit log', workspace: 'Company settings', quick_replies: 'Quick replies' };
const ACTION_NAMES = { view: 'View', create: 'Create', edit: 'Edit', delete: 'Delete', send: 'Send', export: 'Export' };

function permissionsHtml(u) {
  if (u.role?.slug === 'platform_owner') return '<p class="small muted" style="margin:0">Platform Owner: can do everything, in every workspace.</p>';
  const perms = roles.find((r) => r.id === u.role?.id)?.permissions;
  if (!perms) return '<p class="small muted" style="margin:0">—</p>';
  if (!perms.length) return '<p class="small muted" style="margin:0">This role has no permissions yet.</p>';
  const by = {};
  perms.forEach((p) => { const [m, a] = String(p).split('.'); (by[m] ||= []).push(a); });
  return `<dl class="detail-grid">${Object.entries(by).sort(([a], [b]) => a.localeCompare(b)).map(([m, acts]) => dl(
    esc(MODULE_NAMES[m] || m.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())),
    acts.map((a) => `<span class="pill plain">${esc(ACTION_NAMES[a] || a)}</span>`).join(' '),
  )).join('')}</dl>`;
}

function details(u) {
  const me = currentUser();
  const isSelf = u.id === me?.id;
  const role = roles.find((r) => r.id === u.role?.id);
  const permCount = u.role?.slug === 'platform_owner' ? 'All' : (role?.permissions?.length ?? '—');
  const body = `
    ${u.status === 'disabled' ? `<div class="banner warn">${icon('lock')}<div><b>This user is disabled</b>They can't sign in until you activate them.</div></div>` : ''}
    <div class="row" style="gap:12px;margin-bottom:14px">
      <span class="avatar" style="background:${color(u.username)}">${esc(initials(u.name))}</span>
      <div class="grow" style="min-width:0"><div class="row" style="gap:6px"><b style="font-size:16px">${esc(u.name)}</b>${isSelf ? '<span class="pill plain">You</span>' : ''}</div>
        <div class="small muted">@${copyable(u.username)}</div></div>
      <span class="pill ${STATUS_PILL[u.status] || 'plain'}">${STATUS[u.status] || esc(u.status)}</span>
    </div>
    <div class="detail-stats">
      <div><div class="k">Role</div><div class="v" style="font-size:15px;margin-top:6px"><span class="pill ${u.role?.slug === 'platform_owner' ? 'brand' : 'plain'}">${esc(u.role?.name || 'No role')}</span></div></div>
      <div><div class="k">Permissions</div><div class="v">${permCount}</div></div>
      <div><div class="k">Last login</div><div class="v" style="font-size:14px;margin-top:6px">${u.last_login_at ? fmtDate(utc(u.last_login_at)) : 'Never'}</div></div>
      <div><div class="k">Added</div><div class="v" style="font-size:14px;margin-top:6px">${when(u.created_at)}</div></div>
    </div>

    <div class="detail-h">Contact</div>
    <dl class="detail-grid">
      ${dl('Email', u.email ? `${copyable(u.email)} ${verified(u.email_verified)}` : '—')}
      ${dl('Phone', u.phone ? `${copyable(`+${u.phone}`)} ${verified(u.phone_verified)}` : '—')}
      ${dl('Time zone', esc(u.timezone || '—'))}
      ${dl('Language', esc(u.locale || '—'))}
    </dl>

    <div class="detail-h">Account</div>
    <dl class="detail-grid">
      ${dl('Role', `${esc(u.role?.name || 'No role')}${role?.description ? `<div class="small muted">${esc(role.description)}</div>` : ''}`)}
      ${dl('Workspace', esc(u.workspace?.name || '—'))}
      ${dl('Status', `${STATUS[u.status] || esc(u.status)}<div class="small muted">${STATUS_HINT[u.status] || ''}</div>`)}
      ${dl('Password', u.must_change_password ? '<span class="pill warn">Must change at next sign-in</span>' : 'Set by the user')}
      ${dl('Last login', when(u.last_login_at))}
      ${dl('Last active', when(u.last_active_at))}
      ${dl('Added', when(u.created_at))}
      ${dl('Last updated', when(u.updated_at))}
      ${dl('Qunosis ID', copyable(u.id))}
    </dl>

    <div class="detail-h">What they can do</div>
    ${permissionsHtml(u)}
    <p class="small faint" style="margin:14px 0 0">Passwords are stored hashed and never shown.</p>`;
  const btn = (act, ic, label, cls = '') => `<button class="btn ${cls}" data-dact="${act}">${icon(ic)} ${label}</button>`;
  modal({
    title: 'User',
    wide: true,
    body,
    footer: `${can('users.delete') && !isSelf ? btn('delete', 'trash', 'Delete', 'danger') : ''}
      ${can('users.edit') && !isSelf ? (u.status === 'disabled' ? btn('activate', 'check', 'Activate') : btn('disable', 'lock', 'Disable')) : ''}
      ${can('users.edit') ? btn('edit', 'edit', 'Edit', 'primary') : '<button class="btn" data-close>Close</button>'}`,
    onMount: (m, close) => {
      m.querySelectorAll('[data-copy]').forEach((x) => x.addEventListener('click', () => copyText(x.dataset.copy)));
      m.querySelectorAll('[data-dact]').forEach((b) => b.addEventListener('click', () => {
        close();
        const act = b.dataset.dact;
        if (act === 'edit') openUser(u);
        if (act === 'delete') confirmDelete(u);
        if (act === 'disable') patch(u, { status: 'disabled' }, `${u.name} can no longer sign in`);
        if (act === 'activate') patch(u, { status: 'active' }, `${u.name} is active`);
      }));
    },
  });
}

export function unmount() { alive = false; list?.destroy(); list = null; }

async function patch(u, body, okMsg) {
  try {
    await authFetch(`/users/${u.id}`, { method: 'PATCH', body });
    toast(okMsg, 'ok');
    load();
  } catch (e) { toast(e.message, 'bad'); }
}

function moreMenu(u, anchor) {
  popupMenu(anchor, [
    can('users.edit') && u.status !== 'disabled' && { label: 'Disable user', icon: 'lock', onClick: () => patch(u, { status: 'disabled' }, `${u.name} can no longer sign in`) },
    can('users.edit') && u.status !== 'active' && { label: 'Activate user', icon: 'check', onClick: () => patch(u, { status: 'active' }, `${u.name} is active`) },
    can('users.delete') && { divider: true },
    can('users.delete') && { label: 'Delete user', icon: 'trash', danger: true, onClick: () => confirmDelete(u) },
  ]);
}

function confirmDelete(u) {
  modal({
    title: 'Delete user?',
    body: `<p style="margin:0"><b>${esc(u.name)}</b> (@${esc(u.username)}) will be signed out and can no longer sign in. This can't be undone from the app.</p>`,
    footer: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="u-del">Delete</button>',
    onMount: (el, close) => el.querySelector('#u-del').addEventListener('click', async (e) => {
      e.target.disabled = true;
      try { await authFetch(`/users/${u.id}`, { method: 'DELETE' }); close(); toast('User deleted'); load(); } catch (ex) { toast(ex.message, 'bad'); e.target.disabled = false; }
    }),
  });
}

function openUser(u = null) {
  const me = currentUser();
  const meOwner = me?.role?.slug === 'platform_owner';
  const isSelf = u && u.id === me?.id;
  // Only Platform Owners can give the Platform Owner role. Customer / Partner are not offered:
  // people added here join this workspace and see its data. Customers get their own workspace.
  const RETIRED = ['customer', 'partner'];
  const pickable = roles.filter((r) => u?.role?.id === r.id || ((r.slug !== 'platform_owner' || meOwner) && !RETIRED.includes(r.slug)));
  const defaultRole = u?.role?.id || (roles.find((r) => r.slug === 'agent') || pickable[0])?.id;
  const teamNote = meOwner && !u
    ? `<div class="banner info">${icon('info')}<div>People you add here join <b>your own workspace</b> and can see its chats, contacts and accounts.
        To add a customer company, use <a href="#/workspaces">Workspaces → New workspace</a>: they get their own private workspace.</div></div>`
    : '';
  const verifySel = (name, on) => `<select class="combo-sel" name="${name}_verified" data-on="${on ? 1 : 0}" aria-label="${name} status">
      ${Object.entries(VERIFY).reverse().map(([k, l]) => `<option value="${k}" ${Number(k) === (on ? 1 : 0) ? 'selected' : ''}>${l}</option>`).join('')}
    </select>`;
  const combo = (name, label, attrs, on) => `<label class="field" data-f="${name}"><span>${label}</span>
      <div class="combo"><input class="input" name="${name}" ${attrs}>${verifySel(name, on)}</div>
      <small class="f-err" data-f-extra="${name}_verified"></small></label>`;
  const field = (name, label, attrs = '', hint = '') => `<label class="field" data-f="${name}"><span>${label}</span><input class="input" name="${name}" ${attrs}>${hint ? `<small>${hint}</small>` : ''}<small class="f-err"></small></label>`;

  modal({
    title: u ? `Edit ${u.name}` : 'Add user',
    wide: true,
    body: `
      ${teamNote}
      <div class="grid2">
        ${field('name', 'Full name <i class="req">*</i>', `maxlength="120" value="${esc(u?.name || '')}" placeholder="e.g. Priya Shah" autocomplete="off"`)}
        ${field('username', 'Username <i class="req">*</i>', `maxlength="60" value="${esc(u?.username || '')}" placeholder="e.g. priyashah" autocomplete="off" spellcheck="false"`, 'Lowercase letters, numbers, dot, dash or underscore.')}
        ${combo('email', 'Email', `type="email" maxlength="190" value="${esc(u?.email || '')}" placeholder="name@company.com" autocomplete="off"`, u?.email_verified)}
        ${combo('phone', 'Phone', `inputmode="tel" maxlength="20" value="${esc(u?.phone ? `+${u.phone}` : '')}" placeholder="+91 98765 43210" autocomplete="off"`, u?.phone_verified)}
      </div>
      <div class="grid2">
        <label class="field" data-f="role_id"><span>Role <i class="req">*</i></span>
          <select class="input" name="role" ${isSelf ? 'disabled' : ''}>
            ${pickable.map((r) => `<option value="${r.id}" ${defaultRole === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}
          </select>
          <small class="role-hint">${isSelf ? 'You can\'t change your own role.' : esc(pickable.find((r) => r.id === defaultRole)?.description || '')}</small>
          <small class="f-err"></small></label>
        <label class="field" data-f="status"><span>Status <i class="req">*</i></span>
          <select class="input" name="status" ${isSelf ? 'disabled' : ''}>
            ${Object.entries(STATUS).map(([k, l]) => `<option value="${k}" ${(u?.status || 'active') === k ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
          <small class="status-hint">${isSelf ? 'You can\'t change your own status.' : STATUS_HINT[u?.status || 'active']}</small>
          <small class="f-err"></small></label>
      </div>
      <div class="grid2">
        ${field('password', u ? 'New password' : 'Password <i class="req">*</i>', `type="password" maxlength="72" autocomplete="new-password" placeholder="${u ? 'Leave empty to keep the current one' : 'At least 8 characters'}"`, '8+ characters with an uppercase letter, a lowercase letter and a number.')}
        <div class="field no-float">
          <span>Options</span>
          <label class="chk"><input type="checkbox" name="must_change_password" ${u?.must_change_password ? 'checked' : ''}> Ask to change password at next sign-in</label>
        </div>
      </div>
      <div class="f-err-general banner bad hidden"></div>`,
    footer: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="u-save">${u ? 'Save changes' : 'Create user'}</button>`,
    onMount: (el, close) => {
      const roleSel = el.querySelector('[name=role]');
      const statusSel = el.querySelector('[name=status]');
      statusSel.addEventListener('change', () => { el.querySelector('.status-hint').textContent = STATUS_HINT[statusSel.value]; });
      // Verified / Not verified: colour follows the choice; empty field can't be verified
      ['email', 'phone'].forEach((n) => {
        const inp = el.querySelector(`[name=${n}]`);
        const sel = el.querySelector(`[name=${n}_verified]`);
        const original = inp.value.trim();
        const sync = () => {
          const empty = !inp.value.trim();
          sel.disabled = empty;
          if (empty) sel.value = '0';
          sel.dataset.on = sel.value;
        };
        sel.addEventListener('change', sync);
        // Editing the address itself makes it unverified again (same rule as the server)
        inp.addEventListener('input', () => { if (u && inp.value.trim() !== original && sel.value === '1' && !sel.dataset.touched) sel.value = '0'; sync(); });
        sel.addEventListener('change', () => { sel.dataset.touched = '1'; });
        sync();
      });
      roleSel.addEventListener('change', () => {
        el.querySelector('.role-hint').textContent = roles.find((r) => r.id === Number(roleSel.value))?.description || '';
      });
      // Suggest a username from the name while creating
      if (!u) {
        const nm = el.querySelector('[name=name]');
        const un = el.querySelector('[name=username]');
        let touched = false;
        un.addEventListener('input', () => { touched = true; });
        nm.addEventListener('input', () => { if (!touched) un.value = nm.value.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 30); });
      }
      const showErrors = (errors = {}, general = '') => {
        el.querySelectorAll('[data-f]').forEach((f) => {
          const extra = f.querySelector('[data-f-extra]')?.dataset.fExtra;
          const msg = [...(errors[f.dataset.f] || []), ...(extra ? errors[extra] || [] : [])].join(' ');
          f.querySelector('.f-err').textContent = msg;
          f.classList.toggle('has-err', !!msg);
        });
        const g = el.querySelector('.f-err-general');
        g.textContent = general;
        g.classList.toggle('hidden', !general);
      };
      const save = el.querySelector('#u-save');
      save.addEventListener('click', async () => {
        const v = (n) => el.querySelector(`[name=${n}]`)?.value.trim() ?? '';
        const body = {
          name: v('name'),
          username: v('username').toLowerCase(),
          email: v('email') || null,
          phone: v('phone') || null,
          must_change_password: el.querySelector('[name=must_change_password]').checked,
        };
        if (!isSelf) body.role_id = Number(roleSel.value) || null;
        if (v('password')) body.password = el.querySelector('[name=password]').value;
        if (!isSelf) body.status = statusSel.value;
        if (body.email) body.email_verified = el.querySelector('[name=email_verified]').value === '1';
        if (body.phone) body.phone_verified = el.querySelector('[name=phone_verified]').value === '1';

        const errs = {};
        if (body.name.length < 2) errs.name = ['Enter the full name.'];
        if (!/^[a-z0-9][a-z0-9._-]{2,}$/.test(body.username)) errs.username = ['3+ characters: lowercase letters, numbers, dot, dash or underscore.'];
        if (!u && !body.password) errs.password = ['Set a password.'];
        if (!isSelf && !body.role_id) errs.role_id = ['Pick a role.'];
        if (Object.keys(errs).length) return showErrors(errs);
        showErrors();

        save.disabled = true;
        save.textContent = u ? 'Saving…' : 'Creating…';
        try {
          if (u) await authFetch(`/users/${u.id}`, { method: 'PATCH', body });
          else await authFetch('/users', { method: 'POST', body });
          close();
          toast(u ? 'User updated' : `${body.name} added`, 'ok');
          load();
        } catch (e) {
          showErrors(e.errors || {}, e.errors ? '' : e.message);
          save.disabled = false;
          save.textContent = u ? 'Save changes' : 'Create user';
        }
      });
      setTimeout(() => el.querySelector('[name=name]').focus(), 0);
    },
  });
}
