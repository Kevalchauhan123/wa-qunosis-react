// Templates: list (saved in this browser + templates on WhatsApp) and a builder
// with a live WhatsApp preview. Frontend only: review status is simulated.
import { esc, icon, toast, modal, page, loadTemplates, syncTemplates, state } from '../core.js';
import { listPage, actionButtons, popupMenu, fmtDate } from '../ui/data-table.js';
import {
  CATEGORIES, LANGUAGES, TPL_STATUS, TPL_STATUS_PILL, HEADER_TYPES, BUTTON_TYPES, LIMITS,
  listTemplates, getTemplate, saveTemplate, deleteTemplate, createTemplate, duplicateTemplate,
  varsIn, validateTemplate, fromMeta, effective,
} from '../library/templates-store.js';
import { listFlows } from '../library/flows-store.js';
import { templateBubble } from '../library/template-preview.js';

let root;
let list = null;
let metaTemplates = [];
const catLabel = (c) => CATEGORIES.find(([v]) => v === c)?.[1] || c;
const langLabel = (l) => LANGUAGES.find(([v]) => v === l)?.[1] || l;

export async function mount(el, { params }) {
  root = el;
  const p0 = params[0] || '';
  if (p0.startsWith('new')) {
    const qs = new URLSearchParams(p0.split('?')[1] || '');
    const patch = {};
    if (qs.get('flow')) {
      const name = qs.get('name') || 'Form';
      patch.name = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')}_form`;
      patch.category = 'UTILITY';
      patch.body = 'Hi {{1}}, please fill in this short form so we can help you faster.';
      patch.examples = { 1: 'Priya' };
      patch.buttons = [{ type: 'flow', text: 'Open form', flowId: qs.get('flow'), flowName: name }];
    }
    const t = createTemplate(patch);
    history.replaceState(null, '', `#/templates/edit/${t.id}`);
    return mountBuilder(t.id);
  }
  if (p0 === 'edit' && params[1]) return mountBuilder(decodeURIComponent(params[1]));
  return mountList();
}
export function unmount() { list?.destroy(); list = null; }

// ===========================================================================
// List
// ===========================================================================
function rows() {
  const local = listTemplates().map((t) => ({ ...t, source: 'local', buttonCount: effective(t).buttons.length }));
  const known = new Set(local.map((t) => `${t.name}|${t.language}`));
  const remote = metaTemplates.filter((m) => !known.has(`${m.name}|${m.language}`)).map((m) => ({
    id: `wa_${m.id}`, source: 'whatsapp', meta: m, name: m.name, category: m.category, language: m.language,
    status: String(m.status || '').toLowerCase(), buttonCount: (m.components || []).find((c) => c.type === 'BUTTONS')?.buttons?.length || 0, updatedAt: null,
  }));
  return [...local, ...remote];
}

async function syncMeta(force) {
  try {
    metaTemplates = await loadTemplates(force);
    list?.setBanner('');
    list?.setSynced(state.templatesSyncedAt);
  } catch (e) {
    metaTemplates = [];
    list?.setBanner(`<div class="banner warn">${icon('alert')}<div><b>Showing templates saved in this browser only</b>Could not load saved templates: ${esc(e.hint || e.message)}</div></div>`);
  }
  list?.refresh();
}

function mountList() {
  list = listPage(root, {
    title: 'Templates',
    icon: 'template',
    newLabel: 'New template',
    onNew: () => { location.hash = '#/templates/new'; },
    getData: rows,
    searchText: (t) => `${t.name} ${t.category} ${t.language} ${t.body || ''}`,
    empty: { title: 'No templates yet', text: 'Templates are pre-approved messages you can send any time, even outside the 24-hour window.', steps: ['Write the message and add buttons', 'Submit it to WhatsApp for review', 'Send it once it is approved'] },
    filters: [
      { key: 'status', label: 'Status', options: Object.entries(TPL_STATUS).slice(0, 4), get: (t) => t.status },
      { key: 'category', label: 'Category', options: CATEGORIES, get: (t) => t.category },
    ],
    // List loads from our database; Sync reads WhatsApp and saves (adds new, updates saved)
    onSync: async () => { const msg = await syncTemplates(); await syncMeta(false); return msg; },
    columns: [
      { title: 'Name', field: 'name', minWidth: 210, widthGrow: 3, formatter: (c) => {
        const t = c.getRow().getData();
        return `<div class="cell-2l">${t.source === 'local' ? `<a href="#/templates/edit/${esc(t.id)}" class="bs-title mono">${esc(t.name || 'untitled')}</a>` : `<b class="mono">${esc(t.name)}</b>`}
          <div class="small faint">${t.source === 'whatsapp' ? 'On WhatsApp · created outside Qunosis' : esc(String(effective(t).body || '').slice(0, 60))}</div></div>`;
      } },
      { title: 'Category', field: 'category', width: 140, formatter: (c) => esc(catLabel(c.getValue())) },
      { title: 'Language', field: 'language', width: 135, formatter: (c) => esc(langLabel(c.getValue())) },
      { title: 'Buttons', field: 'buttonCount', width: 105 },
      { title: 'Status', field: 'status', width: 140, formatter: (c) => {
        const t = c.getRow().getData();
        return `<span class="pill ${TPL_STATUS_PILL[c.getValue()] || ''}" ${t.reason ? `title="${esc(t.reason)}"` : ''}>${esc(TPL_STATUS[c.getValue()] || c.getValue())}</span>`;
      } },
      { title: 'Updated', field: 'updatedAt', width: 170, sorter: (a, b) => Date.parse(a || 0) - Date.parse(b || 0), formatter: (c) => fmtDate(c.getValue()) },
      { width: 192, actions: (t) => actionButtons([
        { act: 'preview', icon: 'eye', title: 'Preview', kind: '' },
        t.source === 'local' && { act: 'copy', icon: 'copy', title: 'Duplicate', kind: 'info' },
        t.source === 'local' && { act: 'edit', icon: 'edit', title: 'Edit', kind: 'ok' },
        { act: 'more', icon: 'more', title: 'More', kind: '' },
      ]) },
    ],
    onAction: (act, t, btn) => {
      if (act === 'edit') {
        if (t.source !== 'local') return importMeta(t);
        location.hash = `#/templates/edit/${t.id}`;
      }
      if (act === 'preview') previewModal(t.source === 'local' ? t : fromMeta(t.meta), t);
      if (act === 'copy') { duplicateTemplate(t.id); toast(`Duplicated "${t.name}"`, 'ok'); list.refresh(); }
      if (act === 'more') moreMenu(t, btn);
    },
  });
  syncMeta(false);
}

function setStatus(t, status, reason = '') {
  const rec = getTemplate(t.id);
  rec.status = status;
  rec.reason = reason;
  saveTemplate(rec);
  list?.refresh();
}

function moreMenu(t, anchor) {
  if (t.source !== 'local') {
    return popupMenu(anchor, [{ label: 'Copy as a new draft', icon: 'copy', onClick: () => importMeta(t) }]);
  }
  popupMenu(anchor, [
    ['draft', 'rejected'].includes(t.status) && { label: 'Submit for review', icon: 'send', onClick: () => submit(t) },
    t.status === 'pending' && { label: 'Mark as approved (demo)', icon: 'check', onClick: () => { setStatus(t, 'approved'); toast('Marked as approved (demo)', 'ok'); } },
    t.status === 'pending' && { label: 'Mark as rejected (demo)', icon: 'alert', onClick: () => { setStatus(t, 'rejected', 'Rejected in demo mode.'); toast('Marked as rejected (demo)'); } },
    { divider: true },
    { label: 'Delete', icon: 'trash', danger: true, onClick: () => confirmDelete(t) },
  ]);
}

function submit(t) {
  const errs = validateTemplate(getTemplate(t.id));
  if (errs.length) { toast(`Fix ${errs.length} issue${errs.length > 1 ? 's' : ''} first`, 'bad'); location.hash = `#/templates/edit/${t.id}`; return; }
  setStatus(t, 'pending');
  toast('Submitted for review (demo). Meta usually reviews within minutes.', 'ok');
}

function importMeta(t) {
  const c = createTemplate({ ...fromMeta(t.meta), name: `${t.name}_copy` });
  toast('Copied as a new draft', 'ok');
  location.hash = `#/templates/edit/${c.id}`;
}

function confirmDelete(t) {
  modal({
    title: 'Delete template?',
    body: `<p style="margin:0">Delete <b class="mono">${esc(t.name)}</b>? This can't be undone. Bots that send it will need a new template.</p>`,
    footer: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="del-go">Delete</button>',
    onMount: (el, close) => el.querySelector('#del-go').addEventListener('click', () => { deleteTemplate(t.id); close(); toast('Template deleted'); list.refresh(); }),
  });
}

function previewModal(model, row) {
  modal({
    title: model.name || 'Template',
    body: `<div class="row small muted" style="margin-bottom:12px;gap:8px">${esc(catLabel(model.category))} · ${esc(langLabel(model.language))} · <span class="pill ${TPL_STATUS_PILL[row.status] || ''}">${esc(TPL_STATUS[row.status] || row.status)}</span></div>
      ${row.reason ? `<div class="banner bad">${icon('alert')}<div><b>Rejected</b>${esc(row.reason)}</div></div>` : ''}
      <div class="tpl-preview-bg">${templateBubble(model)}</div>`,
    footer: '<button class="btn" data-close>Close</button>',
  });
}

// ===========================================================================
// Builder
// ===========================================================================
let T = null; // template being edited
let saveTimer = null;

function mountBuilder(id) {
  const rec = getTemplate(id);
  if (!rec) {
    root.innerHTML = page({ title: 'Template not found', back: { href: '#/templates', label: 'Back to templates' }, body: `<div class="empty">${icon('template')}<h4>This template doesn't exist</h4><a href="#/templates">Back to templates</a></div>` });
    return;
  }
  T = rec;
  root.innerHTML = page({
    wide: true,
    back: { href: '#/templates', label: 'Back to templates' },
    title: `<span class="mono" id="tpl-title">${esc(T.name || 'new_template')}</span>`,
    sub: '<span id="tpl-status"></span> <span class="small faint" id="tpl-saved"></span>',
    actions: `<span id="tpl-chip"></span>
      <button class="btn" id="tpl-save">${icon('check')} Save draft</button>
      <button class="btn primary" id="tpl-submit">${icon('send')} Submit for review</button>`,
    body: `<div class="builder tpl-builder">
      <div id="tpl-form"></div>
      <div class="tpl-side">
        <div class="card"><div class="card-h"><h3>Preview</h3><span class="small muted">How it looks on WhatsApp</span></div>
          <div class="tpl-preview-bg" id="tpl-preview"></div></div>
        <div class="card" style="margin-top:14px"><div class="card-h"><h3>Checks</h3></div><div class="card-b" id="tpl-checks"></div></div>
      </div>
    </div>`,
  });
  root.querySelector('#tpl-save').addEventListener('click', () => { persist(); toast('Draft saved', 'ok'); });
  root.querySelector('#tpl-submit').addEventListener('click', () => {
    const errs = validateTemplate(T);
    if (errs.length) return toast(`Fix ${errs.length} issue${errs.length > 1 ? 's' : ''} first (see Checks)`, 'bad');
    T.status = 'pending'; T.reason = '';
    persist();
    toast('Submitted for review (demo). It will be sent to Meta once the backend is connected.', 'ok');
    location.hash = '#/templates';
  });
  renderForm();
  renderSide();
}

function changed({ form = false } = {}) {
  if (T.status !== 'draft') { T.status = 'draft'; T.reason = ''; }
  if (form) renderForm();
  renderSide();
  clearTimeout(saveTimer);
  root.querySelector('#tpl-saved').textContent = 'Saving…';
  saveTimer = setTimeout(persist, 500);
}
function persist() {
  clearTimeout(saveTimer);
  saveTemplate(T);
  const s = root.querySelector('#tpl-saved');
  if (s) s.textContent = `Saved in this browser ${fmtDate(T.updatedAt)}`;
}

function renderSide() {
  root.querySelector('#tpl-title').textContent = T.name || 'new_template';
  root.querySelector('#tpl-status').innerHTML = `<span class="pill ${TPL_STATUS_PILL[T.status]}">${TPL_STATUS[T.status]}</span>`;
  if (!root.querySelector('#tpl-saved').textContent) root.querySelector('#tpl-saved').textContent = `Saved in this browser ${fmtDate(T.updatedAt)}`;
  root.querySelector('#tpl-preview').innerHTML = templateBubble(T);
  const errs = validateTemplate(T);
  root.querySelector('#tpl-chip').innerHTML = errs.length ? `<span class="pill bad">${errs.length} to fix</span>` : '<span class="pill ok">Ready to submit</span>';
  root.querySelector('#tpl-checks').innerHTML = `${T.reason ? `<div class="banner bad">${icon('alert')}<div><b>Rejected by Meta</b>${esc(T.reason)}</div></div>` : ''}
    <ul class="issues">${errs.length ? errs.map((e) => `<li>${icon('alert', 'width="14" height="14"')}<div>${esc(e)}</div></li>`).join('')
    : `<li class="ok">${icon('check', 'width="14" height="14"')}<div>Looks good. Meta still reviews every template before it can be sent.</div></li>`}</ul>`;
}

const section = (title, hint, body) => `<div class="card tpl-sec"><div class="card-h"><h3>${title}</h3>${hint ? `<span class="small muted">${hint}</span>` : ''}</div><div class="card-b">${body}</div></div>`;
const counter = (v, max) => `<span class="faint">${String(v || '').length}/${max}</span>`;

function renderForm() {
  const auth = T.category === 'AUTHENTICATION';
  const bodyVars = varsIn(T.body);
  const flows = listFlows().filter((f) => f.metaId);
  const html = [
    section('Basics', '', `
      <div class="grid2">
        <label class="field"><span>Template name ${counter(T.name, LIMITS.name)}</span><input class="input mono" data-k="name" value="${esc(T.name)}" placeholder="e.g. order_update" maxlength="${LIMITS.name}"><small>Lowercase letters, numbers and _ only.</small></label>
        <label class="field"><span>Language</span><select class="input" data-k="language">${LANGUAGES.map(([v, l]) => `<option value="${v}" ${v === T.language ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      </div>
      <div class="field" style="margin:0"><span>Category</span>
        <div class="cat-pick">${CATEGORIES.map(([v, l]) => `<button class="${v === T.category ? 'active' : ''}" data-cat="${v}"><b>${l}</b><small>${{ MARKETING: 'Offers, news, invitations', UTILITY: 'Order updates, reminders, forms', AUTHENTICATION: 'One-time passwords (OTP)' }[v]}</small></button>`).join('')}</div></div>`),
  ];
  if (auth) {
    html.push(section('Authentication', 'WhatsApp builds the message for OTP templates', `
      <div class="grid2">
        <label class="field"><span>Code expires in (minutes)</span><input class="input" type="number" min="1" max="90" data-auth="expiry" value="${esc(T.auth?.expiry ?? 10)}"></label>
        <label class="field"><span>Button text</span><input class="input" data-auth="buttonText" maxlength="25" value="${esc(T.auth?.buttonText || 'Copy code')}"></label>
      </div>
      <label class="chk"><input type="checkbox" data-auth="security" ${T.auth?.security ? 'checked' : ''}> Add "For your security, do not share this code."</label>`));
  } else {
    const h = T.header;
    html.push(section('Header', 'Optional', `
      <div class="seg" style="margin-bottom:12px">${HEADER_TYPES.map(([v, l]) => `<button data-htype="${v}" class="${h.type === v ? 'active' : ''}">${l}</button>`).join('')}</div>
      ${h.type === 'text' ? `<label class="field"><span>Header text ${counter(h.text, LIMITS.headerText)}</span><input class="input" data-h="text" maxlength="${LIMITS.headerText}" value="${esc(h.text)}" placeholder="e.g. Your order is on the way"></label>
        ${varsIn(h.text).length ? `<label class="field"><span>Sample for {{1}}</span><input class="input" data-h="example" value="${esc(h.example)}"></label>` : '<small class="faint">You can add one variable: {{1}}</small>'}` : ''}
      ${['image', 'video', 'document'].includes(h.type) ? `<label class="field"><span>Sample ${h.type} URL</span><input class="input" data-h="mediaUrl" value="${esc(h.mediaUrl)}" placeholder="https://…"><small>Meta needs a sample for review. Upload support comes with the backend.</small></label>` : ''}
      ${h.type === 'location' ? '<small class="faint">The location is chosen when the template is sent.</small>' : ''}`));
    html.push(section('Body', 'Required', `
      <div class="fmt-bar">
        <button data-fmt="*" title="Bold"><b>B</b></button><button data-fmt="_" title="Italic"><i>I</i></button><button data-fmt="~" title="Strikethrough"><s>S</s></button><button data-fmt="\`\`\`" title="Monospace" class="mono">{ }</button>
        <span class="grow"></span><button data-addvar>${icon('plus')} Add variable</button>
      </div>
      <textarea class="input" data-k="body" rows="6" maxlength="${LIMITS.body}" id="tpl-body">${esc(T.body)}</textarea>
      <div class="row small" style="justify-content:space-between;margin-top:4px"><span class="faint">Use {{1}}, {{2}} … for values like the customer's name.</span>${counter(T.body, LIMITS.body)}</div>
      ${bodyVars.length ? `<div class="var-grid">${bodyVars.map((n) => `<label class="field"><span>Sample for {{${n}}}</span><input class="input" data-ex="${n}" value="${esc(T.examples?.[n] || '')}" placeholder="Sample value"></label>`).join('')}</div>` : ''}`));
    html.push(section('Footer', 'Optional', `<label class="field" style="margin:0"><span>Footer text ${counter(T.footer, LIMITS.footer)}</span><input class="input" data-k="footer" maxlength="${LIMITS.footer}" value="${esc(T.footer)}" placeholder="e.g. Reply STOP to opt out"></label>`));
    html.push(section('Buttons', `Optional · up to ${LIMITS.buttons}`, `
      <div class="tpl-btns">${T.buttons.map((b, i) => buttonRow(b, i, flows)).join('') || '<div class="small faint" style="margin-bottom:10px">No buttons. Add quick replies so customers can answer with one tap.</div>'}</div>
      <div class="add-menu">${Object.entries(BUTTON_TYPES).map(([k, m]) => {
        const full = T.buttons.filter((x) => x.type === k).length >= m.max || T.buttons.length >= LIMITS.buttons;
        return `<button data-addbtn="${k}" ${full ? 'disabled' : ''}>${icon(m.icon, 'width="13" height="13"')} ${m.label}</button>`;
      }).join('')}</div>`));
  }
  root.querySelector('#tpl-form').innerHTML = html.join('');
  bindForm();
}

function buttonRow(b, i, flows) {
  const m = BUTTON_TYPES[b.type];
  const extra = {
    url: `<label class="field"><span>URL</span><input class="input" data-b="url" value="${esc(b.url || '')}" placeholder="https://example.com/page"><small>Add {{1}} at the end for a dynamic link.</small></label>
      ${/\{\{1\}\}/.test(b.url || '') ? `<label class="field"><span>Sample for {{1}}</span><input class="input" data-b="example" value="${esc(b.example || '')}"></label>` : ''}`,
    phone: `<label class="field"><span>Phone number</span><input class="input" data-b="phone" value="${esc(b.phone || '')}" placeholder="+919876543210"></label>`,
    copy_code: `<label class="field"><span>Sample offer code</span><input class="input" data-b="example" value="${esc(b.example || '')}" placeholder="SAVE20" maxlength="15"></label>`,
    flow: `<label class="field"><span>Flow</span><select class="input" data-b="flowId"><option value="">Choose a flow…</option>
      ${flows.map((f) => `<option value="${esc(f.metaId)}" ${f.metaId === b.flowId ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}
      ${b.flowId && !flows.some((f) => f.metaId === b.flowId) ? `<option value="${esc(b.flowId)}" selected>${esc(b.flowName || b.flowId)}</option>` : ''}</select>
      <small>Only flows uploaded to WhatsApp can be used. <a href="#/flows">Manage flows</a></small></label>`,
  }[b.type] || '';
  return `<div class="tpl-btn-row" data-bi="${i}">
    <div class="row" style="margin-bottom:8px"><span class="kind-tag">${icon(m.icon, 'width="12" height="12"')} ${m.label}</span><span class="grow"></span>
      <button class="btn sm ghost icon-btn" data-bmv="-1" ${i === 0 ? 'disabled' : ''} title="Move up">${icon('up')}</button>
      <button class="btn sm ghost icon-btn" data-bmv="1" ${i === T.buttons.length - 1 ? 'disabled' : ''} title="Move down">${icon('down')}</button>
      <button class="btn sm ghost icon-btn danger" data-brm title="Remove">${icon('trash')}</button></div>
    <div class="grid2"><label class="field"><span>Button text ${counter(b.text, LIMITS.buttonText)}</span><input class="input" data-b="text" maxlength="${LIMITS.buttonText}" value="${esc(b.text || '')}"></label>${extra}</div>
  </div>`;
}

function bindForm() {
  const f = root.querySelector('#tpl-form');
  f.querySelectorAll('[data-k]').forEach((x) => x.addEventListener(x.tagName === 'SELECT' ? 'change' : 'input', () => {
    let v = x.value;
    if (x.dataset.k === 'name') { v = v.toLowerCase().replace(/[\s-]+/g, '_').replace(/[^a-z0-9_]/g, ''); if (v !== x.value) x.value = v; }
    const before = varsIn(T.body).join();
    T[x.dataset.k] = v;
    const rerender = x.dataset.k === 'body' && varsIn(T.body).join() !== before;
    changed({ form: rerender });
    if (rerender) { const ta = root.querySelector('#tpl-body'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
  }));
  f.querySelectorAll('[data-cat]').forEach((x) => x.addEventListener('click', () => { T.category = x.dataset.cat; changed({ form: true }); }));
  f.querySelectorAll('[data-auth]').forEach((x) => x.addEventListener(x.type === 'checkbox' ? 'change' : 'input', () => {
    T.auth = T.auth || {};
    T.auth[x.dataset.auth] = x.type === 'checkbox' ? x.checked : x.type === 'number' ? Number(x.value) : x.value;
    changed();
  }));
  f.querySelectorAll('[data-htype]').forEach((x) => x.addEventListener('click', () => { T.header.type = x.dataset.htype; changed({ form: true }); }));
  f.querySelectorAll('[data-h]').forEach((x) => x.addEventListener('input', () => {
    const had = varsIn(T.header.text).length;
    T.header[x.dataset.h] = x.value;
    changed({ form: x.dataset.h === 'text' && varsIn(T.header.text).length !== had });
  }));
  f.querySelectorAll('[data-ex]').forEach((x) => x.addEventListener('input', () => { T.examples = T.examples || {}; T.examples[x.dataset.ex] = x.value; changed(); }));
  f.querySelector('[data-addvar]')?.addEventListener('click', () => {
    const ta = root.querySelector('#tpl-body');
    const n = (varsIn(T.body).at(-1) || 0) + 1;
    const pos = ta.selectionStart ?? ta.value.length;
    T.body = `${ta.value.slice(0, pos)}{{${n}}}${ta.value.slice(ta.selectionEnd ?? pos)}`;
    changed({ form: true });
  });
  f.querySelectorAll('[data-fmt]').forEach((x) => x.addEventListener('click', () => {
    const ta = root.querySelector('#tpl-body');
    const m = x.dataset.fmt;
    const a = ta.selectionStart; const z = ta.selectionEnd;
    const sel = ta.value.slice(a, z) || 'text';
    T.body = `${ta.value.slice(0, a)}${m}${sel}${m}${ta.value.slice(z)}`;
    changed({ form: true });
  }));
  f.querySelectorAll('[data-addbtn]').forEach((x) => x.addEventListener('click', () => {
    const type = x.dataset.addbtn;
    const def = { quick_reply: { text: 'Yes' }, url: { text: 'Visit website', url: 'https://' }, phone: { text: 'Call us', phone: '+91' }, copy_code: { text: 'Copy offer code', example: '' }, flow: { text: 'Open form', flowId: '', flowName: '' } }[type];
    T.buttons.push({ type, ...def });
    changed({ form: true });
  }));
  f.querySelectorAll('[data-bi]').forEach((row) => {
    const i = Number(row.dataset.bi);
    const b = T.buttons[i];
    row.querySelectorAll('[data-b]').forEach((x) => x.addEventListener(x.tagName === 'SELECT' ? 'change' : 'input', () => {
      b[x.dataset.b] = x.value;
      if (x.dataset.b === 'flowId') b.flowName = x.selectedOptions[0]?.textContent || '';
      changed({ form: x.dataset.b === 'url' && /\{\{1\}\}/.test(x.value) !== !!row.querySelector('[data-b=example]') });
    }));
    row.querySelector('[data-brm]').addEventListener('click', () => { T.buttons.splice(i, 1); changed({ form: true }); });
    row.querySelectorAll('[data-bmv]').forEach((x) => x.addEventListener('click', () => {
      const j = i + Number(x.dataset.bmv);
      [T.buttons[i], T.buttons[j]] = [T.buttons[j], T.buttons[i]];
      changed({ form: true });
    }));
  });
}
