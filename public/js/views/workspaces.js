// Platform → Workspaces: every customer company. Platform Owners create a
// workspace together with its Owner login, and can suspend or reactivate it.
import { api, esc, toast, modal, icon, utc, copyText } from '../core.js';
import { listPage, actionButtons, popupMenu, fmtDate } from '../ui/data-table.js';
import { currentUser } from '../auth.js';
import { showErrors, field } from '../ui/forms.js';

let list = null;
let rows = [];
let alive = false;

async function fetchAll() {
  const out = [];
  for (let page = 1; page < 50; page += 1) {
    const d = await api(`/api/workspaces?per-page=200&page=${page}&expand=counts`); // eslint-disable-line no-await-in-loop
    out.push(...d.items);
    if (page >= d._meta.pageCount) break;
  }
  return out;
}

async function load() {
  try { rows = await fetchAll(); list?.setBanner(''); } catch (e) { list?.setBanner(`<div class="banner bad">${icon('alert')}<div><b>Could not load workspaces</b> ${esc(e.message)}</div></div>`); }
  if (alive) list?.refresh();
}

export function mount(el) {
  alive = true;
  const mine = currentUser()?.workspace?.id;
  list = listPage(el, {
    title: 'Workspaces',
    icon: 'briefcase',
    newLabel: 'New workspace',
    onNew: () => create(),
    getData: () => rows.map((w) => ({ ...w, ownerName: w.owner?.name || '', users: w.counts?.users ?? 0, accounts: w.counts?.accounts ?? 0, contacts: w.counts?.contacts ?? 0 })),
    searchText: (w) => `${w.name} ${w.slug} ${w.ownerName} ${w.owner?.email || ''}`,
    empty: { icon: 'briefcase', title: 'No workspaces yet', text: 'Create a workspace for each customer. You set up their Owner login; they sign in and connect their own WhatsApp.' },
    filters: [
      { key: 'status', label: 'Status', options: [['active', 'Active'], ['suspended', 'Suspended']], get: (w) => w.status },
      { key: 'onb', label: 'Setup', options: [['1', 'Finished'], ['0', 'Not finished']], get: (w) => (w.onboarded ? '1' : '0') },
    ],
    initialSort: [{ column: 'createdAt', dir: 'desc' }],
    onRefresh: load,
    columns: [
      { title: 'Company', field: 'name', minWidth: 220, widthGrow: 3, formatter: (c) => {
        const w = c.getRow().getData();
        return `<div class="cell-2l"><b>${esc(w.name)}${w.id === mine ? ' <span class="pill plain">Yours</span>' : ''}</b><span class="small muted">${esc(w.industry || w.slug)}</span></div>`;
      } },
      { title: 'Owner', field: 'ownerName', minWidth: 180, widthGrow: 2, formatter: (c) => {
        const w = c.getRow().getData();
        return w.owner ? `<div class="cell-2l"><span>${esc(w.owner.name)}</span><span class="small muted">${esc(w.owner.email || '')}</span></div>` : '<span class="faint">—</span>';
      } },
      { title: 'Status', field: 'status', width: 120, formatter: (c) => {
        const w = c.getRow().getData();
        return w.status === 'active' ? '<span class="pill ok">Active</span>' : `<span class="pill bad" title="${esc(w.suspendedReason || '')}">Suspended</span>`;
      } },
      { title: 'Setup', field: 'onboarded', width: 120, formatter: (c) => {
        const w = c.getRow().getData();
        const done = Object.values(w.steps || {}).filter(Boolean).length;
        return w.onboarded ? '<span class="pill ok">Finished</span>' : `<span class="pill warn">${done}/3 steps</span>`;
      } },
      { title: 'Team', field: 'users', width: 80, hozAlign: 'right' },
      { title: 'WhatsApp', field: 'accounts', width: 100, hozAlign: 'right' },
      { title: 'Contacts', field: 'contacts', width: 100, hozAlign: 'right', formatter: (c) => Number(c.getValue()).toLocaleString() },
      { title: 'Created', field: 'createdAt', width: 150, sorter: (a, b) => Date.parse(utc(a)) - Date.parse(utc(b)), formatter: (c) => fmtDate(utc(c.getValue())) },
      { width: 70, actions: (w) => (w.id === mine ? '' : actionButtons([{ act: 'more', icon: 'more', title: 'More', kind: '' }])) },
    ],
    onAction: (act, w, btn) => {
      const full = rows.find((x) => x.id === w.id);
      if (act === 'more') {
        popupMenu(btn, [
          full.status === 'active'
            ? { label: 'Suspend workspace', icon: 'lock', danger: true, onClick: () => suspend(full) }
            : { label: 'Reactivate workspace', icon: 'check', onClick: () => setStatus(full, 'active') },
          full.owner?.email && { label: 'Copy owner email', icon: 'copy', onClick: () => copyText(full.owner.email) },
        ]);
      }
    },
    onRowClick: (w) => details(rows.find((x) => x.id === w.id) || w),
  });
  load();
}

// ---------------------------------------------------------------------------
// Details modal (click a row), same layout as WhatsApp accounts
// ---------------------------------------------------------------------------
const when = (s) => (s ? fmtDate(utc(s)) : '—');
const copyable = (v) => (v ? `<span class="mono copy" data-copy="${esc(v)}" title="Copy">${esc(v)}</span>` : '—');
const dl = (k, v) => `<dt>${k}</dt><dd>${v}</dd>`;
const initials = (n) => String(n || '?').split(/\s+/).filter(Boolean).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
const STEP_NAMES = { profile: 'Company profile', whatsapp: 'Connect WhatsApp', team: 'Add the team' };
const link = (url) => {
  const href = /^https?:\/\//i.test(url) ? url : `https://${url}`;
  return `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>`;
};

function details(w) {
  const mine = currentUser()?.workspace?.id === w.id;
  const c = w.counts || {};
  const steps = Object.entries(w.steps || {});
  const done = steps.filter(([, v]) => v).length;
  const num = (v) => Number(v ?? 0).toLocaleString();
  const body = `
    ${w.status === 'suspended' ? `<div class="banner bad">${icon('lock')}<div><b>This workspace is suspended</b>Nobody in it can sign in.${w.suspendedReason ? ` Reason: ${esc(w.suspendedReason)}` : ''}</div></div>` : ''}
    <div class="row" style="gap:12px;margin-bottom:14px">
      <span class="avatar" style="background:var(--brand);border-radius:12px">${esc(initials(w.name))}</span>
      <div class="grow" style="min-width:0"><div class="row" style="gap:6px"><b style="font-size:16px">${esc(w.name)}</b>${mine ? '<span class="pill plain">Yours</span>' : ''}</div>
        <div class="small muted">${esc(w.industry || 'Industry not set')} · ${copyable(w.slug)}</div></div>
      ${w.status === 'active' ? '<span class="pill ok">Active</span>' : '<span class="pill bad">Suspended</span>'}
    </div>
    <div class="detail-stats">
      <div><div class="k">Team</div><div class="v">${num(c.users)}</div></div>
      <div><div class="k">WhatsApp accounts</div><div class="v">${num(c.accounts)}</div></div>
      <div><div class="k">Contacts</div><div class="v">${num(c.contacts)}</div></div>
      <div><div class="k">Chats</div><div class="v">${num(c.conversations)}</div></div>
    </div>

    <div class="detail-h">Company</div>
    <dl class="detail-grid">
      ${dl('Company name', esc(w.name))}
      ${dl('Industry', esc(w.industry || '—'))}
      ${dl('Company size', w.companySize ? `${esc(w.companySize)} people` : '—')}
      ${dl('Website', w.website ? link(w.website) : '—')}
      ${dl('Phone', w.phone ? copyable(w.phone) : '—')}
      ${dl('Country', esc(w.country || '—'))}
      ${dl('Time zone', esc(w.timezone || '—'))}
      ${dl('Address', w.address ? esc(w.address) : '—')}
    </dl>

    <div class="detail-h">Owner</div>
    <dl class="detail-grid">
      ${dl('Name', esc(w.owner?.name || '—'))}
      ${dl('Email', w.owner?.email ? copyable(w.owner.email) : '—')}
    </dl>

    <div class="detail-h">Setup</div>
    <dl class="detail-grid">
      ${dl('Get started', w.onboarded ? `<span class="pill ok">Finished</span> <span class="small faint">${when(w.onboardedAt)}</span>` : `<span class="pill warn">${done}/${steps.length || 3} steps</span>`)}
      ${steps.map(([k, v]) => dl(esc(STEP_NAMES[k] || k), v ? '<span class="pill ok">Done</span>' : '<span class="pill">Not yet</span>')).join('')}
      ${dl('Terms accepted', w.termsAcceptedAt ? `${when(w.termsAcceptedAt)}${w.termsVersion ? ` <span class="small faint">version ${esc(w.termsVersion)}</span>` : ''}` : '<span class="pill">Not yet</span>')}
      ${dl('Created', when(w.createdAt))}
      ${dl('Qunosis ID', copyable(w.id))}
    </dl>`;
  const btn = (act, ic, label, cls = '') => `<button class="btn ${cls}" data-dact="${act}">${icon(ic)} ${label}</button>`;
  modal({
    title: 'Workspace',
    wide: true,
    body,
    footer: `${mine ? '' : (w.status === 'active' ? btn('suspend', 'lock', 'Suspend', 'danger') : btn('activate', 'check', 'Reactivate'))}
      ${w.owner?.email ? btn('email', 'copy', 'Copy owner email') : ''}
      <button class="btn primary" data-close>Close</button>`,
    onMount: (m, close) => {
      m.querySelectorAll('[data-copy]').forEach((x) => x.addEventListener('click', () => copyText(x.dataset.copy)));
      m.querySelectorAll('[data-dact]').forEach((b) => b.addEventListener('click', () => {
        const act = b.dataset.dact;
        if (act === 'email') { copyText(w.owner.email); return; }
        close();
        if (act === 'suspend') suspend(w);
        if (act === 'activate') setStatus(w, 'active');
      }));
    },
  });
}

export function unmount() { alive = false; list?.destroy(); list = null; }

async function setStatus(w, status, reason = '') {
  try {
    await api(`/api/workspaces/${w.id}`, { method: 'PATCH', body: { status, reason } });
    toast(status === 'active' ? `${w.name} is active again` : `${w.name} is suspended`, 'ok');
    load();
  } catch (e) { toast(e.message, 'bad'); }
}

function suspend(w) {
  modal({
    title: `Suspend ${w.name}?`,
    body: `<p style="margin-top:0">Everyone in this workspace is signed out and can't sign in until you reactivate it. Their data stays. Incoming WhatsApp messages are still saved.</p>
      ${field('reason', 'Reason (shown to them when they try to sign in)', '<input class="input" name="reason" maxlength="255" placeholder="e.g. Payment overdue">')}`,
    footer: '<button class="btn" data-close>Cancel</button><button class="btn danger-solid" id="go">Suspend</button>',
    onMount: (el, close) => el.querySelector('#go').addEventListener('click', () => { close(); setStatus(w, 'suspended', el.querySelector('[name=reason]').value.trim()); }),
  });
}

const genPassword = () => {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789', '!@#$%*?'];
  const all = sets.join('');
  const rnd = (s) => s[crypto.getRandomValues(new Uint32Array(1))[0] % s.length];
  const chars = [...sets.map(rnd), ...Array.from({ length: 10 }, () => rnd(all))];
  for (let i = chars.length - 1; i > 0; i -= 1) { const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return chars.join('');
};

function create() {
  modal({
    title: 'New workspace',
    wide: true,
    body: `
      <p class="muted" style="margin-top:0">Creates the company and its <b>Owner</b> login. The Owner signs in, picks their own password, then follows <b>Get started</b>: company profile, connect WhatsApp, add their team.</p>
      ${field('company', 'Company name <i class="req">*</i>', '<input class="input" name="company" maxlength="120" placeholder="e.g. Kant Lifestyle" autocomplete="off">')}
      <div class="grid2">
        ${field('name', 'Owner\'s full name <i class="req">*</i>', '<input class="input" name="name" maxlength="120" autocomplete="off">')}
        ${field('email', 'Owner\'s email <i class="req">*</i>', '<input class="input" name="email" type="email" maxlength="190" autocomplete="off">', 'They sign in with this email.')}
        ${field('phone', 'Owner\'s phone', '<input class="input" name="phone" inputmode="tel" maxlength="20" placeholder="+91 98765 43210" autocomplete="off">')}
        ${field('password', 'Temporary password <i class="req">*</i>', `<div class="combo"><input class="input" name="password" type="text" maxlength="72" autocomplete="new-password" spellcheck="false"><button type="button" class="btn sm ghost" data-gen title="Make a new random password">${icon('refresh')}</button></div>`, 'They must change it at first sign-in. Share it with them privately.')}
      </div>
      <div class="f-err-general banner bad hidden"></div>`,
    footer: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="go">Create workspace</button>',
    onMount: (el, close) => {
      const pw = el.querySelector('[name=password]');
      pw.value = genPassword();
      el.querySelector('[data-gen]').addEventListener('click', () => { pw.value = genPassword(); });
      el.querySelector('#go').addEventListener('click', async (e) => {
        const v = (n) => el.querySelector(`[name=${n}]`).value.trim();
        const body = { company: v('company'), name: v('name'), email: v('email'), phone: v('phone'), password: pw.value };
        const errs = {};
        if (body.company.length < 2) errs.company = ['Enter the company name.'];
        if (body.name.length < 2) errs.name = ['Enter the owner\'s name.'];
        if (!/^\S+@\S+\.\S+$/.test(body.email)) errs.email = ['Enter a valid email.'];
        if (Object.keys(errs).length) return showErrors(el, errs);
        e.target.disabled = true;
        try {
          const ws = await api('/api/workspaces', { method: 'POST', body });
          close();
          load();
          created(ws, body);
        } catch (ex) { showErrors(el, ex.errors || {}, ex.errors ? '' : ex.message); e.target.disabled = false; }
        return null;
      });
      setTimeout(() => el.querySelector('[name=company]').focus(), 0);
    },
  });
}

function created(ws, body) {
  const signIn = `${location.origin}/login`;
  modal({
    title: 'Workspace created',
    body: `<div class="banner ok">${icon('check')}<div><b>${esc(ws.name)} is ready</b>Send these sign-in details to ${esc(body.name)} privately.</div></div>
      <table class="tbl kv-tbl"><tr><th>Sign-in page</th><td>${esc(signIn)}</td></tr><tr><th>Email</th><td>${esc(body.email)}</td></tr><tr><th>Temporary password</th><td><code>${esc(body.password)}</code></td></tr></table>
      <p class="small muted">This password is not shown again. They will be asked to choose their own when they sign in.</p>`,
    footer: '<button class="btn" data-copy>Copy details</button><button class="btn primary" data-close>Done</button>',
    onMount: (el) => el.querySelector('[data-copy]').addEventListener('click', () => copyText(`Your Qunosis workspace "${ws.name}" is ready.\nSign in: ${signIn}\nEmail: ${body.email}\nTemporary password: ${body.password}\nYou'll be asked to choose your own password.`)),
  });
}
