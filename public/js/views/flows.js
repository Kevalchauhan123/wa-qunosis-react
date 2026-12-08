// Flows: list (saved in this browser + flows on WhatsApp), builder that autosaves
// locally, and upload to WhatsApp (create -> assets -> publish), then send.
import { api, esc, icon, toast, modal, errorBox, statusPill, loadFlows, syncFlows, copyText, state, page } from '../core.js';
import { listPage, actionButtons, popupMenu, fmtDate } from '../ui/data-table.js';
import { listFlows, getFlow, saveFlow, deleteFlow, createFlow, duplicateFlow, flowStatus, FLOW_STATUS, FLOW_STATUS_PILL } from '../library/flows-store.js';
import {
  FLOW_TEMPLATES, FLOW_CATEGORIES, FIELD_KINDS, INPUT_TYPES, LIMITS, BLANK_MODEL, VALIDATION_PRESETS, PATTERN_TYPES,
  modelToFlowJson, validateModel, slug, screenId, FLOW_JSON_VERSION,
} from '../flow-lib.js';
import { openSendFlow, openFlowTemplate, forgetFlowInfo, windowNote } from './send-flow.js';
import { mountResponses, unmountResponses } from './flow-responses.js';

let root;
let list = null;
const clone = (x) => JSON.parse(JSON.stringify(x));

export async function mount(el, { params }) {
  root = el;
  if (params[0] === 'new') {
    const rec = createFlow(params[1]);
    history.replaceState(null, '', `#/flows/edit/${rec.id}`);
    return mountBuilder(rec.id);
  }
  if (params[0] === 'edit' && params[1]) return mountBuilder(decodeURIComponent(params[1]));
  if (params[0] === 'responses' && params[1]) return mountResponses(el, decodeURIComponent(params[1]));
  return mountList();
}
export function unmount() { list?.destroy(); list = null; unmountResponses(); }
const responseCount = (f) => (f.metaId ? state.flowResponseCounts?.[f.metaId] || 0 : null);

// ===========================================================================
// List: flows saved in this browser + flows that exist only on WhatsApp
// ===========================================================================
let metaFlows = []; // from Meta, when the token works

function rows() {
  const local = listFlows().map((f) => {
    const { errors } = validateModel(f.model);
    return { ...f, source: 'local', status: flowStatus(f), category: f.model.category, screens: f.model.screens.length, issues: errors.length };
  });
  const known = new Set(local.map((f) => f.metaId).filter(Boolean));
  const remote = metaFlows.filter((m) => !known.has(m.id)).map((m) => ({
    id: `wa_${m.id}`, source: 'whatsapp', name: m.name, metaId: m.id, metaStatus: m.status, status: m.status,
    category: (m.categories || [])[0] || '', screens: null, issues: m.validation_errors?.length || 0, updatedAt: null,
  }));
  return [...local, ...remote];
}

async function syncMeta(force) {
  try {
    metaFlows = await loadFlows(force);
    // Refresh the WhatsApp status of local flows
    for (const f of listFlows()) {
      const m = metaFlows.find((x) => x.id === f.metaId);
      if (m && m.status !== f.metaStatus) { f.metaStatus = m.status; saveFlow(f); }
    }
    list?.setBanner('');
    list?.setSynced(state.flowsSyncedAt);
  } catch (e) {
    metaFlows = [];
    list?.setBanner(`<div class="banner warn">${icon('alert')}<div><b>Showing flows saved in this browser only</b>Could not load saved flows: ${esc(e.hint || e.message)}</div></div>`);
  }
  list?.refresh();
}

const catLabel = (c) => String(c || '').replace(/_/g, ' ').toLowerCase().replace(/^./, (x) => x.toUpperCase());

function mountList() {
  list = listPage(root, {
    title: 'Flows',
    icon: 'flow',
    extraActions: `<button class="btn" data-send-any>${icon('send')} Send a flow</button>`,
    newLabel: 'New flow',
    onNew: openNewFlow,
    getData: rows,
    searchText: (f) => `${f.name} ${f.category} ${f.metaId || ''}`,
    empty: { title: 'No flows yet', text: 'Flows are forms people fill in inside WhatsApp, like sign-ups or bookings.', steps: ['Start from a ready-made form or a blank one', 'Upload it to WhatsApp as a draft', 'Send it to a customer or attach it to a template'] },
    filters: [
      { key: 'status', label: 'Status', options: Object.entries(FLOW_STATUS), get: (f) => f.status },
      { key: 'category', label: 'Category', options: FLOW_CATEGORIES.map((c) => [c, catLabel(c)]), get: (f) => f.category },
    ],
    // List loads from our database; Sync reads WhatsApp and saves (adds new, updates saved)
    onSync: async () => { const msg = await syncFlows(); await syncMeta(false); return msg; },
    columns: [
      { title: 'Name', field: 'name', minWidth: 200, widthGrow: 3, formatter: (c) => {
        const f = c.getRow().getData();
        return `<div class="cell-2l">${f.source === 'local' ? `<a href="#/flows/edit/${esc(f.id)}" class="bs-title">${esc(f.name)}</a>` : `<b>${esc(f.name)}</b>`}
          <div class="small faint">${f.source === 'whatsapp' ? 'Created outside Qunosis' : f.metaId ? `ID ${esc(f.metaId)}` : 'Not on WhatsApp yet'}</div></div>`;
      } },
      { title: 'Category', field: 'category', minWidth: 130, widthGrow: 1, formatter: (c) => esc(catLabel(c.getValue())) },
      { title: 'Screens', field: 'screens', width: 100, formatter: (c) => (c.getValue() ?? '—') },
      { title: 'Status', field: 'status', width: 165, formatter: (c) => `<span class="pill ${FLOW_STATUS_PILL[c.getValue()] || ''}">${esc(FLOW_STATUS[c.getValue()] || c.getValue())}</span>` },
      { title: 'Responses', field: 'metaId', width: 125, sorter: (a, b) => (state.flowResponseCounts?.[a] || 0) - (state.flowResponseCounts?.[b] || 0), formatter: (c) => {
        const f = c.getRow().getData();
        const n = responseCount(f);
        return n === null ? '<span class="faint">—</span>' : `<a href="#/flows/responses/${esc(f.metaId)}">${n}</a>`;
      } },
      { title: 'Checks', field: 'issues', width: 110, formatter: (c) => (c.getValue() ? `<span class="pill bad">${c.getValue()} issue${c.getValue() > 1 ? 's' : ''}</span>` : '<span class="pill ok">Valid</span>') },
      { title: 'Updated', field: 'updatedAt', width: 170, sorter: (a, b) => Date.parse(a || 0) - Date.parse(b || 0), formatter: (c) => fmtDate(c.getValue()) },
      { width: 230, actions: (f) => actionButtons([
        f.metaId && { act: 'responses', icon: 'clipboard', title: 'See responses', kind: 'info' },
        f.metaId && ['DRAFT', 'PUBLISHED'].includes(f.status) && !f.issues && { act: 'send', icon: 'send', title: 'Send flow', kind: 'brand' },
        f.source === 'local' && { act: 'copy', icon: 'copy', title: 'Duplicate', kind: 'info' },
        f.source === 'local' && { act: 'edit', icon: 'edit', title: 'Edit', kind: 'ok' },
        { act: 'more', icon: 'more', title: 'More', kind: '' },
      ]) },
    ],
    onAction: (act, f, btn) => {
      if (act === 'edit') {
        if (f.source !== 'local') return toast('This flow was created outside Qunosis, so it can\'t be edited here.', 'bad');
        location.hash = `#/flows/edit/${f.id}`;
      }
      if (act === 'copy') { duplicateFlow(f.id); toast(`Duplicated "${f.name}"`, 'ok'); list.refresh(); }
      if (act === 'send') openSendFlow({ flowId: f.metaId });
      if (act === 'responses') location.hash = `#/flows/responses/${f.metaId}`;
      if (act === 'more') moreMenu(f, btn);
    },
  });
  root.querySelector('[data-send-any]').addEventListener('click', () => openSendFlow());
  syncMeta(false);
}

function moreMenu(f, anchor) {
  const onWa = !!f.metaId;
  popupMenu(anchor, [
    f.source === 'local' && !onWa && { label: 'Upload to WhatsApp', icon: 'external', onClick: () => { location.hash = `#/flows/edit/${f.id}`; } },
    onWa && { label: `See responses (${responseCount(f)})`, icon: 'clipboard', onClick: () => { location.hash = `#/flows/responses/${f.metaId}`; } },
    onWa && { label: 'Preview on WhatsApp', icon: 'eye', onClick: () => metaPreview(f) },
    onWa && f.status === 'DRAFT' && !f.issues && { label: 'Publish', icon: 'check', onClick: () => metaAction(f, 'publish') },
    onWa && { label: 'Create template with this flow', icon: 'template', onClick: () => { location.hash = `#/templates/new?flow=${encodeURIComponent(f.metaId)}&name=${encodeURIComponent(f.name)}`; } },
    onWa && f.status === 'PUBLISHED' && { label: 'Deprecate', icon: 'alert', danger: true, onClick: () => metaAction(f, 'deprecate') },
    { divider: true },
    { label: f.source === 'local' ? 'Delete' : 'Delete draft on WhatsApp', icon: 'trash', danger: true, disabled: f.source !== 'local' && f.status !== 'DRAFT', onClick: () => confirmDelete(f) },
  ]);
}

async function metaPreview(f) {
  try {
    const info = await api(`/api/flows/${f.metaId}`);
    if (info.preview?.preview_url) window.open(info.preview.preview_url, '_blank', 'noopener');
    else toast('No preview available for this flow', 'bad');
  } catch (e) { toast(e.hint || e.message, 'bad'); }
}

async function metaAction(f, act) {
  if (act === 'publish' && !confirm(`Publish "${f.name}"? Published flows can be sent to anyone, and can no longer be deleted (only deprecated).`)) return;
  if (act === 'deprecate' && !confirm(`Deprecate "${f.name}"? It can no longer be sent.`)) return;
  try {
    await api(`/api/flows/${f.metaId}/${act}`, { method: 'POST' });
    forgetFlowInfo(f.metaId);
    toast(act === 'publish' ? 'Flow published' : 'Flow deprecated', 'ok');
    syncMeta(true);
  } catch (e) {
    if (e.validation_errors?.length) showMetaErrors(e.validation_errors, f.name);
    else toast(e.hint || e.message, 'bad');
  }
}

function confirmDelete(f) {
  const canRemote = f.metaId && f.status === 'DRAFT';
  modal({
    title: 'Delete flow?',
    body: `<p style="margin:0 0 10px">Delete <b>${esc(f.name)}</b>? This can't be undone.</p>
      ${canRemote ? `<label class="chk"><input type="checkbox" id="del-remote" ${f.source === 'whatsapp' ? 'checked disabled' : ''}> Also delete the draft on WhatsApp</label>` : ''}
      ${f.metaId && f.status === 'PUBLISHED' ? '<p class="small muted">It stays on WhatsApp: published flows can only be deprecated.</p>' : ''}`,
    footer: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="del-go">Delete</button>',
    onMount: (el, close) => el.querySelector('#del-go').addEventListener('click', async () => {
      const remote = el.querySelector('#del-remote')?.checked;
      try {
        if (remote) await api(`/api/flows/${f.metaId}`, { method: 'DELETE' });
        if (f.source === 'local') deleteFlow(f.id);
        close(); toast('Flow deleted'); syncMeta(true);
      } catch (e) { toast(e.hint || e.message, 'bad'); }
    }),
  });
}

function openNewFlow() {
  modal({
    title: 'New flow',
    wide: true,
    body: `<p class="muted small" style="margin-top:0">Start from a template and edit it in the builder, or start blank.</p>
      <div class="tpl-grid">
        ${FLOW_TEMPLATES.map((t) => `<button class="tpl-card" data-new="${t.key}"><div class="ic">${icon(t.icon)}</div><b>${esc(t.title)}</b><p>${esc(t.description)}</p>
          <span class="small faint">${t.model.screens.length} screen${t.model.screens.length > 1 ? 's' : ''} · ${t.model.category.replace(/_/g, ' ').toLowerCase()}</span></button>`).join('')}
        <button class="tpl-card blank" data-new="blank"><div class="ic">${icon('plus')}</div><b>Blank flow</b><p>Build your own form: text inputs, dropdowns, choices, dates and opt-ins.</p></button>
      </div>`,
    onMount: (el, close) => el.querySelectorAll('[data-new]').forEach((b) => b.addEventListener('click', () => { close(); location.hash = `#/flows/new/${b.dataset.new}`; })),
  });
}

function metaErrorsHtml(errors) {
  return `<ul class="issues">${errors.map((e) => `<li>${icon('alert', 'width="15" height="15" style="flex:none;margin-top:2px"')}<div>
    <b>${esc(e.error || e.error_type || 'Error')}</b> ${esc(e.message || '')}
    ${e.pointers?.length ? `<code>${e.pointers.map((p) => esc(p.path)).join(' · ')}</code>` : ''}
    ${e.line_start ? `<code>line ${e.line_start}${e.column_start ? `:${e.column_start}` : ''}</code>` : ''}</div></li>`).join('')}</ul>`;
}
function showMetaErrors(errors, name) {
  modal({ title: `Meta validation errors · ${name}`, body: metaErrorsHtml(errors || []), footer: '<button class="btn" data-close>Close</button>' });
}

// ===========================================================================
// Builder
// ===========================================================================
const b = { rec: null, model: null, screen: 0, panel: 'preview', flowId: null, flowStatus: null, open: new Set() };

function mountBuilder(id) {
  const rec = getFlow(id);
  if (!rec) {
    root.innerHTML = page({ title: 'Flow not found', back: { href: '#/flows', label: 'Back to flows' }, body: `<div class="empty">${icon('flow')}<h4>This flow doesn't exist</h4>It may have been deleted. <a href="#/flows">Back to flows</a></div>` });
    return;
  }
  b.rec = rec;
  b.model = rec.model;
  b.screen = 0;
  b.flowId = rec.metaId;
  b.flowStatus = rec.metaStatus;
  b.panel = 'preview';
  b.open = new Set();
  root.innerHTML = page({
    wide: true,
    back: { href: '#/flows', label: 'Back to flows' },
    title: `<span id="flow-title">${esc(b.model.name)}</span>`,
    sub: `Flow builder · <span class="pill plain">Flow JSON ${FLOW_JSON_VERSION}</span> <span class="small faint" id="flow-saved"></span>`,
    actions: '<span id="check-chip"></span>',
    body: `
    <div class="builder">
      <div>
        <div class="card" style="margin-bottom:16px"><div class="card-b" id="settings"></div></div>
        <div class="card" id="screens-card"></div>
        <div class="card" style="margin-top:16px"><div class="card-b" id="save-box"></div></div>
      </div>
      <div style="position:sticky;top:0">
        <div class="seg" style="margin-bottom:12px" id="panel-tabs">
          <button data-p="preview">Preview</button><button data-p="json">Flow JSON</button><button data-p="checks">Checks</button>
        </div>
        <div id="panel"></div>
      </div>
    </div>`,
  });
  root.querySelector('#panel-tabs').addEventListener('click', (e) => {
    const p = e.target.closest('[data-p]')?.dataset.p;
    if (p) { b.panel = p; renderPanel(); }
  });
  root.querySelector('#flow-saved').textContent = `· Saved in this browser ${fmtDate(rec.updatedAt)}`;
  renderSettings();
  renderScreens();
  renderSave();
  renderPanel();
}

function renderSettings() {
  const m = b.model;
  root.querySelector('#settings').innerHTML = `
    <div class="grid2">
      <label class="field"><span>Flow name</span><input class="input" data-m="name" value="${esc(m.name)}"></label>
      <label class="field"><span>Category</span><select class="input" data-m="category">${FLOW_CATEGORIES.map((c) => `<option value="${c}" ${c === m.category ? 'selected' : ''}>${c.replace(/_/g, ' ').toLowerCase().replace(/^./, (x) => x.toUpperCase())}</option>`).join('')}</select></label>
    </div>
    <div class="grid2">
      <label class="field" style="margin:0"><span>Message text (sent with the flow)</span><input class="input" data-m="message" value="${esc(m.message)}"></label>
      <label class="field" style="margin:0"><span>Button text <span class="faint">(max 30)</span></span><input class="input" data-m="cta" maxlength="30" value="${esc(m.cta)}"></label>
    </div>`;
  root.querySelectorAll('[data-m]').forEach((i) => i.addEventListener('input', () => { m[i.dataset.m] = i.value; changed(); }));
}

function renderScreens() {
  const m = b.model;
  const s = m.screens[b.screen];
  const card = root.querySelector('#screens-card');
  card.innerHTML = `
    <div class="screen-tabs">
      ${m.screens.map((x, i) => `<button class="screen-tab ${i === b.screen ? 'active' : ''}" data-s="${i}"><span class="n">${i + 1}</span>${esc(x.title || x.id)}</button>`).join('')}
      <button class="btn sm ghost" id="add-screen">${icon('plus')} Screen</button>
      <div class="grow"></div>
      ${m.screens.length > 1 ? `<button class="btn sm ghost danger" id="del-screen">${icon('trash')} Remove screen</button>` : ''}
    </div>
    <div class="card-b">
      <div class="grid2 m-stack" style="grid-template-columns:1fr 1fr 1fr">
        <label class="field"><span>Screen title</span><input class="input" data-sc="title" value="${esc(s.title)}"></label>
        <label class="field"><span>Screen ID</span><input class="input mono" data-sc="id" value="${esc(s.id)}"><small>Capital letters and _ only</small></label>
        <label class="field"><span>${b.screen === m.screens.length - 1 ? 'Submit button' : 'Next button'} <span class="faint">(max ${LIMITS.Footer.label})</span></span><input class="input" data-sc="footer" maxlength="35" value="${esc(s.footer)}"></label>
      </div>
      <div id="fields">${s.fields.map((f, i) => fieldCard(f, i, s.fields.length)).join('') || '<div class="empty small">No fields yet. Add one below.</div>'}</div>
      <div class="row" style="margin-top:12px;align-items:flex-start"><span class="small muted" style="padding-top:6px;white-space:nowrap">Add field</span>
        <div class="add-menu">${Object.entries(FIELD_KINDS).map(([k, v]) => `<button data-add="${k}">+ ${v.label}</button>`).join('')}</div></div>
    </div>`;

  card.querySelectorAll('[data-s]').forEach((x) => x.addEventListener('click', () => { b.screen = Number(x.dataset.s); renderScreens(); renderPanel(); }));
  card.querySelector('#add-screen').addEventListener('click', () => {
    const n = m.screens.length + 1;
    let id = `SCREEN_${['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT'][n - 1] || 'X'}`;
    while (m.screens.some((x) => x.id === id)) id += '_B';
    m.screens.push({ id, title: `Step ${n}`, footer: 'Submit', fields: [{ kind: 'input', name: `answer_${n}`, label: 'Your answer', inputType: 'text', required: true }] });
    m.screens.slice(0, -1).forEach((x) => { if (x.footer === 'Submit') x.footer = 'Continue'; });
    b.screen = m.screens.length - 1;
    renderScreens(); changed();
  });
  card.querySelector('#del-screen')?.addEventListener('click', () => {
    if (!confirm(`Remove screen "${s.title}"?`)) return;
    m.screens.splice(b.screen, 1);
    b.screen = Math.max(0, b.screen - 1);
    renderScreens(); changed();
  });
  card.querySelectorAll('[data-sc]').forEach((i) => i.addEventListener('input', () => {
    if (i.dataset.sc === 'id') {
      const v = screenId(i.value, '');
      if (v !== i.value) { const pos = i.selectionStart; i.value = v; i.setSelectionRange(pos, pos); }
      s.id = v;
    } else s[i.dataset.sc] = i.value;
    if (i.dataset.sc === 'title') card.querySelector(`.screen-tab[data-s="${b.screen}"]`).innerHTML = `<span class="n">${b.screen + 1}</span>${esc(s.title || s.id)}`;
    changed();
  }));
  card.querySelectorAll('[data-add]').forEach((x) => x.addEventListener('click', () => {
    const kind = x.dataset.add;
    const meta = FIELD_KINDS[kind];
    const f = { kind };
    if (meta.input) {
      const all = m.screens.flatMap((sc) => sc.fields.map((ff) => ff.name));
      let base = slug(meta.label);
      let name = base; let k = 2;
      while (all.includes(name)) name = `${base}_${k++}`;
      Object.assign(f, { name, label: kind === 'optin' ? 'I agree to receive updates on WhatsApp' : meta.label, required: false });
      if (kind === 'input') f.inputType = 'text';
      if (meta.options) f.options = [{ title: 'Option 1' }, { title: 'Option 2' }];
    } else f.text = kind === 'heading' ? 'New heading' : 'Some helpful text';
    s.fields.push(f);
    b.open.add(f);
    renderScreens(); changed();
  }));
  bindFields(s);
}

function validationFields(f) {
  const key = f.validation || (f.pattern ? 'custom' : 'none');
  const canPattern = PATTERN_TYPES.includes(f.inputType || 'text');
  return `
    <div class="full" style="border-top:1px dashed var(--line);padding-top:10px;margin-top:2px">
      <div class="small" style="font-weight:650;margin-bottom:8px">${icon('shield', 'width="13" height="13" style="vertical-align:-2px"')} Validation <span class="faint" style="font-weight:400">(checked on the phone before the customer can continue)</span></div>
      <div class="fld-body m-stack" style="margin:0;grid-template-columns:1.4fr .6fr .6fr">
        <label class="field"><span>Rule</span><select class="input" data-f="validation">${Object.entries(VALIDATION_PRESETS).map(([k, v]) => `<option value="${k}" ${k === key ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select></label>
        <label class="field"><span>Min chars</span><input class="input" type="number" min="0" data-f="minChars" value="${esc(f.minChars ?? '')}"></label>
        <label class="field"><span>Max chars</span><input class="input" type="number" min="1" data-f="maxChars" value="${esc(f.maxChars ?? '')}"></label>
        ${canPattern ? `<label class="field full"><span>Pattern (regex) <span class="faint">${key === 'custom' ? '' : '· set by the rule, edit to customise'}</span></span><input class="input mono" data-f="pattern" placeholder="e.g. ^[0-9]{6}$" value="${esc(f.pattern || '')}"></label>`
    : `<div class="small faint full">Patterns don't apply to input type "${esc(f.inputType)}". WhatsApp checks the ${esc(f.inputType)} format itself.</div>`}
      </div>
    </div>`;
}

function fieldCard(f, i, n) {
  const meta = FIELD_KINDS[f.kind];
  const open = b.open.has(f);
  const title = meta.input ? f.label : f.text;
  let body = '';
  if (open) {
    if (!meta.input) {
      body = `<label class="field full"><span>Text</span><textarea class="input" data-f="text" rows="2">${esc(f.text)}</textarea></label>`;
    } else {
      const lim = LIMITS[meta.component]?.label;
      body = `
        <label class="field"><span>Label <span class="faint">(max ${lim})</span></span><input class="input" data-f="label" maxlength="${lim}" value="${esc(f.label)}"></label>
        <label class="field"><span>Field name <span class="faint">(in the response)</span></span><input class="input mono" data-f="name" value="${esc(f.name)}"></label>
        ${f.kind === 'input' ? `<label class="field"><span>Input type</span><select class="input" data-f="inputType">${INPUT_TYPES.map((t) => `<option ${t === f.inputType ? 'selected' : ''}>${t}</option>`).join('')}</select></label>` : ''}
        ${['input', 'textarea'].includes(f.kind) ? `<label class="field"><span>Helper text <span class="faint">(${f.pattern ? 'required with a pattern' : 'optional'})</span></span><input class="input" data-f="helper" maxlength="80" value="${esc(f.helper || '')}"></label>` : ''}
        ${f.kind === 'input' ? validationFields(f) : ''}
        ${f.kind === 'textarea' ? `<label class="field"><span>Max length <span class="faint">(default 600)</span></span><input class="input" type="number" min="1" data-f="maxLength" value="${esc(f.maxLength || '')}"></label>` : ''}
        ${meta.options ? `<label class="field full"><span>Options <span class="faint">(one per line, max ${LIMITS[meta.component].optionTitle} chars each, up to ${LIMITS[meta.component].maxOptions})</span></span>
          <textarea class="input" data-f="options" rows="${Math.min(8, (f.options || []).length + 1)}">${esc((f.options || []).map((o) => o.title).join('\n'))}</textarea></label>` : ''}
        <label class="chk full"><input type="checkbox" data-f="required" ${f.required ? 'checked' : ''}> Required</label>`;
    }
  }
  return `<div class="fld" data-i="${i}">
    <div class="fld-h">
      <span class="kind">${meta.label}</span>
      <span class="lbl" data-toggle style="cursor:pointer">${esc(title || '')}${meta.input && f.required ? ' <span style="color:var(--brand)">*</span>' : ''}</span>
      <button class="btn sm ghost icon-btn" data-mv="-1" ${i === 0 ? 'disabled' : ''} title="Move up">${icon('up')}</button>
      <button class="btn sm ghost icon-btn" data-mv="1" ${i === n - 1 ? 'disabled' : ''} title="Move down">${icon('down')}</button>
      <button class="btn sm ghost" data-toggle>${open ? 'Done' : 'Edit'}</button>
      <button class="btn sm ghost icon-btn danger" data-del title="Remove">${icon('trash')}</button>
    </div>
    ${open ? `<div class="fld-body">${body}</div>` : ''}
  </div>`;
}

function bindFields(s) {
  root.querySelectorAll('#fields .fld').forEach((card) => {
    const i = Number(card.dataset.i);
    const f = s.fields[i];
    card.querySelectorAll('[data-toggle]').forEach((t) => t.addEventListener('click', () => { b.open.has(f) ? b.open.delete(f) : b.open.add(f); renderScreens(); }));
    card.querySelector('[data-del]').addEventListener('click', () => { s.fields.splice(i, 1); renderScreens(); changed(); });
    card.querySelectorAll('[data-mv]').forEach((x) => x.addEventListener('click', () => {
      const j = i + Number(x.dataset.mv);
      [s.fields[i], s.fields[j]] = [s.fields[j], s.fields[i]];
      renderScreens(); changed();
    }));
    card.querySelectorAll('[data-f]').forEach((inp) => {
      const k = inp.dataset.f;
      const ev = inp.type === 'checkbox' || inp.tagName === 'SELECT' ? 'change' : 'input';
      inp.addEventListener(ev, () => {
        if (k === 'required') f.required = inp.checked;
        else if (k === 'options') f.options = inp.value.split('\n').map((t) => t.trim()).filter(Boolean).map((title) => ({ title }));
        else if (k === 'name') { f.name = slug(inp.value, ''); if (f.name !== inp.value) inp.value = f.name; }
        else if (k === 'validation') {
          const { label, ...p } = VALIDATION_PRESETS[inp.value] || {};
          f.validation = inp.value;
          if (inp.value === 'none') { delete f.pattern; delete f.minChars; delete f.maxChars; }
          else if (inp.value !== 'custom') { delete f.pattern; delete f.minChars; delete f.maxChars; Object.assign(f, p); }
          renderScreens(); changed(); return;
        } else if (['minChars', 'maxChars', 'maxLength'].includes(k)) {
          if (inp.value === '') delete f[k]; else f[k] = Number(inp.value);
        } else if (k === 'pattern') {
          if (inp.value === '') delete f.pattern; else f.pattern = inp.value;
          if (f.validation && f.validation !== 'custom') { f.validation = 'custom'; const sel = card.querySelector('[data-f=validation]'); if (sel) sel.value = 'custom'; }
        } else if (k === 'inputType') { f[k] = inp.value; renderScreens(); changed(); return; }
        else f[k] = inp.value;
        const lbl = card.querySelector('.lbl');
        lbl.innerHTML = `${esc(FIELD_KINDS[f.kind].input ? f.label : f.text)}${FIELD_KINDS[f.kind].input && f.required ? ' <span style="color:var(--brand)">*</span>' : ''}`;
        changed();
      });
    });
  });
}

let changeTimer;
function changed() {
  clearTimeout(changeTimer);
  const saved = root.querySelector('#flow-saved');
  if (saved) saved.textContent = '· Saving…';
  changeTimer = setTimeout(() => { persist(); renderPanel(); renderSave(); }, 300);
}
function persist() {
  if (!b.rec) return;
  b.rec.model = b.model;
  b.rec.metaId = b.flowId;
  b.rec.metaStatus = b.flowStatus;
  saveFlow(b.rec);
  const t = root.querySelector('#flow-title');
  if (t) t.textContent = b.model.name;
  const saved = root.querySelector('#flow-saved');
  if (saved) saved.textContent = `· Saved in this browser ${fmtDate(b.rec.updatedAt)}`;
}

function renderPanel() {
  root.querySelectorAll('#panel-tabs [data-p]').forEach((x) => x.classList.toggle('active', x.dataset.p === b.panel));
  const { errors, json } = validateModel(b.model);
  root.querySelector('#check-chip').innerHTML = errors.length
    ? `<span class="pill bad" style="cursor:pointer" id="chip-go">${errors.length} issue${errors.length > 1 ? 's' : ''} to fix</span>`
    : '<span class="pill ok">Ready to upload</span>';
  root.querySelector('#chip-go')?.addEventListener('click', () => { b.panel = 'checks'; renderPanel(); });
  const panel = root.querySelector('#panel');

  if (b.panel === 'json') {
    panel.innerHTML = `<div class="card"><div class="card-h"><h3>Flow JSON</h3><div class="grow"></div><button class="btn sm" id="copy-json">Copy</button></div>
      <div class="card-b" style="padding:12px"><pre class="json">${esc(JSON.stringify(json, null, 2))}</pre></div></div>`;
    panel.querySelector('#copy-json').addEventListener('click', () => copyText(JSON.stringify(json, null, 2)));
    return;
  }
  if (b.panel === 'checks') {
    panel.innerHTML = `<div class="card"><div class="card-h"><h3>Local checks</h3></div><div class="card-b">
      ${errors.length ? `<ul class="issues">${errors.map((e) => `<li>${icon('alert', 'width="15" height="15" style="flex:none;margin-top:2px"')}<div>${esc(e.message)}${e.path ? `<code>${esc(e.path)}</code>` : ''}</div></li>`).join('')}</ul>`
        : `<ul class="issues"><li class="ok">${icon('check', 'width="15" height="15"')}<div>All local checks passed. Meta runs its own validation on upload and any errors will show here.</div></li></ul>`}
      <p class="small muted" style="margin-bottom:0">Checks: screen IDs, one Footer per screen, terminal screen, field names, label lengths, option counts, opt-in limits, navigation targets.</p>
      </div></div>`;
    return;
  }
  panel.innerHTML = phonePreview(b.model.screens[b.screen], b.screen, b.model.screens.length);
}

function phonePreview(s, idx, total) {
  if (!s) return '';
  const parts = s.fields.map((f) => {
    switch (f.kind) {
      case 'heading': return `<div class="pv-h">${esc(f.text)}</div>`;
      case 'text': return `<div class="pv-t">${esc(f.text)}</div>`;
      case 'input': return `<div class="pv-in">${esc(f.label)}${f.required ? '' : ' (optional)'}</div>${f.helper ? `<div class="pv-t" style="font-size:11.5px;margin-top:-8px">${esc(f.helper)}</div>` : ''}`;
      case 'textarea': return `<div class="pv-in area">${esc(f.label)}${f.required ? '' : ' (optional)'}</div>`;
      case 'dropdown': return `<div class="pv-in dd">${esc(f.label)}${f.required ? '' : ' (optional)'}</div>`;
      case 'date': return `<div class="pv-in date">${esc(f.label)}</div>`;
      case 'radio': case 'checkbox':
        return `<div class="pv-lbl">${esc(f.label)}${f.required ? '' : ' <span style="font-weight:400;color:#8696a0">(optional)</span>'}</div><div>${(f.options || []).map((o) => `<div class="pv-opt"><i class="${f.kind === 'checkbox' ? 'sq' : ''}"></i>${esc(o.title)}</div>`).join('')}</div>`;
      case 'optin': return `<div class="pv-optin"><i></i><span>${esc(f.label)}</span></div>`;
      default: return '';
    }
  }).join('');
  return `<div class="phone"><div class="phone-screen">
    <div class="phone-top"><span class="x">✕</span><b>${esc(s.title || s.id)}</b><span class="x">⋮</span></div>
    <div class="phone-body">${parts}</div>
    <div class="phone-foot"><button>${esc(s.footer || 'Submit')}</button><small>Managed by Qunosis. <u>Learn more</u></small></div>
  </div></div>
  <div class="small muted" style="text-align:center;margin-top:10px">Screen ${idx + 1} of ${total} · approximate preview. Use "Preview" in the flow list for Meta's exact rendering.</div>`;
}

function renderSave() {
  const box = root.querySelector('#save-box');
  if (!box) return;
  const { errors } = validateModel(b.model);
  const existing = b.flowId;
  box.innerHTML = `
    <div class="row" style="flex-wrap:wrap">
      <div class="grow">
        <b>${existing ? 'Update this flow on WhatsApp' : 'Upload to WhatsApp'}</b>
        <div class="small muted">Your changes save in this browser automatically. ${existing ? `On WhatsApp as <span class="mono">${esc(b.flowId)}</span> · ${esc(b.flowStatus)}. Re-upload to send the latest version.` : 'Upload it to your WhatsApp Business Account to send it or use it in a bot.'}</div>
      </div>
      <button class="btn" id="save-draft" ${errors.length ? 'disabled' : ''}>${existing ? 'Re-upload JSON' : 'Upload as draft'}</button>
      <button class="btn primary" id="save-pub" ${errors.length ? 'disabled' : ''}>${existing ? 'Upload & publish' : 'Upload & publish'}</button>
    </div>
    ${errors.length ? `<div class="small" style="color:var(--bad);margin-top:8px">Fix ${errors.length} issue${errors.length > 1 ? 's' : ''} first (see Checks).</div>` : ''}
    <div class="small muted" style="margin-top:8px">Tip: keep it as a <b>draft</b> to test on the test phone first. Drafts can be sent in draft mode. Publishing is final: a published flow can't be deleted, only deprecated.</div>
    <div id="save-result"></div>`;
  box.querySelector('#save-draft').addEventListener('click', () => save(false));
  box.querySelector('#save-pub').addEventListener('click', () => {
    if (confirm('Publish this flow? Published flows cannot be deleted later (only deprecated).')) save(true);
  });
}

async function save(publish) {
  const { errors, json } = validateModel(b.model);
  if (errors.length) { b.panel = 'checks'; renderPanel(); return; }
  const box = root.querySelector('#save-box');
  box.querySelectorAll('button').forEach((x) => { x.disabled = true; });
  const out = box.querySelector('#save-result');
  out.innerHTML = `<div class="result" style="margin-top:12px"><span class="spinner"></span> ${b.flowId ? 'Uploading Flow JSON…' : 'Creating flow, uploading Flow JSON…'}${publish ? ' then publishing…' : ''}</div>`;
  try {
    let r;
    if (!b.flowId) {
      r = await api('/api/flows', { method: 'POST', body: { name: b.model.name, categories: [b.model.category], flowJson: json, publish } });
      b.flowId = r.id;
      b.flowStatus = r.status;
    } else {
      r = await api(`/api/flows/${b.flowId}/assets`, { method: 'POST', body: { flowJson: json } });
      if (!r.validation_errors?.length && publish) {
        await api(`/api/flows/${b.flowId}/publish`, { method: 'POST' });
        b.flowStatus = 'PUBLISHED';
      }
    }
    forgetFlowInfo(b.flowId);
    state.flows = null;
    persist();
    renderSave();
    const out2 = root.querySelector('#save-result');
    if (r.validation_errors?.length) {
      out2.innerHTML = `<div style="margin-top:12px"><div class="banner warn">${icon('alert')}<div><b>Flow saved as draft, but Meta found ${r.validation_errors.length} issue${r.validation_errors.length > 1 ? 's' : ''}</b>Fix them in the builder and click "Re-upload JSON".</div></div>${metaErrorsHtml(r.validation_errors)}</div>`;
      return;
    }
    showSuccess(json);
    toast(b.flowStatus === 'PUBLISHED' ? 'Flow published' : 'Draft saved', 'ok');
  } catch (e) {
    // The flow may have been created before a later step (upload, publish) failed: remember it,
    // so trying again re-uploads to the same flow instead of creating another one on WhatsApp.
    if (e.id && !b.flowId) {
      b.flowId = e.id;
      b.flowStatus = e.status && typeof e.status === 'string' ? e.status : 'DRAFT';
      forgetFlowInfo(b.flowId);
      state.flows = null;
      persist();
    }
    renderSave();
    const out2 = root.querySelector('#save-result');
    out2.innerHTML = `<div style="margin-top:12px">${errorBox(e, 'Could not save flow')}${e.localErrors ? metaErrorsHtml(e.localErrors) : ''}${e.validation_errors?.length ? metaErrorsHtml(e.validation_errors) : ''}</div>`;
  }
}

function showSuccess(json) {
  const out2 = root.querySelector('#save-result');
  out2.innerHTML = `<div class="result" style="margin-top:12px">
    <div class="row" style="margin-bottom:8px">${icon('check', 'width="16" height="16" style="color:var(--ok)"')}<b>${b.flowStatus === 'PUBLISHED' ? 'Flow published' : 'Draft saved'} with no validation errors</b></div>
    <dl><dt>Flow ID</dt><dd class="mono">${esc(b.flowId)}</dd><dt>Status</dt><dd>${statusPill(b.flowStatus)}</dd><dt>Entry screen</dt><dd class="mono">${esc(json.screens[0].id)}</dd></dl>
    <div class="row" style="margin-top:12px;flex-wrap:wrap">
      <button class="btn primary" id="go-send">${icon('send')} Send to test phone</button>
      ${b.flowStatus === 'DRAFT' ? '<button class="btn" id="go-publish">Publish now</button>' : ''}
      <a class="btn ghost" href="#/flows">Back to flows</a>
    </div></div>`;
  out2.querySelector('#go-send').addEventListener('click', () => openSendFlow({
    flowId: b.flowId, screen: json.screens[0].id, header: b.model.screens[0].title, body: b.model.message, cta: b.model.cta,
  }));
  out2.querySelector('#go-publish')?.addEventListener('click', async () => {
    if (!confirm('Publish this flow? Published flows cannot be deleted later (only deprecated).')) return;
    try { await api(`/api/flows/${b.flowId}/publish`, { method: 'POST' }); b.flowStatus = 'PUBLISHED'; persist(); state.flows = null; forgetFlowInfo(b.flowId); toast('Flow published', 'ok'); renderSave(); showSuccess(json); }
    catch (e) { toast(e.hint || e.message, 'bad'); }
  });
}

export { windowNote };
