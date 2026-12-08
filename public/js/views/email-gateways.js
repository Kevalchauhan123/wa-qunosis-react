// Platform → Email → Gateways: the SMTP servers platform email is sent through.
// The password is write-only: the API never sends it back.
import { api, esc, toast, modal, icon, utc, errorBox } from '../core.js';
import { listPage, actionButtons, popupMenu, fmtDate } from '../ui/data-table.js';
import { showErrors, field } from '../ui/forms.js';
import { currentUser } from '../auth.js';
import { workerBanner, ENCRYPTION } from './email-shared.js';

let list = null;
let rows = [];
let workerOnline = true;
let seq = 0; // bumps on mount/unmount: a slow load for a page you left is dropped

// Common providers: fill in the server settings
const PRESETS = [
  ['Gmail / Google Workspace', { host: 'smtp.gmail.com', port: 587, encryption: 'tls' }, 'Use an App Password, not your normal Google password.'],
  ['Microsoft 365 / Outlook', { host: 'smtp.office365.com', port: 587, encryption: 'tls' }, ''],
  ['Amazon SES', { host: 'email-smtp.us-east-1.amazonaws.com', port: 587, encryption: 'tls' }, 'Change the region in the server name to yours. Use your SES SMTP username and password.'],
  ['SendGrid', { host: 'smtp.sendgrid.net', port: 587, encryption: 'tls', username: 'apikey' }, 'Username is "apikey"; the password is your SendGrid API key.'],
  ['Mailgun', { host: 'smtp.mailgun.org', port: 587, encryption: 'tls' }, ''],
  ['Zoho Mail', { host: 'smtp.zoho.com', port: 465, encryption: 'ssl' }, ''],
];

async function load() {
  const me = seq;
  try {
    const d = await api('/api/email/gateways');
    if (me !== seq) return;
    rows = d.data || [];
    workerOnline = d.workerOnline;
    list?.setBanner(rows.length && !workerOnline ? workerBanner : '');
  } catch (e) {
    if (me !== seq) return;
    list?.setBanner(errorBox(e, 'Could not load email gateways'));
  }
  list?.refresh();
}

export function mount(el) {
  seq += 1;
  list = listPage(el, {
    title: 'Email gateways',
    icon: 'server',
    newLabel: 'New gateway',
    onNew: () => edit(null),
    getData: () => rows,
    searchText: (g) => `${g.name} ${g.host} ${g.fromEmail} ${g.fromName || ''}`,
    empty: {
      icon: 'server', title: 'No email gateway yet',
      text: 'Add the SMTP server Qunosis sends email through, e.g. Gmail, Microsoft 365, Amazon SES or SendGrid.',
      steps: ['Pick <b>New gateway</b> and choose your provider', 'Enter the username and password from your provider', 'Click <b>Send test</b> to check it works'],
    },
    filters: [{ key: 'status', label: 'Status', options: [['active', 'On'], ['disabled', 'Off']], get: (g) => g.status }],
    initialSort: [{ column: 'name', dir: 'asc' }],
    onRefresh: load,
    columns: [
      { title: 'Name', field: 'name', minWidth: 200, widthGrow: 2, formatter: (c) => {
        const g = c.getRow().getData();
        return `<div class="cell-2l"><b>${esc(g.name)}${g.isDefault ? ' <span class="pill brand plain">Default</span>' : ''}</b><span class="small muted">${esc(g.host)}:${g.port}</span></div>`;
      } },
      { title: 'Sends as', field: 'fromEmail', minWidth: 200, widthGrow: 2, formatter: (c) => {
        const g = c.getRow().getData();
        return `<div class="cell-2l"><span>${esc(g.fromName || '—')}</span><span class="small muted">${esc(g.fromEmail)}</span></div>`;
      } },
      { title: 'Security', field: 'encryption', width: 130, formatter: (c) => ({ tls: 'STARTTLS', ssl: 'SSL/TLS', none: '<span class="pill warn">None</span>' }[c.getValue()] || esc(c.getValue())) },
      { title: 'Status', field: 'status', width: 100, formatter: (c) => (c.getValue() === 'active' ? '<span class="pill ok">On</span>' : '<span class="pill">Off</span>') },
      { title: 'Last test', field: 'lastTestedAt', width: 170, sorter: (a, b) => Date.parse(utc(a) || 0) - Date.parse(utc(b) || 0), formatter: (c) => {
        const g = c.getRow().getData();
        if (!g.lastTestedAt) return '<span class="faint">Not tested</span>';
        return `<span title="${esc(g.lastError || '')}">${g.lastTestOk ? '<span class="pill ok">Worked</span>' : '<span class="pill bad">Failed</span>'} <span class="small faint">${esc(fmtDate(utc(g.lastTestedAt)))}</span></span>`;
      } },
      { width: 110, actions: () => actionButtons([{ act: 'test', icon: 'send', title: 'Send a test email' }, { act: 'more', icon: 'more', title: 'More' }]) },
    ],
    onAction: (act, g, btn) => {
      const full = rows.find((x) => x.id === g.id) || g;
      if (act === 'test') test(full);
      if (act === 'edit') edit(full);
      if (act === 'more') {
        popupMenu(btn, [
          { label: 'Edit', icon: 'edit', onClick: () => edit(full) },
          { label: 'Send test email', icon: 'send', onClick: () => test(full) },
          !full.isDefault && full.status === 'active' && { label: 'Make default', icon: 'star', onClick: () => makeDefault(full) },
          { label: full.status === 'active' ? 'Turn off' : 'Turn on', icon: full.status === 'active' ? 'pause' : 'play', onClick: () => setStatus(full, full.status === 'active' ? 'disabled' : 'active') },
          { divider: true },
          { label: 'Delete', icon: 'trash', danger: true, onClick: () => remove(full) },
        ]);
      }
    },
    onRowClick: (g) => edit(rows.find((x) => x.id === g.id) || g),
  });
  load();
}

export function unmount() {
  seq += 1;
  list?.destroy();
  list = null;
}

function edit(g) {
  const v = g || { port: 587, encryption: 'tls', timeout: 20, status: 'active', isDefault: !rows.length };
  modal({
    title: g ? `Edit ${g.name}` : 'New email gateway',
    wide: true,
    body: `
      ${g ? '' : `<div class="field no-float"><span>Provider</span><div class="row" style="flex-wrap:wrap;gap:6px">${PRESETS.map(([n], i) => `<button type="button" class="btn sm" data-preset="${i}">${esc(n)}</button>`).join('')}</div><small data-preset-hint></small></div>`}
      <div class="grid2">
        ${field('name', 'Name <i class="req">*</i>', `<input class="input" name="name" maxlength="80" value="${esc(v.name || '')}" placeholder="e.g. Company Gmail" autocomplete="off">`)}
        ${field('host', 'SMTP server <i class="req">*</i>', `<input class="input mono" name="host" maxlength="190" value="${esc(v.host || '')}" placeholder="smtp.example.com" autocomplete="off" spellcheck="false">`)}
        ${field('encryption', 'Security', `<select class="input" name="encryption">${ENCRYPTION.map(([k, l]) => `<option value="${k}" ${v.encryption === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}
        ${field('port', 'Port <i class="req">*</i>', `<input class="input" name="port" type="number" min="1" max="65535" value="${esc(v.port)}">`)}
        ${field('username', 'Username', `<input class="input" name="username" maxlength="190" value="${esc(v.username || '')}" autocomplete="off" spellcheck="false">`)}
        ${field('password', 'Password', '<input class="input" name="password" type="password" maxlength="500" autocomplete="new-password">',
    g?.hasPassword ? 'A password is saved. Leave empty to keep it.' : 'Stored encrypted. Never shown again.')}
        ${field('fromEmail', 'From email <i class="req">*</i>', `<input class="input" name="fromEmail" type="email" maxlength="190" value="${esc(v.fromEmail || '')}" placeholder="noreply@yourcompany.com" autocomplete="off">`, 'Most providers only allow an address of the account you sign in with.')}
        ${field('fromName', 'From name', `<input class="input" name="fromName" maxlength="120" value="${esc(v.fromName || '')}" placeholder="Qunosis" autocomplete="off">`)}
        ${field('replyTo', 'Reply-to email', `<input class="input" name="replyTo" type="email" maxlength="190" value="${esc(v.replyTo || '')}" autocomplete="off">`)}
        ${field('timeout', 'Timeout (seconds)', `<input class="input" name="timeout" type="number" min="5" max="120" value="${esc(v.timeout || 20)}">`)}
      </div>
      ${g?.hasPassword ? '<label class="chk" style="margin:-4px 0 10px"><input type="checkbox" name="clearPassword"> Remove the saved password</label>' : ''}
      <div class="row" style="gap:18px;flex-wrap:wrap;margin-top:4px">
        <label class="row small"><span class="switch"><input type="checkbox" name="active" ${v.status !== 'disabled' ? 'checked' : ''}><span></span></span>On</label>
        ${g?.isDefault ? '<span class="pill brand plain">Default gateway</span>' : `<label class="chk"><input type="checkbox" name="isDefault" ${v.isDefault ? 'checked' : ''}> Default gateway (used when an email doesn't pick one)</label>`}
      </div>
      <div class="f-err-general banner bad hidden" style="margin-top:12px"></div>`,
    footer: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="go">${g ? 'Save' : 'Add gateway'}</button>`,
    onMount: (el, close) => {
      const $ = (n) => el.querySelector(`[name=${n}]`);
      // Security changes the usual port
      $('encryption').addEventListener('change', () => {
        const p = Number($('port').value);
        if ([25, 465, 587, 2525, 0].includes(p)) $('port').value = $('encryption').value === 'ssl' ? 465 : 587;
      });
      el.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
        const [name, cfg, hint] = PRESETS[Number(b.dataset.preset)];
        Object.entries(cfg).forEach(([k, val]) => { $(k).value = val; });
        if (!$('name').value) $('name').value = name;
        el.querySelector('[data-preset-hint]').textContent = hint;
        el.querySelectorAll('[data-preset]').forEach((x) => x.classList.toggle('primary', x === b));
        $('username').focus();
      }));
      el.querySelector('#go').addEventListener('click', async (e) => {
        const body = {
          name: $('name').value.trim(), host: $('host').value.trim().replace(/^smtps?:\/\//i, ''), port: Number($('port').value),
          encryption: $('encryption').value, username: $('username').value.trim(), fromEmail: $('fromEmail').value.trim(),
          fromName: $('fromName').value.trim(), replyTo: $('replyTo').value.trim(), timeout: Number($('timeout').value) || 20,
          status: $('active').checked ? 'active' : 'disabled',
        };
        if ($('password').value) body.password = $('password').value;
        if ($('clearPassword')?.checked) body.clearPassword = true;
        if ($('isDefault')?.checked) body.isDefault = true;
        const errs = {};
        if (!body.name) errs.name = ['Give it a name.'];
        if (!body.host) errs.host = ['Enter the SMTP server.'];
        if (!body.port) errs.port = ['Enter the port.'];
        if (!/^\S+@\S+\.\S+$/.test(body.fromEmail)) errs.fromEmail = ['Enter a valid email.'];
        if (Object.keys(errs).length) return showErrors(el, errs);
        e.target.disabled = true;
        try {
          const saved = await api(g ? `/api/email/gateways/${g.id}` : '/api/email/gateways', { method: g ? 'PATCH' : 'POST', body });
          close();
          toast(g ? 'Gateway saved' : 'Gateway added', 'ok');
          await load();
          if (!g) test(saved); // offer a test right away
        } catch (ex) { showErrors(el, ex.errors || {}, ex.errors ? '' : ex.message); e.target.disabled = false; }
        return null;
      });
      setTimeout(() => (g ? $('name') : el.querySelector('[data-preset]'))?.focus(), 0);
    },
  });
}

function test(g) {
  modal({
    title: `Test ${g.name}`,
    body: `<p class="muted" style="margin-top:0">Sends one email right away through <b>${esc(g.host)}:${g.port}</b>.</p>
      ${field('to', 'Send to', `<input class="input" name="to" type="email" value="${esc(currentUser()?.email || '')}" autocomplete="off">`)}
      <div data-result></div><div class="f-err-general banner bad hidden"></div>`,
    footer: '<button class="btn" data-close>Close</button><button class="btn primary" id="go">Send test</button>',
    onMount: (el) => {
      const go = el.querySelector('#go');
      const out = el.querySelector('[data-result]');
      go.addEventListener('click', async () => {
        const to = el.querySelector('[name=to]').value.trim();
        if (!/^\S+@\S+\.\S+$/.test(to)) return showErrors(el, { to: ['Enter a valid email.'] });
        showErrors(el, {});
        go.disabled = true;
        go.innerHTML = '<span class="spinner"></span> Sending…';
        out.innerHTML = '';
        try {
          const r = await api(`/api/email/gateways/${g.id}/test`, { method: 'POST', body: { to } });
          out.innerHTML = r.ok
            ? `<div class="banner ok">${icon('check')}<div><b>Sent</b>Check the inbox (and spam folder) of ${esc(to)}.</div></div>`
            : `<div class="banner bad">${icon('alert')}<div><b>It didn't work</b>${esc(r.error || 'The mail server refused the email.')}</div></div>`;
          load();
        } catch (ex) { showErrors(el, ex.errors || {}, ex.errors ? '' : ex.message); }
        go.disabled = false;
        go.textContent = 'Send again';
        return null;
      });
    },
  });
}

async function makeDefault(g) {
  try { await api(`/api/email/gateways/${g.id}/default`, { method: 'POST' }); toast(`${g.name} is now the default`, 'ok'); load(); } catch (e) { toast(e.message, 'bad'); }
}

async function setStatus(g, status) {
  try { await api(`/api/email/gateways/${g.id}`, { method: 'PATCH', body: { status } }); toast(status === 'active' ? 'Turned on' : 'Turned off', 'ok'); load(); } catch (e) { toast(e.message, 'bad'); }
}

function remove(g) {
  modal({
    title: 'Delete gateway?',
    body: `<p style="margin:0">Delete <b>${esc(g.name)}</b>? Emails waiting for it will use the default gateway instead.${g.isDefault ? ' Another gateway becomes the default.' : ''}</p>`,
    footer: '<button class="btn" data-close>Cancel</button><button class="btn danger-solid" id="go">Delete</button>',
    onMount: (el, close) => el.querySelector('#go').addEventListener('click', async () => {
      try { await api(`/api/email/gateways/${g.id}`, { method: 'DELETE' }); close(); toast('Gateway deleted', 'ok'); load(); } catch (e) { toast(e.message, 'bad'); }
    }),
  });
}
