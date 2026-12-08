// Campaigns (broadcasts): send one approved template to many contacts.
//   #/campaigns            list
//   #/campaigns/new        editor
//   #/campaigns/<id>       report (or the editor while it is a draft)
//   #/campaigns/<id>/edit  editor
import { api, page, esc, icon, toast, modal, utc, errorBox } from '../core.js';
import { listPage, actionButtons, popupMenu, fmtDate } from '../ui/data-table.js';
import { can } from '../auth.js';
import { showErrors, field } from '../ui/forms.js';

const STATUS = {
  draft: ['Draft', 'info'], scheduled: ['Scheduled', 'warn'], sending: ['Sending', 'ok'], paused: ['Paused', 'warn'],
  completed: ['Completed', 'ok'], cancelled: ['Cancelled', 'plain'], failed: ['Failed', 'bad'],
};
const RSTATUS = { pending: ['Waiting', 'plain'], sending: ['Sending', 'info'], accepted: ['Sent', 'info'], sent: ['Sent', 'info'], delivered: ['Delivered', 'ok'], read: ['Read', 'ok'], failed: ['Failed', 'bad'], skipped: ['Skipped', 'plain'] };
const pill = (s, map = STATUS) => `<span class="pill ${map[s]?.[1] || 'plain'}">${esc(map[s]?.[0] || s)}</span>`;
const n = (v) => Number(v || 0).toLocaleString();
const BASE_FIELDS = [['first_name', 'First name'], ['name', 'Full name'], ['phone', 'Phone number'], ['email', 'Email']];
const workerBanner = `<div class="banner warn">${icon('alert')}<div><b>Sending is paused</b>Scheduled and large campaigns will continue automatically when the background sender is back. If this doesn't clear in a few minutes, contact Qunosis support.</div></div>`;

// Bumps on every mount/unmount. Each load remembers the value it started with and stops
// if it changed (you opened another page, or another campaign, before it finished).
let seq = 0;
let list = null;
let rows = [];
let timer = null;

export async function mount(el, { params = [] } = {}) {
  const me = ++seq;
  const [id, sub] = params;
  if (id === 'new') return editor(el, null);
  if (id) {
    let c;
    try { c = await api(`/api/campaigns/${id}`); } catch (e) { el.innerHTML = page({ back: { href: '#/campaigns', label: 'Campaigns' }, title: 'Campaign', body: errorBox(e, 'Could not open the campaign') }); return null; }
    if (me !== seq) return null;
    if (sub === 'edit' || (c.status === 'draft' && can('campaigns.edit'))) return editor(el, c);
    return report(el, c);
  }
  return listView(el);
}

export function unmount() {
  seq++;
  clearInterval(timer);
  timer = null;
  list?.destroy();
  list = null;
}

// ---- List --------------------------------------------------------------------

async function loadList() {
  const me = seq;
  try {
    const r = await api('/api/campaigns');
    rows = r.data;
    const busy = rows.some((c) => ['sending', 'scheduled'].includes(c.status));
    list?.setBanner(busy && !r.workerOnline ? workerBanner : '');
  } catch (e) {
    list?.setBanner(errorBox(e, 'Could not load campaigns'));
  }
  if (me === seq) list?.refresh();
}

function listView(el) {
  list = listPage(el, {
    title: 'Campaigns',
    icon: 'megaphone',
    newLabel: 'New campaign',
    onNew: can('campaigns.create') ? () => { location.hash = '#/campaigns/new'; } : null,
    getData: () => rows.map((c) => ({ ...c, tpl: c.template?.name || '', sent: c.stats.sent, when: c.startedAt || c.scheduledAt || c.createdAt })),
    searchText: (c) => `${c.name} ${c.tpl} ${c.status}`,
    empty: {
      icon: 'megaphone', title: 'No campaigns yet',
      text: 'Send an approved template to many contacts at once: offers, reminders, updates.',
      steps: ['Add or import <a href="#/contacts">contacts</a> and tag them', 'Pick an approved template and fill in its variables', 'Choose who gets it, then send now or schedule'],
    },
    filters: [{ key: 'status', label: 'Status', options: Object.entries(STATUS).map(([k, [l]]) => [k, l]), get: (c) => c.status }],
    initialSort: [{ column: 'when', dir: 'desc' }],
    onRefresh: loadList,
    onRowClick: (c) => { location.hash = `#/campaigns/${c.id}`; },
    columns: [
      { title: 'Campaign', field: 'name', minWidth: 220, widthGrow: 3, formatter: (cell) => {
        const c = cell.getRow().getData();
        return `<div class="cell-2l"><b>${esc(c.name)}</b><span class="small muted">${esc(c.tpl)}${c.account ? ` · ${esc(c.account.name)}` : ''}</span></div>`;
      } },
      { title: 'Status', field: 'status', width: 120, formatter: (cell) => pill(cell.getValue()) },
      { title: 'Audience', field: 'audience', width: 170, headerSort: false, formatter: (cell) => esc(audienceText(cell.getValue())) },
      { title: 'Progress', field: 'sent', width: 170, formatter: (cell) => progress(cell.getRow().getData().stats, true) },
      { title: 'Read', field: 'stats', width: 90, headerSort: false, formatter: (cell) => { const s = cell.getValue(); return s.sent ? `${Math.round((s.read / s.sent) * 100)}%` : '<span class="faint">—</span>'; } },
      { title: 'When', field: 'when', width: 160, sorter: (a, b) => Date.parse(utc(a)) - Date.parse(utc(b)), formatter: (cell) => {
        const c = cell.getRow().getData();
        const lbl = c.startedAt ? '' : c.scheduledAt ? '<span class="small muted">Scheduled </span>' : '<span class="small muted">Created </span>';
        return `${lbl}${fmtDate(utc(cell.getValue()))}`;
      } },
      { width: 110, actions: (c) => actionButtons([
        { act: 'open', icon: 'eye', title: 'Open', kind: '' },
        (can('campaigns.create') || can('campaigns.delete')) && { act: 'more', icon: 'more', title: 'More', kind: '' },
      ]) },
    ],
    onAction: (act, c, btn) => {
      if (act === 'open') location.hash = `#/campaigns/${c.id}`;
      if (act === 'more') {
        popupMenu(btn, [
          can('campaigns.create') && { label: 'Duplicate', icon: 'copy', onClick: () => duplicate(c) },
          can('campaigns.delete') && !['sending', 'paused'].includes(c.status) && { label: 'Delete', icon: 'trash', danger: true, onClick: () => remove(c, loadList) },
        ]);
      }
    },
  });
  loadList();
  clearInterval(timer);
  timer = setInterval(() => { if (!document.hidden && rows.some((c) => c.status === 'sending')) loadList(); }, 8000);
  return null;
}

function audienceText(a) {
  if (!a || a.all || !a.tags?.length) return 'All contacts';
  return `Tagged ${a.tags.join(a.match === 'all' ? ' + ' : ' or ')}`;
}

function progress(s, compact = false) {
  const done = s.sent + s.failed + s.skipped;
  const pct = s.total ? Math.round((done / s.total) * 100) : 0;
  return `<div class="prog ${compact ? 'sm' : ''}" title="${n(done)} of ${n(s.total)} handled"><div class="prog-bar"><span style="width:${pct}%"></span></div><span class="small">${n(s.sent)} / ${n(s.total)}</span></div>`;
}

async function duplicate(c) {
  try {
    const d = await api(`/api/campaigns/${c.id}/duplicate`, { method: 'POST' });
    toast('Copy created', 'ok');
    location.hash = `#/campaigns/${d.id}`;
  } catch (e) { toast(e.message, 'bad'); }
}

function remove(c, after) {
  modal({
    title: 'Delete campaign?',
    body: `<p style="margin:0"><b>${esc(c.name)}</b> and its report will be deleted. Messages already sent stay in the chats.</p>`,
    footer: '<button class="btn" data-close>Cancel</button><button class="btn danger-solid" id="cm-del">Delete</button>',
    onMount: (el, close) => el.querySelector('#cm-del').addEventListener('click', async (e) => {
      e.target.disabled = true;
      try { await api(`/api/campaigns/${c.id}`, { method: 'DELETE' }); close(); toast('Campaign deleted'); after(); } catch (ex) { toast(ex.message, 'bad'); e.target.disabled = false; }
    }),
  });
}

// ---- Editor ------------------------------------------------------------------

const comp = (t, type) => t?.components?.find((x) => x.type === type);
const bodyVars = (t) => [...new Set((comp(t, 'BODY')?.text || '').match(/\{\{\d+\}\}/g) || [])].length;
const headerFormat = (t) => (comp(t, 'HEADER')?.format || '').toUpperCase();

async function editor(el, c) {
  const me = seq;
  el.innerHTML = page({ back: { href: '#/campaigns', label: 'Campaigns' }, title: c ? esc(c.name) : 'New campaign', body: '<div class="card"><div class="card-b"><div class="skeleton" style="width:50%"></div></div></div>' });
  let accounts = [];
  let meta = { tags: [], fields: [] };
  try {
    [accounts, meta] = await Promise.all([api('/api/accounts').then((r) => r.data || []), api('/api/contacts/meta').catch(() => meta)]);
  } catch (e) { el.querySelector('.page-body').innerHTML = errorBox(e); return; }
  if (me !== seq) return;
  if (!accounts.length) {
    el.querySelector('.page-body').innerHTML = `<div class="banner warn">${icon('wa')}<div><b>Connect WhatsApp first</b>Campaigns are sent from a connected WhatsApp Business account. Use <b>Connect WhatsApp</b> at the top right.</div></div>`;
    return;
  }
  const st = {
    name: c?.name || '',
    account: c?.account?.id || (accounts.find((a) => a.primary) || accounts[0]).uuid,
    phone: c?.phone?.id || '',
    template: c?.template?.name ? { name: c.template.name, language: c.template.language } : null,
    variables: c?.variables || [],
    header: c?.header || {},
    audience: c?.audience || { all: true, tags: [], match: 'any' },
  };
  let templates = [];
  let phones = [];
  const fields = [...BASE_FIELDS, ...meta.fields.map((f) => [f, f.replace(/_/g, ' ')])];
  const editable = !c || ['draft', 'scheduled'].includes(c.status);

  el.innerHTML = page({
    back: { href: c && c.status !== 'draft' ? `#/campaigns/${c.id}` : '#/campaigns', label: 'Back' },
    title: c ? `Edit ${esc(c.name)}` : 'New campaign',
    sub: c?.status === 'scheduled' ? `Scheduled for ${esc(fmtDate(utc(c.scheduledAt)))}. Saving changes puts it back to draft until you schedule it again.` : 'Send one approved template to many contacts.',
    actions: c && c.status === 'draft' ? `<button class="btn ghost" data-more>${icon('more')}</button>` : '',
    body: `<div class="cmp-grid">
      <div class="cmp-form">
        <div class="card"><div class="card-h"><h3>1. Basics</h3></div><div class="card-b">
          ${field('name', 'Campaign name <i class="req">*</i>', `<input class="input" name="name" maxlength="120" value="${esc(st.name)}" placeholder="e.g. Diwali offer 2026">`, 'Only your team sees this.')}
          <div class="grid2">
            ${field('account', 'WhatsApp account', `<select class="input" name="account" ${accounts.length < 2 ? 'disabled' : ''}>${accounts.map((a) => `<option value="${esc(a.uuid)}" ${a.uuid === st.account ? 'selected' : ''}>${esc(a.label || a.name)}</option>`).join('')}</select>`)}
            ${field('phone', 'Send from', '<select class="input" name="phone"><option value="">Default number</option></select>')}
          </div>
        </div></div>

        <div class="card"><div class="card-h"><h3>2. Message</h3><span class="grow"></span><a href="#/templates" class="small">Manage templates</a></div><div class="card-b">
          ${field('template', 'Approved template <i class="req">*</i>', '<select class="input" name="template"><option value="">Loading templates…</option></select>', 'Only templates Meta has approved can be sent to many people.')}
          <div data-header></div>
          <div data-vars></div>
        </div></div>

        <div class="card"><div class="card-h"><h3>3. Audience</h3></div><div class="card-b">
          <div class="seg" data-aud><button data-a="all">All contacts</button><button data-a="tags">Contacts with tags</button></div>
          <div data-tags-box class="hidden" style="margin-top:12px">
            ${meta.tags.length ? `<div class="tag-pick">${meta.tags.map((t) => `<label class="chk tag-chk"><input type="checkbox" value="${esc(t.name)}" ${st.audience.tags?.includes(t.name) ? 'checked' : ''}> ${esc(t.name)} <span class="faint">${t.count}</span></label>`).join('')}</div>
              <div class="row small" style="margin-top:10px">Contacts must have <select class="input sm" name="match" style="width:auto"><option value="any" ${st.audience.match !== 'all' ? 'selected' : ''}>any of these tags</option><option value="all" ${st.audience.match === 'all' ? 'selected' : ''}>all of these tags</option></select></div>`
    : '<p class="small muted" style="margin:0">No tags yet. Tag contacts on the <a href="#/contacts">Contacts</a> page.</p>'}
          </div>
          <div class="estimate" data-est></div>
          <p class="small muted" style="margin:10px 0 0">Contacts who opted out (for example by replying STOP) are always left out.</p>
        </div></div>
        <div class="f-err-general banner bad hidden"></div>
      </div>

      <div class="cmp-side">
        <div class="card sticky"><div class="card-h"><h3>Preview</h3><span class="grow"></span><span class="small muted">with sample values</span></div>
          <div class="card-b wa-preview" data-preview></div>
          <div class="card-b cmp-actions">
            ${editable && can('campaigns.edit') ? `<button class="btn" data-save>${c ? 'Save draft' : 'Save as draft'}</button>
              <button class="btn" data-schedule>${icon('calendar')} Schedule…</button>
              <button class="btn primary" data-send>${icon('send')} Send now</button>` : ''}
          </div>
          <div class="card-b small muted" style="padding-top:0">Meta charges per message for marketing and utility templates. Sending is limited by your number's daily messaging limit.</div>
        </div>
      </div>
    </div>`,
  });
  const $ = (s) => el.querySelector(s);

  // ---- template + phones for the chosen account
  const loadAccount = async () => {
    const tSel = $('[name=template]');
    tSel.innerHTML = '<option value="">Loading templates…</option>';
    try {
      const [t, p] = await Promise.all([api(`/api/templates?account=${encodeURIComponent(st.account)}`), api('/api/phone-numbers')]);
      templates = (t.data || []).filter((x) => x.status === 'APPROVED');
      phones = (p.data || []).find((a) => a.account === st.account)?.numbers || [];
    } catch (e) { tSel.innerHTML = `<option value="">${esc(e.message)}</option>`; return; }
    if (me !== seq) return;
    $('[name=phone]').innerHTML = `<option value="">Default number</option>${phones.map((x) => `<option value="${esc(x.uuid)}" ${x.uuid === st.phone ? 'selected' : ''}>${esc(x.display_phone_number)}${x.verified_name ? ` · ${esc(x.verified_name)}` : ''}</option>`).join('')}`;
    const cur = st.template && templates.findIndex((x) => x.name === st.template.name && x.language === st.template.language);
    tSel.innerHTML = templates.length
      ? `<option value="">Pick a template</option>${templates.map((x, i) => `<option value="${i}" ${i === cur ? 'selected' : ''}>${esc(x.name)} · ${esc(x.language)} · ${esc(x.category)}</option>`).join('')}`
      : '<option value="">No approved templates on this account</option>';
    if (st.template && cur < 0) showErrors(el, {}, `The saved template "${st.template.name}" is no longer approved on this account. Pick another one.`);
    drawVars();
  };
  const tpl = () => templates[$('[name=template]').value];

  // ---- variables
  const drawVars = () => {
    const t = tpl();
    const hf = headerFormat(t);
    const hBox = $('[data-header]');
    hBox.innerHTML = '';
    if (['IMAGE', 'VIDEO', 'DOCUMENT'].includes(hf)) {
      const ex = comp(t, 'HEADER')?.example?.header_handle?.[0] || '';
      hBox.innerHTML = field('header', `${hf[0]}${hf.slice(1).toLowerCase()} for the header <i class="req">*</i>`, `<input class="input" name="hlink" value="${esc(st.header.link || '')}" placeholder="https://… public link to the ${hf.toLowerCase()}">`, `WhatsApp downloads the file from this link. ${ex ? '' : ''}`)
        + (hf === 'DOCUMENT' ? field('hfile', 'File name shown', `<input class="input" name="hfilename" maxlength="200" value="${esc(st.header.filename || '')}" placeholder="e.g. Brochure.pdf">`) : '');
    } else if (hf === 'TEXT' && /\{\{1\}\}/.test(comp(t, 'HEADER')?.text || '')) {
      hBox.innerHTML = field('htext', 'Header {{1}}', `<input class="input" name="htext" maxlength="60" value="${esc(st.header.text || '')}">`);
    }
    const k = bodyVars(t);
    const box = $('[data-vars]');
    if (!t) { box.innerHTML = ''; drawPreview(); return; }
    const ex = comp(t, 'BODY')?.example?.body_text?.[0] || [];
    box.innerHTML = k ? `<div class="field" style="margin-bottom:4px"><span>Variables</span></div><div class="vars">${Array.from({ length: k }, (_, i) => {
      const v = st.variables[i] || (i === 0 ? { type: 'field', value: 'first_name', fallback: 'there' } : { type: 'text', value: '', fallback: '' });
      return `<div class="var-row" data-i="${i}">
        <code>{{${i + 1}}}</code>
        <select class="input" data-vt><option value="field" ${v.type === 'field' ? 'selected' : ''}>Contact field</option><option value="text" ${v.type !== 'field' ? 'selected' : ''}>Same text for everyone</option></select>
        <span data-vv>${valueInput(v, ex[i])}</span>
        <input class="input" data-vf placeholder="If empty, use…" value="${esc(v.fallback || '')}" maxlength="200" ${v.type === 'field' ? '' : 'hidden'}>
      </div>`;
    }).join('')}</div>` : '<p class="small muted" style="margin:0">This template has no variables.</p>';
    box.querySelectorAll('.var-row').forEach((r) => {
      r.querySelector('[data-vt]').addEventListener('change', (e) => {
        const v = { type: e.target.value, value: e.target.value === 'field' ? 'first_name' : '', fallback: '' };
        r.querySelector('[data-vv]').innerHTML = valueInput(v, ex[Number(r.dataset.i)]);
        r.querySelector('[data-vf]').hidden = v.type !== 'field';
        drawPreview();
      });
    });
    drawPreview();
  };
  const valueInput = (v, example) => (v.type === 'field'
    ? `<select class="input" data-vval>${fields.map(([k, l]) => `<option value="${esc(k)}" ${k === v.value ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`
    : `<input class="input" data-vval maxlength="1000" value="${esc(v.value || '')}" placeholder="${esc(example || 'Text')}">`);
  const readVars = () => [...el.querySelectorAll('.var-row')].map((r) => ({
    type: r.querySelector('[data-vt]').value,
    value: r.querySelector('[data-vval]').value.trim(),
    fallback: r.querySelector('[data-vf]').value.trim(),
  }));
  const readHeader = () => {
    const h = { link: $('[name=hlink]')?.value.trim(), filename: $('[name=hfilename]')?.value.trim(), text: $('[name=htext]')?.value.trim() };
    return Object.values(h).some(Boolean) ? h : null;
  };

  // ---- preview
  const SAMPLE = { first_name: 'Priya', name: 'Priya Shah', phone: '+91 98765 43210', email: 'priya@example.com' };
  const drawPreview = () => {
    const t = tpl();
    const box = $('[data-preview]');
    if (!t) { box.innerHTML = '<div class="small muted">Pick a template to see how it looks.</div>'; return; }
    const vars = readVars();
    const fill = (text) => esc(text).replace(/\{\{(\d+)\}\}/g, (m, d) => {
      const v = vars[Number(d) - 1];
      if (!v || !v.value) return `<mark>{{${d}}}</mark>`;
      return `<mark>${esc(v.type === 'field' ? (SAMPLE[v.value] || v.fallback || v.value.replace(/_/g, ' ')) : v.value)}</mark>`;
    }).replace(/\*([^*\n]+)\*/g, '<b>$1</b>').replace(/_([^_\n]+)_/g, '<i>$1</i>').replace(/\n/g, '<br>');
    const h = comp(t, 'HEADER');
    const hf = headerFormat(t);
    const btns = comp(t, 'BUTTONS')?.buttons || [];
    box.innerHTML = `<div class="wa-bg"><div class="wa-bubble">
      ${hf === 'TEXT' ? `<div class="wa-h">${fill((h.text || '').replace('{{1}}', $('[name=htext]')?.value || '{{1}}'))}</div>` : ''}
      ${['IMAGE', 'VIDEO', 'DOCUMENT'].includes(hf) ? `<div class="wa-media">${icon(hf === 'IMAGE' ? 'image' : hf === 'VIDEO' ? 'video' : 'file', 'width="28" height="28"')}<span>${hf.toLowerCase()}</span></div>` : ''}
      <div>${fill(comp(t, 'BODY')?.text || '')}</div>
      ${comp(t, 'FOOTER') ? `<div class="wa-f">${esc(comp(t, 'FOOTER').text)}</div>` : ''}
      <div class="wa-t">12:00</div></div>
      ${btns.map((b) => `<div class="wap-btn">${esc(b.text)}</div>`).join('')}</div>`;
  };

  // ---- audience
  const audience = () => ({
    all: el.querySelector('[data-aud] .active')?.dataset.a !== 'tags',
    tags: [...el.querySelectorAll('.tag-chk input:checked')].map((x) => x.value),
    match: $('[name=match]')?.value || 'any',
  });
  let estT;
  const estimate = () => {
    clearTimeout(estT);
    estT = setTimeout(async () => {
      const a = audience();
      const box = $('[data-est]');
      if (!a.all && !a.tags.length) { box.innerHTML = `<span class="muted">${icon('info')} Pick at least one tag.</span>`; return; }
      box.innerHTML = '<span class="spinner"></span>';
      try {
        const r = await api('/api/campaigns/estimate', { method: 'POST', body: { account: st.account, audience: a } });
        box.innerHTML = `${icon('users')} <b>${n(r.recipients)}</b>&nbsp;contact${r.recipients === 1 ? '' : 's'} will get this${r.optedOut ? `<span class="muted">&nbsp;· ${n(r.optedOut)} opted out, left out</span>` : ''}`;
        box.dataset.n = r.recipients;
      } catch (e) { box.textContent = e.message; }
    }, 250);
  };
  const setAud = (mode) => {
    el.querySelectorAll('[data-aud] button').forEach((b) => b.classList.toggle('active', b.dataset.a === mode));
    $('[data-tags-box]').classList.toggle('hidden', mode !== 'tags');
    estimate();
  };
  el.querySelector('[data-aud]').addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (b) setAud(b.dataset.a); });
  $('[data-tags-box]').addEventListener('change', estimate);
  setAud(st.audience.all || !st.audience.tags?.length ? 'all' : 'tags');

  // ---- events
  $('[name=account]').addEventListener('change', (e) => { st.account = e.target.value; st.phone = ''; loadAccount(); estimate(); });
  $('[name=template]').addEventListener('change', () => { st.variables = []; st.header = {}; drawVars(); });
  el.querySelector('.cmp-form').addEventListener('input', (e) => { if (e.target.closest('[data-vars], [data-header]')) drawPreview(); });
  el.querySelector('.cmp-form').addEventListener('change', (e) => { if (e.target.closest('[data-vars]')) drawPreview(); });
  if (!editable) el.querySelectorAll('.cmp-form input, .cmp-form select').forEach((x) => { x.disabled = true; });

  const body = () => {
    const t = tpl();
    return {
      name: $('[name=name]').value.trim(),
      account: st.account,
      phone: $('[name=phone]').value || null,
      template: t ? { name: t.name, language: t.language } : { name: '', language: '' },
      variables: readVars(),
      header: readHeader(),
      audience: audience(),
    };
  };
  let saved = c;
  const save = async (quiet = false) => {
    const b = body();
    const errs = {};
    if (b.name.length < 2) errs.name = ['Give the campaign a name.'];
    if (!b.template.name) errs.template = ['Pick a template.'];
    if (Object.keys(errs).length) { showErrors(el, errs); el.querySelector('.has-err')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); return null; }
    showErrors(el);
    try {
      saved = saved ? await api(`/api/campaigns/${saved.id}`, { method: 'PATCH', body: b }) : await api('/api/campaigns', { method: 'POST', body: b });
      if (!quiet) toast('Draft saved', 'ok');
      history.replaceState(null, '', `#/campaigns/${saved.id}/edit`);
      return saved;
    } catch (e) {
      const m = { template_name: 'template', template_language: 'template' };
      const mapped = {};
      Object.entries(e.errors || {}).forEach(([k, v]) => { mapped[m[k] || k] = v; });
      showErrors(el, mapped, e.errors ? '' : e.message);
      return null;
    }
  };
  const busy = (btn, on, label) => { if (!btn) return; btn.disabled = on; if (label) btn.innerHTML = label; };
  $('[data-save]')?.addEventListener('click', async (e) => { const b = e.currentTarget; busy(b, true); await save(); busy(b, false); });

  const launch = async (scheduledAt) => {
    const sv = await save(true);
    if (!sv) return;
    try {
      const r = await api(`/api/campaigns/${sv.id}/launch`, { method: 'POST', body: scheduledAt ? { scheduledAt } : {} });
      toast(r.status === 'scheduled' ? `Scheduled for ${fmtDate(utc(r.scheduledAt))}` : 'Sending started', 'ok');
      location.hash = `#/campaigns/${sv.id}`;
    } catch (e) {
      showErrors(el, {}, e.message);
      el.querySelector('.f-err-general').scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  };
  $('[data-send]')?.addEventListener('click', () => {
    const count = Number($('[data-est]').dataset.n || 0);
    const t = tpl();
    if (!t) { showErrors(el, { template: ['Pick a template.'] }); return; }
    modal({
      title: 'Send this campaign now?',
      body: `<p style="margin-top:0">The template <b>${esc(t.name)}</b> goes to <b>${n(count)}</b> contact${count === 1 ? '' : 's'} right away.</p><p class="small muted" style="margin:0">You can pause or cancel while it is sending, but messages already sent can't be taken back.</p>`,
      footer: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="go">Send now</button>',
      onMount: (m, close) => m.querySelector('#go').addEventListener('click', () => { close(); launch(null); }),
    });
  });
  $('[data-schedule]')?.addEventListener('click', () => {
    const d = new Date(Date.now() + 3600000);
    d.setMinutes(0, 0, 0);
    const local = (x) => new Date(x.getTime() - x.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    modal({
      title: 'Schedule campaign',
      body: `${field('at', 'Send at (your time)', `<input class="input" type="datetime-local" name="at" value="${local(d)}" min="${local(new Date())}">`, `Time zone: ${esc(Intl.DateTimeFormat().resolvedOptions().timeZone)}. The background sender must be running.`)}`,
      footer: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="go">Schedule</button>',
      onMount: (m, close) => m.querySelector('#go').addEventListener('click', () => {
        const v = m.querySelector('[name=at]').value;
        const at = v ? new Date(v) : null;
        if (!at || at.getTime() < Date.now()) { showErrors(m, { at: ['Pick a time in the future.'] }); return; }
        close();
        launch(at.toISOString());
      }),
    });
  });
  $('[data-more]')?.addEventListener('click', (e) => popupMenu(e.currentTarget, [
    can('campaigns.create') && { label: 'Duplicate', icon: 'copy', onClick: () => duplicate(c) },
    can('campaigns.delete') && { label: 'Delete', icon: 'trash', danger: true, onClick: () => remove(c, () => { location.hash = '#/campaigns'; }) },
  ]));
  await loadAccount();
}

// ---- Report ------------------------------------------------------------------

async function report(el, c) {
  const me = seq;
  let rFilter = '';
  let rPage = 1;
  const draw = () => {
    const s = c.stats;
    const rate = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');
    el.innerHTML = page({
      back: { href: '#/campaigns', label: 'Campaigns' },
      title: `${esc(c.name)} ${pill(c.status)}`,
      sub: `${esc(c.template.name)} · ${esc(c.template.language)} · ${esc(audienceText(c.audience))}${c.account ? ` · ${esc(c.account.name)}` : ''}${c.phone ? ` · from ${esc(c.phone.display)}` : ''}`,
      actions: `
        ${can('campaigns.edit') && c.status === 'sending' ? `<button class="btn" data-do="pause">${icon('pause')} Pause</button>` : ''}
        ${can('campaigns.edit') && c.status === 'paused' ? `<button class="btn primary" data-do="resume">${icon('play')} Resume</button>` : ''}
        ${can('campaigns.edit') && c.status === 'scheduled' ? `<a class="btn" href="#/campaigns/${esc(c.id)}/edit">${icon('edit')} Edit</a>` : ''}
        ${can('campaigns.edit') && ['sending', 'paused', 'scheduled'].includes(c.status) ? `<button class="btn" data-do="cancel">${icon('x')} Cancel</button>` : ''}
        <button class="btn icon-btn" data-more title="More">${icon('more')}</button>`,
      body: `
        ${!c.workerOnline && ['sending', 'scheduled'].includes(c.status) ? workerBanner : ''}
        ${c.status === 'scheduled' ? `<div class="banner info">${icon('calendar')}<div><b>Scheduled for ${esc(fmtDate(utc(c.scheduledAt)))}</b>It goes to ${n(s.total)} contacts.</div></div>` : ''}
        ${c.lastError ? `<div class="banner bad">${icon('alert')}<div><b>Last problem</b>${esc(c.lastError)}</div></div>` : ''}
        <div class="card" style="margin-bottom:16px"><div class="card-b">${progress(s)}</div></div>
        <div class="stats stats-6">
          <div class="stat"><div class="k">Recipients</div><div class="v">${n(s.total)}</div><div class="small muted">${n(s.pending)} waiting · ${n(s.skipped)} skipped</div></div>
          <div class="stat"><div class="k">Sent</div><div class="v">${n(s.sent)}</div><div class="small muted">accepted by WhatsApp</div></div>
          <div class="stat"><div class="k">Delivered</div><div class="v">${rate(s.delivered, s.sent)}</div><div class="small muted">${n(s.delivered)} phones</div></div>
          <div class="stat"><div class="k">Read</div><div class="v">${rate(s.read, s.sent)}</div><div class="small muted">${n(s.read)} opened</div></div>
          <div class="stat"><div class="k">Replied</div><div class="v">${rate(s.replied, s.sent)}</div><div class="small muted">${n(s.replied)} wrote back</div></div>
          <div class="stat"><div class="k">Failed</div><div class="v">${n(s.failed)}</div><div class="small muted">${rate(s.failed, s.total)} of all</div></div>
        </div>
        <div class="card">
          <div class="card-h"><h3>Recipients</h3><span class="grow"></span>
            <div class="seg" data-rf>${[['', 'All'], ['pending', 'Waiting'], ['sent', 'Sent'], ['delivered', 'Delivered'], ['read', 'Read'], ['failed', 'Failed'], ['skipped', 'Skipped']].map(([k, l]) => `<button data-k="${k}" class="${k === rFilter ? 'active' : ''}">${l}</button>`).join('')}</div></div>
          <div data-recip><div class="card-b"><span class="spinner"></span></div></div>
        </div>
        <div class="kv-line small muted" style="margin-top:14px">Created ${esc(fmtDate(utc(c.createdAt)))}${c.createdBy ? ` by ${esc(c.createdBy.name)}` : ''}${c.startedAt ? ` · started ${esc(fmtDate(utc(c.startedAt)))}` : ''}${c.completedAt ? ` · finished ${esc(fmtDate(utc(c.completedAt)))}` : ''}</div>`,
    });
    el.querySelectorAll('[data-do]').forEach((b) => b.addEventListener('click', () => act(b.dataset.do, b)));
    el.querySelector('[data-more]').addEventListener('click', (e) => popupMenu(e.currentTarget, [
      can('campaigns.create') && { label: 'Duplicate', icon: 'copy', onClick: () => duplicate(c) },
      can('campaigns.delete') && !['sending', 'paused'].includes(c.status) && { label: 'Delete', icon: 'trash', danger: true, onClick: () => remove(c, () => { location.hash = '#/campaigns'; }) },
    ]));
    el.querySelector('[data-rf]').addEventListener('click', (e) => {
      const b = e.target.closest('[data-k]');
      if (!b) return;
      rFilter = b.dataset.k;
      rPage = 1;
      el.querySelectorAll('[data-rf] button').forEach((x) => x.classList.toggle('active', x === b));
      loadRecipients();
    });
    loadRecipients();
  };
  const loadRecipients = async () => {
    const box = el.querySelector('[data-recip]');
    if (!box) return;
    try {
      const d = await api(`/api/campaigns/${c.id}/recipients?per-page=50&page=${rPage}${rFilter ? `&status=${rFilter}` : ''}`);
      if (me !== seq || !box.isConnected) return;
      const m = d._meta;
      box.innerHTML = d.items.length ? `<div class="table-scroll"><table class="tbl"><thead><tr><th>Contact</th><th>Status</th><th>Sent</th><th>Read</th><th>Problem</th><th></th></tr></thead><tbody>
        ${d.items.map((r) => `<tr><td><b>${esc(r.contact?.name || 'Deleted contact')}</b>${r.contact ? `<div class="small muted">+${esc(r.contact.phone)}</div>` : ''}</td>
          <td>${pill(r.status, RSTATUS)}</td><td class="small">${r.sentAt && !['skipped', 'pending', 'sending'].includes(r.status) ? fmtDate(utc(r.sentAt)) : '<span class="faint">—</span>'}</td>
          <td class="small">${r.readAt ? fmtDate(utc(r.readAt)) : '<span class="faint">—</span>'}</td>
          <td class="small" style="max-width:280px">${esc(r.error || '')}</td>
          <td>${r.conversation ? `<a href="#/chats/${esc(r.conversation)}" class="small">Open chat</a>` : ''}</td></tr>`).join('')}
        </tbody></table></div>
        ${m.pageCount > 1 ? `<div class="row" style="justify-content:flex-end;padding:10px 16px;gap:8px"><span class="small muted">Page ${m.currentPage} of ${m.pageCount} · ${n(m.totalCount)} people</span>
          <button class="btn sm" data-pg="${rPage - 1}" ${rPage <= 1 ? 'disabled' : ''}>${icon('left')}</button><button class="btn sm" data-pg="${rPage + 1}" ${rPage >= m.pageCount ? 'disabled' : ''}>${icon('right')}</button></div>` : ''}`
        : `<div class="card-b muted">${c.status === 'draft' ? 'Recipients are picked when you send the campaign.' : 'Nobody here.'}</div>`;
      box.querySelectorAll('[data-pg]').forEach((b) => b.addEventListener('click', () => { rPage = Number(b.dataset.pg); loadRecipients(); }));
    } catch (e) { box.innerHTML = `<div class="card-b">${errorBox(e)}</div>`; }
  };
  const act = async (what, btn) => {
    if (what === 'cancel') {
      modal({
        title: 'Cancel campaign?',
        body: '<p style="margin:0">Messages not sent yet will not be sent. This can\'t be undone (you can duplicate it later).</p>',
        footer: '<button class="btn" data-close>Keep it</button><button class="btn danger-solid" id="go">Cancel campaign</button>',
        onMount: (m, close) => m.querySelector('#go').addEventListener('click', async () => { close(); await run('cancel', btn); }),
      });
      return;
    }
    run(what, btn);
  };
  const run = async (what, btn) => {
    btn.disabled = true;
    try {
      await api(`/api/campaigns/${c.id}/${what}`, { method: 'POST' });
      toast({ pause: 'Paused', resume: 'Sending again', cancel: 'Campaign cancelled' }[what], 'ok');
      c = await api(`/api/campaigns/${c.id}`);
      if (me === seq) draw();
    } catch (e) { toast(e.message, 'bad'); btn.disabled = false; }
  };
  draw();
  clearInterval(timer);
  timer = setInterval(async () => {
    if (document.hidden || !['sending', 'scheduled'].includes(c.status)) return;
    try {
      const fresh = await api(`/api/campaigns/${c.id}`);
      if (me !== seq) return;
      const changed = JSON.stringify(fresh.stats) !== JSON.stringify(c.stats) || fresh.status !== c.status;
      c = fresh;
      if (changed) draw();
    } catch { /* try again next tick */ }
  }, 5000);
}
