// WhatsApp Business Accounts: shared table listing (search, filters, Sync, paging).
// Loaded from the API database; Sync reads Meta and saves.
import { api, esc, icon, statusPill, copyText, toast, modal, utc, errorBox } from '../core.js';
import { listPage, actionButtons, popupMenu, fmtDate } from '../ui/data-table.js';
import { openConnect, sourcePill } from '../connect.js';
import { can } from '../auth.js';

let list = null;
let rows = [];
let seq = 0;
const nameOf = (a) => a.label || a.name || `WABA ${a.id}`;
const onConnected = () => reload();

export async function mount(el) {
  const me = ++seq;
  el.innerHTML = '<div class="page"><div class="empty"><span class="spinner"></span> Loading accounts…</div></div>';
  try { await fetchRows(); } catch (e) {
    if (me === seq) el.innerHTML = `<div class="page">${errorBox(e, 'Could not load accounts')}</div>`;
    return;
  }
  if (me !== seq) return;
  list = listPage(el, {
    title: 'WhatsApp accounts',
    icon: 'wa',
    newLabel: 'Connect WhatsApp',
    onNew: can('accounts.create') ? () => openConnect() : null,
    onSync: async () => {
      await fetchRows(true);
      list?.refresh();
      setSynced();
      const bad = rows.filter((a) => a.error);
      if (bad.length) throw new Error(`${nameOf(bad[0])}: ${bad[0].hint || (typeof bad[0].error === 'string' ? bad[0].error : '') || 'could not reach this account'}`);
      return `Synced ${rows.length} account${rows.length === 1 ? '' : 's'} from WhatsApp`;
    },
    getData: () => rows,
    searchText: (a) => `${a.label || ''} ${a.name || ''} ${a.id} ${a.owner?.name || ''}`,
    empty: {
      icon: 'wa', title: 'No WhatsApp account connected',
      text: 'Connect your WhatsApp Business account to send messages, manage templates and reply to customers.',
      steps: ['Click <b>Connect WhatsApp</b>', 'Sign in with Facebook, or paste your account ID and access token', 'Your numbers, templates and flows appear here'],
    },
    filters: [
      { key: 'health', label: 'Status', options: [['ok', 'Working'], ['error', 'Needs attention']], get: (a) => (a.error ? 'error' : 'ok') },
      { key: 'webhooks', label: 'Webhooks', options: [['true', 'On'], ['false', 'Off']], get: (a) => !!a.webhookSubscribed },
    ],
    columns: [
      { title: 'Account', field: 'name', minWidth: 230, widthGrow: 3, formatter: (c) => {
        const a = c.getRow().getData();
        return `<div class="cell-2l"><div class="row" style="gap:6px"><b>${esc(nameOf(a))}</b>${a.primary ? '<span class="pill brand plain">Primary</span>' : ''}</div>
          <div class="small faint">WABA <span class="mono">${esc(a.id)}</span>${a.label && a.name ? ` · ${esc(a.name)}` : ''}</div></div>`;
      } },
      { title: 'Status', field: 'error', width: 150, formatter: (c) => {
        const a = c.getRow().getData();
        if (a.error) return `<span class="pill bad" title="${esc(a.hint || a.message || '')}">Needs attention</span>`;
        if (a.tokenStatus === 'invalid') return '<span class="pill bad" title="The saved token stopped working. Reconnect.">Token invalid</span>';
        if (a.tokenExpiresInDays != null && a.tokenExpiresInDays <= 14) return `<span class="pill warn" title="Reconnect before it expires">Token expires in ${Math.max(0, a.tokenExpiresInDays)}d</span>`;
        return statusPill(a.account_review_status || 'CONNECTED');
      } },
      { title: 'Numbers', field: 'phoneCount', width: 110, formatter: (c) => `<a href="#/phones">${c.getValue() ?? '—'}</a>` },
      { title: 'Templates', field: 'templates', width: 130, sorter: (x, y) => (x?.total || 0) - (y?.total || 0), formatter: (c) => {
        const t = c.getValue();
        return t ? `<a href="#/templates">${t.total}</a> <span class="small faint">${t.byStatus?.APPROVED || 0} approved</span>` : '—';
      } },
      { title: 'Flows', field: 'flowCount', width: 95, formatter: (c) => `<a href="#/flows">${c.getValue() ?? '—'}</a>` },
      { title: 'Verification', field: 'business_verification_status', width: 150, formatter: (c) => (c.getValue() ? statusPill(c.getValue()) : '—') },
      { title: 'Webhooks', field: 'webhookSubscribed', width: 115, formatter: (c) => (c.getValue() ? '<span class="pill ok">On</span>' : '<span class="pill">Off</span>') },
      { title: 'Source', field: 'source', width: 115, formatter: (c) => sourcePill(c.getRow().getData()) },
      { title: 'Synced', field: 'syncedAt', width: 165, sorter: (x, y) => Date.parse(utc(x) || 0) - Date.parse(utc(y) || 0), formatter: (c) => fmtDate(utc(c.getValue())) },
      { width: 150, actions: (a) => actionButtons([
        { act: 'sync', icon: 'refresh', title: 'Sync this account', kind: 'info' },
        can('accounts.edit') && { act: 'token', icon: 'key', title: a.error ? 'Reconnect' : 'Update token', kind: a.error ? 'bad' : 'ok' },
        { act: 'more', icon: 'more', title: 'More', kind: '' },
      ]) },
    ],
    onAction: (act, a, btn) => action(act, a, btn),
    onRowClick: (a) => details(a),
  });
  setSynced();
  document.addEventListener('wa-connected', onConnected);
}

export function unmount() {
  seq++;
  document.removeEventListener('wa-connected', onConnected);
  list?.destroy();
  list = null;
}

async function fetchRows(sync = false) {
  rows = (await api(`/api/accounts${sync ? '?sync=1' : ''}`)).data || [];
}

async function reload() {
  try { await fetchRows(); list?.refresh(); setSynced(); } catch (e) { toast(e.message, 'bad'); }
}

function setSynced() {
  const last = rows.map((a) => a.syncedAt).filter(Boolean).sort().pop();
  list?.setSynced(last || null);
}

// ---------------------------------------------------------------------------
// Details modal (click a row)
// ---------------------------------------------------------------------------
const when = (s) => (s ? fmtDate(utc(s)) : '—');
const words = (s) => (s ? esc(String(s).replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase())) : '—');
const copyable = (v) => (v ? `<span class="mono copy" data-copy="${esc(v)}" title="Copy">${esc(v)}</span>` : '—');
const row = (k, v) => `<dt>${k}</dt><dd>${v}</dd>`;

export function details(a) {
  const t = a.templates || { total: 0, byStatus: {} };
  const byStatus = Object.entries(t.byStatus || {}).map(([s, n]) => `${statusPill(s)} <span class="small">${n}</span>`).join(' ');
  const small = (act, ic, label) => `<button class="btn sm" data-dact="${act}">${icon(ic)} ${label}</button>`;
  const body = `
    ${a.error ? errorBox(a, 'This account needs attention') : ''}
    <div class="row" style="gap:12px;margin-bottom:14px">
      <div class="waba-logo">${icon('wa')}</div>
      <div class="grow"><div class="row" style="gap:6px"><b style="font-size:16px">${esc(nameOf(a))}</b>${a.primary ? '<span class="pill brand plain">Primary</span>' : (can('accounts.edit') ? small('primary', 'check', 'Make primary') : '')}</div>
        <div class="small muted">WABA ID ${copyable(a.id)}</div></div>
      ${a.error ? '<span class="pill bad">Needs attention</span>' : statusPill(a.account_review_status || 'CONNECTED')}
    </div>
    <div class="detail-stats">
      <div><div class="k">Phone numbers</div><div class="v"><a href="#/phones" data-close>${a.phoneCount ?? 0}</a></div></div>
      <div><div class="k">Templates</div><div class="v"><a href="#/templates" data-close>${t.total}</a></div><div class="small faint">${t.byStatus?.APPROVED || 0} approved</div></div>
      <div><div class="k">Flows</div><div class="v"><a href="#/flows" data-close>${a.flowCount ?? 0}</a></div></div>
      <div><div class="k">Webhooks</div><div class="v" style="font-size:15px;margin-top:6px">${a.webhookSubscribed ? '<span class="pill ok">On</span>' : `<span class="pill">Off</span> ${can('accounts.edit') && !a.error ? small('webhooks', 'activity', 'Turn on') : ''}`}</div></div>
    </div>
    ${byStatus ? `<div style="margin-top:10px;display:flex;gap:6px;flex-wrap:wrap;align-items:center"><span class="small muted">Templates by status:</span> ${byStatus}</div>` : ''}

    <div class="detail-h">Business</div>
    <dl class="detail-grid">
      ${row('Business name', esc(a.name || '—'))}
      ${row('Name in Qunosis', esc(a.label || '—'))}
      ${row('Account review', a.account_review_status ? statusPill(a.account_review_status) : '—')}
      ${row('Business verification', a.business_verification_status ? statusPill(a.business_verification_status) : '—')}
      ${row('Ownership', words(a.ownership_type))}
      ${row('Currency', esc(a.currency || '—'))}
      ${row('Time zone ID', esc(a.timezone_id || '—'))}
      ${row('Template namespace', copyable(a.message_template_namespace))}
    </dl>

    <div class="detail-h">Connection</div>
    <dl class="detail-grid">
      ${row('Connected with', sourcePill(a))}
      ${row('Connected on', when(a.connectedAt))}
      ${row('Owner', esc(a.owner?.name || '—'))}
      ${row('Access token', `${a.tokenStatus === 'valid' ? '<span class="pill ok">Valid</span>' : a.tokenStatus === 'invalid' ? '<span class="pill bad">Invalid</span>' : '<span class="pill">Not checked</span>'} <span class="small faint">checked ${when(a.tokenCheckedAt)}</span>`)}
      ${row('Token type', esc({ SYSTEM_USER: 'System user (long-lived)', USER: 'User token', PAGE: 'Page token', APP: 'App token' }[a.tokenType] || a.tokenType || '—'))}
      ${row('Token expires', tokenExpiry(a))}
      ${row('Webhooks', a.webhookSubscribed ? 'On: replies and status updates arrive here' : 'Off: replies won\'t arrive here')}
      ${row('Account synced', when(a.syncedAt))}
      ${row('Templates synced', when(a.templatesSyncedAt))}
      ${row('Flows synced', when(a.flowsSyncedAt))}
      ${row('Qunosis ID', copyable(a.uuid))}
    </dl>
    <p class="small faint" style="margin:14px 0 0">The access token is stored encrypted and never shown.</p>`;
  const btn = (act, ic, label, cls = '') => `<button class="btn ${cls}" data-dact="${act}">${icon(ic)} ${label}</button>`;
  modal({
    title: 'WhatsApp account',
    wide: true,
    body,
    footer: `${can('accounts.delete') ? btn('disconnect', 'unlink', 'Disconnect', 'danger') : ''}
      ${can('accounts.edit') ? btn('token', 'key', a.error ? 'Reconnect' : 'Update token') : ''}
      ${btn('check', 'shield', 'Check token')}
      ${btn('sync', 'refresh', 'Sync', 'primary')}`,
    onMount: (m, close) => {
      m.querySelectorAll('[data-copy]').forEach((x) => x.addEventListener('click', () => copyText(x.dataset.copy)));
      m.querySelectorAll('[data-dact]').forEach((b) => b.addEventListener('click', async () => {
        const act = b.dataset.dact;
        if (['token', 'disconnect'].includes(act)) { close(); action(act, a, null); return; }
        b.disabled = true;
        b.innerHTML = '<span class="spinner"></span>';
        await action(act, a, null);
        close();
        // Reopen with fresh data
        const fresh = rows.find((x) => x.uuid === a.uuid);
        if (fresh && list) details(fresh);
      }));
    },
  });
}

function action(act, a, btn) {
  const name = nameOf(a);
  if (act === 'token') return openConnect('manual', { wabaId: a.id, label: a.label || '', reconnect: true });
  if (act === 'sync') return run(btn, async () => {
    const r = await api(`/api/accounts/${a.uuid}/sync`, { method: 'POST' });
    const errs = Object.values(r.syncErrors || {});
    if (errs.length) throw new Error(errs[0].hint || errs[0].message);
    return `${name} synced`;
  });
  if (act === 'disconnect') return disconnect(a, name);
  if (act === 'check') return run(btn, async () => {
    const r = await api(`/api/accounts/${a.uuid}/check-token`, { method: 'POST' });
    if (r.tokenStatus !== 'valid') throw new Error('The token no longer works. Use Reconnect to save a fresh one.');
    return r.tokenExpiresInDays != null ? `Token works · expires in ${r.tokenExpiresInDays} days` : 'Token works and does not expire';
  });
  if (act === 'primary') return run(btn, async () => {
    await api(`/api/accounts/${a.uuid}`, { method: 'PATCH', body: { primary: true } });
    return `${name} is now the primary account`;
  });
  if (act === 'webhooks') return run(btn, async () => {
    const r = await api(`/api/accounts/${a.uuid}/webhooks`, { method: 'POST' });
    if (!r.subscribed) throw new Error('Meta did not accept the webhook subscription');
    return 'Webhooks turned on for this account';
  });
  if (act === 'more') {
    popupMenu(btn, [
      { label: 'Copy WABA ID', icon: 'copy', onClick: () => copyText(a.id) },
      { label: 'View details', icon: 'eye', onClick: () => details(a) },
      { label: 'Check token', icon: 'shield', onClick: () => action('check', a, btn) },
      can('accounts.edit') && !a.primary && { label: 'Make primary', icon: 'check', onClick: () => action('primary', a, btn) },
      can('accounts.edit') && !a.webhookSubscribed && !a.error && { label: 'Turn on webhooks', icon: 'activity', onClick: () => action('webhooks', a, btn) },
      { label: 'Phone numbers', icon: 'phone', onClick: () => { location.hash = '#/phones'; } },
      can('accounts.delete') && { divider: true },
      can('accounts.delete') && { label: 'Disconnect', icon: 'unlink', danger: true, onClick: () => disconnect(a, name) },
    ]);
  }
  return null;
}

// Run an account action, then reload the list (and the status chip)
async function run(btn, fn) {
  if (btn) btn.disabled = true;
  try {
    toast(await fn(), 'ok');
    await reload();
    document.dispatchEvent(new CustomEvent('wa-connected'));
  } catch (e) {
    toast(e.hint || e.message, 'bad');
  } finally {
    if (btn) btn.disabled = false;
  }
}

function disconnect(a, name) {
  modal({
    title: 'Disconnect account?',
    body: `<p style="margin:0 0 10px"><b>${esc(name)}</b> will be removed from Qunosis Connect and its saved token deleted. Webhooks for it stop.</p>
      <p class="small muted" style="margin:0">Chats, templates and flows stay saved and come back if you connect it again. Nothing changes in your Meta account.</p>`,
    footer: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="dc-go">Disconnect</button>',
    onMount: (m, close) => m.querySelector('#dc-go').addEventListener('click', async (e) => {
      e.target.disabled = true;
      try {
        await api(`/api/accounts/${a.uuid}`, { method: 'DELETE' });
        close(); toast('Account disconnected');
        document.dispatchEvent(new CustomEvent('wa-connected'));
      } catch (ex) { toast(ex.message, 'bad'); e.target.disabled = false; }
    }),
  });
}

function tokenExpiry(a) {
  if (!a.tokenCheckedAt) return '<span class="faint">Check the token to find out</span>';
  if (!a.tokenExpiresAt) return 'Never';
  const d = a.tokenExpiresInDays;
  const kind = d == null ? '' : d <= 3 ? 'bad' : d <= 14 ? 'warn' : 'ok';
  return `${esc(fmtDate(utc(a.tokenExpiresAt)))} ${d != null ? `<span class="pill ${kind}">${d <= 0 ? 'Expired' : `${d} days left`}</span>` : ''}`;
}
