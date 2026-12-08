// Phone numbers of every connected account: shared table listing (search,
// filters, Sync, paging). Loaded from the API database; Sync reads Meta and saves.
import { api, esc, statusPill, copyText, toast, errorBox, icon, modal } from '../core.js';
import { showErrors, field } from '../ui/forms.js';
import { listPage, actionButtons, popupMenu } from '../ui/data-table.js';
import { openConnect } from '../connect.js';
import { can } from '../auth.js';

const QUALITY = { GREEN: ['#1f9d55', 'High'], YELLOW: ['#c27c0e', 'Medium'], RED: ['#d23b3b', 'Low'], UNKNOWN: ['#9a9aa2', 'Unknown'] };
const QUALITY_HELP = {
  GREEN: 'Customers are happy with your messages.',
  YELLOW: 'Some customers blocked or reported your messages. Send fewer, more relevant messages.',
  RED: 'Many customers blocked or reported your messages. Your messaging limit may go down.',
  UNKNOWN: 'Meta has not rated this number yet. A rating comes once it has sent messages.',
};
// Messaging limit: how many different customers you can start a conversation with
// (send a template to) in a rolling 24 hours. Meta now sets it per business portfolio.
const TIERS = {
  TIER_50: [50, '50'], TIER_250: [250, '250'], TIER_1K: [1000, '1,000'], TIER_2K: [2000, '2,000'], TIER_10K: [10000, '10,000'],
  TIER_100K: [100000, '100,000'], TIER_UNLIMITED: [Infinity, 'Unlimited'], TIER_NOT_SET: [0, 'Not set yet'],
};
const LIMIT_HELP = 'How many different customers you can start a conversation with (send a template to) in 24 hours. Replies to customers who message you first don\'t count. Meta sets one limit for your whole business portfolio and raises it as you send good-quality messages.';
const tierText = (t) => (TIERS[t] ? TIERS[t][1] : (t ? lower(t) : ''));
const limitCell = (t) => {
  if (!t) return '<span class="faint" title="Press Sync to read it from WhatsApp">—</span>';
  const txt = tierText(t);
  return `<span class="limit-cell" title="${esc(LIMIT_HELP)}"><b>${esc(txt)}</b>${TIERS[t] && t !== 'TIER_UNLIMITED' && t !== 'TIER_NOT_SET' ? '<span class="small faint"> customers / 24 h</span>' : ''}</span>`;
};
const qualityCell = (q) => {
  const [color, label] = QUALITY[q] || QUALITY.UNKNOWN;
  return `<span class="quality" title="${esc(QUALITY_HELP[q] || QUALITY_HELP.UNKNOWN)}"><i style="background:${color}"></i>${label}</span>`;
};
const lower = (s) => String(s || '').replace(/_/g, ' ').toLowerCase();

let list = null;
let rows = [];
let groups = [];
let current = null;
let seq = 0;
const onConnected = () => reload();

export async function mount(el) {
  const me = ++seq;
  el.innerHTML = '<div class="page"><div class="empty"><span class="spinner"></span> Loading phone numbers…</div></div>';
  try { await fetchRows(); } catch (e) {
    if (me === seq) el.innerHTML = `<div class="page">${errorBox(e, 'Could not load phone numbers')}</div>`;
    return;
  }
  if (me !== seq) return;
  const accounts = () => groups.map((g) => [g.account, g.label || g.name || g.wabaId]);
  list = listPage(el, {
    title: 'Phone numbers',
    icon: 'phone',
    newLabel: 'Connect WhatsApp',
    onNew: can('accounts.create') && !groups.length ? () => openConnect() : null,
    onSync: async () => {
      await fetchRows(true);
      afterLoad();
      return `Synced ${rows.length} phone number${rows.length === 1 ? '' : 's'} from WhatsApp`;
    },
    getData: () => rows,
    searchText: (n) => `${n.display_phone_number || ''} ${(n.display_phone_number || '').replace(/\D/g, '')} ${n.verified_name || ''} ${n.accountName} ${n.id}`,
    empty: groups.length
      ? { icon: 'phone', title: 'No phone numbers yet', text: 'Add a number in WhatsApp Manager, then press <b>Sync</b>.' }
      : { icon: 'phone', title: 'No phone numbers yet', text: 'Phone numbers come from your WhatsApp Business account. Connect one to see its numbers, quality rating and limits here.' },
    filters: [
      groups.length > 1 && { key: 'account', label: 'Account', options: accounts(), get: (n) => n.account },
      { key: 'quality', label: 'Quality', options: Object.entries(QUALITY).map(([k, [, l]]) => [k, l]), get: (n) => n.quality_rating || 'UNKNOWN' },
      { key: 'limit', label: 'Messaging limit', options: Object.keys(TIERS).filter((t) => rows.some((n) => n.messaging_limit_tier === t)).map((t) => [t, tierText(t)]), get: (n) => n.messaging_limit_tier || '' },
      { key: 'sending', label: 'Sending number', options: [['true', 'Yes'], ['false', 'No']], get: (n) => !!n.isDefault },
    ].filter(Boolean),
    columns: [
      { title: 'Number', field: 'display_phone_number', minWidth: 210, widthGrow: 2, formatter: (c) => {
        const n = c.getRow().getData();
        const pill = n.isDefault ? `<span class="pill ${n.id === current ? 'brand' : 'plain'}" title="${n.id === current ? 'Your messages go out from this number' : 'Sending number for its account'}">Sending number</span>` : '';
        return `<div class="cell-2l"><div class="row" style="gap:6px"><b>${esc(n.display_phone_number || n.id)}</b>${pill}</div>
          <div class="small faint">${esc(lower(n.platform_type))}${n.is_official_business_account ? ' · ✓ Official business' : ''}</div></div>`;
      } },
      { title: 'Quality rating', field: 'quality_rating', width: 140, formatter: (c) => qualityCell(c.getValue()),
        sorter: (a, b) => ['RED', 'YELLOW', 'UNKNOWN', 'GREEN'].indexOf(a || 'UNKNOWN') - ['RED', 'YELLOW', 'UNKNOWN', 'GREEN'].indexOf(b || 'UNKNOWN') },
      { title: 'Messaging limit', field: 'messaging_limit_tier', width: 190, formatter: (c) => limitCell(c.getValue()),
        sorter: (a, b) => (TIERS[a]?.[0] ?? -1) - (TIERS[b]?.[0] ?? -1) },
      { title: 'Verified name', field: 'verified_name', minWidth: 170, widthGrow: 2, formatter: (c) => {
        const n = c.getRow().getData();
        return `<div class="cell-2l">${esc(n.verified_name || '—')}${n.name_status ? `<div class="small faint">Name ${esc(lower(n.name_status))}</div>` : ''}</div>`;
      } },
      { title: 'Account', field: 'accountName', minWidth: 160, widthGrow: 1, formatter: (c) => `<a href="#/accounts">${esc(c.getValue())}</a>` },
      { title: 'Status', field: 'status', width: 150, formatter: (c) => {
        const n = c.getRow().getData();
        return statusPill(n.status || n.code_verification_status);
      } },
      { title: 'Phone number ID', field: 'id', width: 190, formatter: (c) => `<span class="mono small">${esc(c.getValue())}</span>` },
      { width: 150, actions: (n) => actionButtons([
        { act: 'copy', icon: 'copy', title: 'Copy phone number ID', kind: 'info' },
        can('phones.edit') && !n.isDefault && { act: 'default', icon: 'send', title: 'Use for sending', kind: 'ok' },
        { act: 'more', icon: 'more', title: 'More', kind: '' },
      ]) },
    ],
    onAction: (act, n, btn) => {
      if (act === 'copy') copyText(n.id);
      if (act === 'default') makeDefault(n, btn);
      if (act === 'more') {
        popupMenu(btn, [
          { label: 'Details', icon: 'eye', onClick: () => details(n) },
          { label: 'Copy phone number ID', icon: 'copy', onClick: () => copyText(n.id) },
          { label: 'Copy number', icon: 'copy', onClick: () => copyText((n.display_phone_number || '').replace(/\D/g, '')) },
          can('phones.edit') && !n.isDefault && { label: 'Use for sending', icon: 'send', onClick: () => makeDefault(n, btn) },
          can('phones.edit') && { label: n.status === 'CONNECTED' ? 'Register again (set PIN)' : 'Register number', icon: 'key', onClick: () => registerNumber(n) },
          { label: 'WhatsApp account', icon: 'wa', onClick: () => { location.hash = '#/accounts'; } },
        ]);
      }
    },
    onRowClick: (n) => details(n),
  });
  afterLoad();
  document.addEventListener('wa-connected', onConnected);
}

export function unmount() {
  seq++;
  document.removeEventListener('wa-connected', onConnected);
  list?.destroy();
  list = null;
}

async function fetchRows(sync = false) {
  const res = await api(`/api/phone-numbers${sync ? '?sync=1' : ''}`);
  groups = res.data || [];
  current = res.currentPhoneNumberId || null;
  rows = groups.flatMap((g) => (g.numbers || []).map((n) => ({
    ...n, account: g.account, accountName: g.label || g.name || g.wabaId, accountPrimary: g.primary,
  })));
}

function afterLoad() {
  list?.refresh();
  const last = groups.map((g) => g.syncedAt).filter(Boolean).sort().pop();
  list?.setSynced(last || null);
  // Accounts Meta could not be read: say so above the table
  const bad = groups.filter((g) => g.error);
  list?.setBanner(bad.length ? `<div class="banner warn">${icon('alert')}<div><b>Could not load numbers for ${bad.map((g) => esc(g.label || g.name || g.wabaId)).join(', ')}</b>${esc(bad[0].hint || (typeof bad[0].error === 'string' ? bad[0].error : '') || '')} Open <a href="#/accounts">WhatsApp accounts</a> to reconnect.</div></div>` : '');
}

async function reload() {
  try { await fetchRows(); afterLoad(); } catch (e) { toast(e.message, 'bad'); }
}

async function makeDefault(n, btn) {
  if (btn) btn.disabled = true;
  try {
    await api(`/api/phone-numbers/${n.uuid}`, { method: 'PATCH', body: { default: true } });
    toast('Sending number changed', 'ok');
    document.dispatchEvent(new CustomEvent('wa-connected'));
  } catch (e) { toast(e.message, 'bad'); } finally { if (btn) btn.disabled = false; }
}

// Register the number for the Cloud API (needed once after Embedded Signup, or to change the 2-step PIN)
function registerNumber(n) {
  modal({
    title: `Register ${n.display_phone_number || 'number'}`,
    body: `<p class="muted" style="margin-top:0">Registering turns the number on for sending and receiving through Qunosis. Pick a 6-digit PIN: it becomes the number's two-step verification PIN. Keep it safe; Meta asks for it if the number is moved.</p>
      ${field('pin', '6-digit PIN', '<input class="input" name="pin" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" placeholder="••••••">')}
      ${field('pin2', 'Repeat PIN', '<input class="input" name="pin2" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" placeholder="••••••">')}
      <div class="f-err-general banner bad hidden"></div>`,
    footer: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="rg-go">Register</button>',
    onMount: (el, close) => {
      el.querySelectorAll('input').forEach((i) => i.addEventListener('input', () => { i.value = i.value.replace(/\D/g, ''); }));
      el.querySelector('#rg-go').addEventListener('click', async (e) => {
        const pin = el.querySelector('[name=pin]').value;
        if (!/^\d{6}$/.test(pin)) return showErrors(el, { pin: ['Enter exactly 6 digits.'] });
        if (pin !== el.querySelector('[name=pin2]').value) return showErrors(el, { pin2: ["The PINs don't match."] });
        e.target.disabled = true;
        try {
          await api(`/api/phone-numbers/${n.uuid}/register`, { method: 'POST', body: { pin } });
          close();
          toast('Number registered', 'ok');
          reload();
        } catch (ex) { showErrors(el, ex.errors || {}, ex.errors ? '' : (ex.hint || ex.message)); e.target.disabled = false; }
        return null;
      });
      setTimeout(() => el.querySelector('[name=pin]').focus(), 0);
    },
  });
}

// Click a row: the number's limit, rating and status, with what each one means
function details(n) {
  const dl = (k, v) => `<dt>${k}</dt><dd>${v}</dd>`;
  const q = n.quality_rating || 'UNKNOWN';
  modal({
    title: n.display_phone_number || 'Phone number',
    body: `
      <div class="phone-kpis">
        <div class="phone-kpi"><span class="small muted">Messaging limit</span>${n.messaging_limit_tier ? `<b>${esc(tierText(n.messaging_limit_tier))}</b>${TIERS[n.messaging_limit_tier] && !['TIER_UNLIMITED', 'TIER_NOT_SET'].includes(n.messaging_limit_tier) ? '<span class="small muted">customers / 24 h</span>' : ''}` : '<b class="faint">—</b><span class="small muted">Press Sync to read it</span>'}</div>
        <div class="phone-kpi"><span class="small muted">Quality rating</span><b>${qualityCell(q)}</b></div>
      </div>
      <p class="small muted" style="margin:0 0 6px">${esc(LIMIT_HELP)}</p>
      <p class="small muted" style="margin:0 0 14px">${esc(QUALITY_HELP[q] || QUALITY_HELP.UNKNOWN)}</p>
      <dl class="detail-grid">
        ${dl('Verified name', `${esc(n.verified_name || '—')}${n.name_status ? ` <span class="small faint">(${esc(lower(n.name_status))})</span>` : ''}`)}
        ${dl('Status', statusPill(n.status || n.code_verification_status))}
        ${dl('Throughput', n.throughput?.level ? `${esc(lower(n.throughput.level))} <span class="small faint">(messages per second)</span>` : '—')}
        ${dl('Account', esc(n.accountName))}
        ${dl('Sending number', n.isDefault ? 'Yes' : 'No')}
        ${dl('Phone number ID', `<span class="mono small">${esc(n.id)}</span>`)}
      </dl>`,
    footer: '<button class="btn" data-close>Close</button>',
  });
}
