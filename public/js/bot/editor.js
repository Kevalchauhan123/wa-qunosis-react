// Bot Studio editor: palette, canvas (pan / zoom / drag / connect), inspector,
// minimap and a test chat. Changes autosave to the database.
import { esc, icon, toast, modal, loadFlows, loadTemplates, errorBox } from '../core.js';
import {
  NODE_TYPES, STATUSES, STATUS_LABEL, isTrigger, outputsOf, edgeLabel, makeNode, uid,
  loadBots, getBot, saveBot, deleteBot, listBots, botAccounts, isMultiOut, templateReplies,
} from './store.js';
import { listFlows, getFlow } from '../library/flows-store.js';
import { listAllTemplates as listTemplates, getAnyTemplate as getTemplate, setRemoteTemplates, effective, varsIn, TPL_STATUS } from '../library/templates-store.js';
import { fmtDate, accountOptions } from './list.js';
import { createSimulator } from './simulator.js';
import { templateBubble } from '../library/template-preview.js';

const MIN_Z = 0.3;
const MAX_Z = 1.6;

let S = null; // editor state for the mounted bot
let seq = 0;

// The graph comes from the API and ends up in HTML (ids in attributes, positions in styles).
// Keep ids to safe characters and positions to numbers, so saved data can't inject markup.
const safeId = (v) => String(v ?? '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
function cleanGraph(bot) {
  bot.nodes = (Array.isArray(bot.nodes) ? bot.nodes : []).filter((n) => n && NODE_TYPES[n.type])
    .map((n) => ({ ...n, id: safeId(n.id), x: num(n.x), y: num(n.y), data: n.data && typeof n.data === 'object' ? n.data : {} }));
  bot.edges = (Array.isArray(bot.edges) ? bot.edges : []).filter(Boolean)
    .map((e) => ({ ...e, id: safeId(e.id), from: safeId(e.from), to: safeId(e.to), fromPort: String(e.fromPort ?? '') }));
  return bot;
}
function cleanViewport(v) {
  return { x: num(v?.x, 80), y: num(v?.y, 80), zoom: Math.min(MAX_Z, Math.max(MIN_Z, num(v?.zoom, 1))) };
}

export async function mountEditor(el, id) {
  const me = ++seq;
  el.innerHTML = '<div class="page"><div class="empty"><span class="spinner"></span> Loading bot…</div></div>';
  try { await loadBots(true); } catch (e) {
    if (me === seq) el.innerHTML = `<div class="page">${errorBox(e, 'Could not load the bot')}</div>`;
    return;
  }
  if (me !== seq) return;
  const bot = getBot(id);
  if (!bot) {
    el.innerHTML = `<div class="page"><div class="empty">${icon('bot')}<h4>Bot not found</h4>It may have been deleted. <a href="#/bot">Back to Bot Studio</a></div></div>`;
    return;
  }
  S = {
    el, bot: cleanGraph(JSON.parse(JSON.stringify(bot))), sel: null, drag: null, vp: cleanViewport(bot.viewport),
    saveTimer: null, savedAt: bot.updatedAt, flows: null, panel: null, sim: null, listeners: [],
  };

  el.innerHTML = `
  <div class="bs">
    <header class="bs-bar">
      <a href="#/bot" class="btn ghost icon-btn" title="Back to Bot Studio">${icon('left')}</a>
      <input class="bs-name" id="bs-name" value="${esc(S.bot.title)}" maxlength="60" aria-label="Bot title">
      <select class="input bs-status" id="bs-status">${STATUSES.map((s) => `<option value="${s}" ${s === S.bot.status ? 'selected' : ''}>${STATUS_LABEL[s]}</option>`).join('')}</select>
      <label class="row small" title="When no trigger matches, AI replies"><span class="switch"><input type="checkbox" id="bs-ai" ${S.bot.aiFallback ? 'checked' : ''}><span></span></span>AI fallback</label>
      <div class="grow"></div>
      <span id="bs-issues"></span>
      <span class="small muted" id="bs-saved"></span>
      <button class="btn" id="bs-settings" title="Bot settings">${icon('more')}</button>
      <button class="btn" id="bs-test">${icon('play')} Test bot</button>
      <button class="btn primary" id="bs-save">${icon('check')} Save</button>
    </header>
    <div class="bs-main">
      <aside class="bs-palette">
        <div class="pal-h">Triggers</div>
        ${paletteItems('trigger')}
        <p class="pal-note">Triggers start a conversation. Drag one onto the canvas and connect it to a node.</p>
        <div class="pal-h">Messages</div>
        ${paletteItems('node', 'message')}
        <div class="pal-h">Logic</div>
        ${paletteItems('node', 'logic')}
        <p class="pal-note">Drag from a dot on the right of a node to another node to connect them.</p>
      </aside>
      <div class="bs-canvas" id="bs-canvas" tabindex="0">
        <div class="bs-world" id="bs-world">
          <svg class="bs-edges" id="bs-edges"></svg>
          <div id="bs-labels"></div>
          <div id="bs-nodes"></div>
        </div>
        <div class="bs-zoom">
          <button class="btn icon-btn" data-z="in" title="Zoom in">${icon('plus')}</button>
          <button class="btn icon-btn" data-z="out" title="Zoom out">${icon('minus')}</button>
          <button class="btn icon-btn" data-z="fit" title="Fit to screen">${icon('maximize')}</button>
          <span class="small muted" id="bs-zpct"></span>
        </div>
        <svg class="bs-mini" id="bs-mini"></svg>
        <div class="bs-help small muted">Drag empty space to pan · Ctrl/⌘ + scroll to zoom · Delete removes the selection</div>
      </div>
      <aside class="bs-side hidden" id="bs-side"></aside>
    </div>
  </div>`;

  const $ = (s) => el.querySelector(s);
  $('#bs-name').addEventListener('input', (e) => { S.bot.title = e.target.value; changed(false); });
  $('#bs-status').addEventListener('change', async (e) => {
    const prev = S.bot.status;
    S.bot.status = e.target.value;
    const s = S;
    const ok = await saveNow();
    if (S !== s) return;
    if (ok) toast(S.bot.status === 'active' ? 'Bot is on. It now answers customers on WhatsApp.' : `Status: ${STATUS_LABEL[S.bot.status]}`, 'ok');
    else { S.bot.status = prev; e.target.value = prev; changed(false); }
  });
  $('#bs-ai').addEventListener('change', (e) => { S.bot.aiFallback = e.target.checked; changed(false); });
  $('#bs-save').addEventListener('click', async () => { if (await saveNow()) toast('Bot saved', 'ok'); });
  $('#bs-test').addEventListener('click', () => openPanel(S.panel === 'test' ? null : 'test'));
  $('#bs-settings').addEventListener('click', openSettings);
  el.querySelectorAll('[data-z]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.z === 'fit') return fit();
    zoomAt(S.vp.zoom * (b.dataset.z === 'in' ? 1.2 : 1 / 1.2));
  }));

  initPalette();
  initCanvas();
  renderNodes();
  loadSaved();
  applyViewport();
  renderSaved();
  if (!bot.viewport) fit();
}

export function unmountEditor() {
  seq++;
  if (!S) return;
  if (S.saveTimer) saveNow();
  S.listeners.forEach(([t, ev, fn, o]) => t.removeEventListener(ev, fn, o));
  S.sim?.destroy(); // stop a test run that is still waiting on a Delay
  S = null;
}

const on = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); S.listeners.push([t, ev, fn, o]); };
const nodeById = (id) => S.bot.nodes.find((n) => n.id === id);

// ---------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------
function changed(redraw = true) {
  if (redraw) renderNodes();
  clearTimeout(S.saveTimer);
  S.el.querySelector('#bs-saved').textContent = 'Saving…';
  S.saveTimer = setTimeout(saveNow, 600);
  S.sim?.graphChanged?.();
}
// Resolves true when saved; on failure shows the reason and resolves false.
async function saveNow() {
  const s = S;
  clearTimeout(s.saveTimer);
  s.saveTimer = null;
  s.bot.viewport = { ...s.vp };
  s.el.querySelector('#bs-saved').textContent = 'Saving…';
  try {
    const saved = await saveBot(JSON.parse(JSON.stringify(s.bot)));
    s.savedAt = saved.updatedAt;
    s.bot.status = saved.status;
    if (S === s) renderSaved();
    return true;
  } catch (e) {
    if (S === s) { s.el.querySelector('#bs-saved').textContent = 'Not saved'; toast(e.message, 'bad'); }
    return false;
  }
}
function renderSaved() {
  S.el.querySelector('#bs-saved').textContent = `Saved · ${fmtDate(S.savedAt)}`;
}

// ---------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------
function paletteItems(group, section) {
  return Object.entries(NODE_TYPES).filter(([, t]) => t.group === group && (!section || t.section === section)).map(([type, t]) => `
    <button class="pal-item ${group}" draggable="true" data-type="${type}" title="${esc(t.hint)}">
      <span class="pal-ic">${icon(t.icon)}</span><span>${esc(t.label)}</span>
    </button>`).join('');
}

function initPalette() {
  S.el.querySelectorAll('.pal-item').forEach((b) => {
    b.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-bot-node', b.dataset.type); e.dataTransfer.effectAllowed = 'copy'; });
    b.addEventListener('click', () => addNodeAtCenter(b.dataset.type));
  });
  const cv = S.el.querySelector('#bs-canvas');
  cv.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/x-bot-node')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  cv.addEventListener('drop', (e) => {
    const type = e.dataTransfer.getData('text/x-bot-node');
    if (!type) return;
    e.preventDefault();
    const p = toWorld(e.clientX, e.clientY);
    addNode(type, p.x - 120, p.y - 20, false);
  });
}

function addNodeAtCenter(type) {
  const r = S.el.querySelector('#bs-canvas').getBoundingClientRect();
  const c = toWorld(r.left + r.width / 2, r.top + r.height / 2);
  const off = (S.bot.nodes.length % 5) * 24;
  // Place to the right of the selected node and auto-connect its free output
  const from = S.sel?.kind === 'node' ? nodeById(S.sel.id) : null;
  if (from && NODE_TYPES[type].group === 'node') {
    const free = outputsOf(from).find((o) => !S.bot.edges.some((e) => e.from === from.id && e.fromPort === o.id));
    const n = makeNode(type, from.x + 320, from.y);
    while (S.bot.nodes.some((o) => Math.abs(o.x - n.x) < 270 && Math.abs(o.y - n.y) < 160)) n.y += 60;
    S.bot.nodes.push(n);
    if (free) S.bot.edges.push({ id: uid('e'), from: from.id, fromPort: free.id, to: n.id });
    changed();
    select({ kind: 'node', id: n.id });
    return;
  }
  addNode(type, c.x - 120 + off, c.y - 60 + off, true);
}

function addNode(type, x, y, quiet) {
  const n = makeNode(type, x, y);
  S.bot.nodes.push(n);
  select({ kind: 'node', id: n.id });
  changed();
  if (!quiet) toast(`${NODE_TYPES[type].label} added`);
  return n;
}

// ---------------------------------------------------------------------------
// Viewport
// ---------------------------------------------------------------------------
function toWorld(cx, cy) {
  const r = S.el.querySelector('#bs-canvas').getBoundingClientRect();
  return { x: (cx - r.left - S.vp.x) / S.vp.zoom, y: (cy - r.top - S.vp.y) / S.vp.zoom };
}
function applyViewport() {
  S.el.querySelector('#bs-world').style.transform = `translate(${S.vp.x}px, ${S.vp.y}px) scale(${S.vp.zoom})`;
  S.el.querySelector('#bs-zpct').textContent = `${Math.round(S.vp.zoom * 100)}%`;
  S.el.querySelector('#bs-canvas').style.backgroundPosition = `${S.vp.x}px ${S.vp.y}px`;
  S.el.querySelector('#bs-canvas').style.backgroundSize = `${20 * S.vp.zoom}px ${20 * S.vp.zoom}px`;
  renderMinimap();
}
function zoomAt(z, cx, cy) {
  const r = S.el.querySelector('#bs-canvas').getBoundingClientRect();
  cx ??= r.left + r.width / 2;
  cy ??= r.top + r.height / 2;
  const nz = Math.min(MAX_Z, Math.max(MIN_Z, z));
  const w = toWorld(cx, cy);
  S.vp.zoom = nz;
  S.vp.x = cx - r.left - w.x * nz;
  S.vp.y = cy - r.top - w.y * nz;
  applyViewport();
  queueViewportSave();
}
function bounds() {
  const els = [...S.el.querySelectorAll('.bn')];
  if (!els.length) return { x: 0, y: 0, w: 400, h: 300 };
  let x1 = Infinity; let y1 = Infinity; let x2 = -Infinity; let y2 = -Infinity;
  els.forEach((d) => {
    const n = nodeById(d.dataset.id);
    x1 = Math.min(x1, n.x); y1 = Math.min(y1, n.y);
    x2 = Math.max(x2, n.x + d.offsetWidth); y2 = Math.max(y2, n.y + d.offsetHeight);
  });
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}
function fit() {
  const r = S.el.querySelector('#bs-canvas').getBoundingClientRect();
  const b = bounds();
  const pad = 60;
  const z = Math.min(MAX_Z, Math.max(MIN_Z, Math.min((r.width - pad * 2) / b.w, (r.height - pad * 2) / b.h, 1)));
  S.vp = { zoom: z, x: (r.width - b.w * z) / 2 - b.x * z, y: (r.height - b.h * z) / 2 - b.y * z };
  applyViewport();
  queueViewportSave();
}
let vpTimer;
function queueViewportSave() { clearTimeout(vpTimer); vpTimer = setTimeout(() => { if (S && !S.saveTimer) saveNow(); }, 800); }

function renderMinimap() {
  const svg = S.el.querySelector('#bs-mini');
  const cv = S.el.querySelector('#bs-canvas').getBoundingClientRect();
  const b = bounds();
  const view = { x: -S.vp.x / S.vp.zoom, y: -S.vp.y / S.vp.zoom, w: cv.width / S.vp.zoom, h: cv.height / S.vp.zoom };
  const x1 = Math.min(b.x, view.x) - 40; const y1 = Math.min(b.y, view.y) - 40;
  const x2 = Math.max(b.x + b.w, view.x + view.w) + 40; const y2 = Math.max(b.y + b.h, view.y + view.h) + 40;
  svg.setAttribute('viewBox', `${x1} ${y1} ${x2 - x1} ${y2 - y1}`);
  svg.innerHTML = [...S.el.querySelectorAll('.bn')].map((d) => {
    const n = nodeById(d.dataset.id);
    return `<rect x="${n.x}" y="${n.y}" width="${d.offsetWidth}" height="${d.offsetHeight}" rx="10" class="${isTrigger(n) ? 'mt' : ''} ${S.sel?.id === n.id ? 'ms' : ''}"/>`;
  }).join('') + `<rect class="mv" x="${view.x}" y="${view.y}" width="${view.w}" height="${view.h}" rx="8"/>`;
}

// ---------------------------------------------------------------------------
// Rendering nodes and edges
// ---------------------------------------------------------------------------
const truncate = (s, n) => (String(s || '').length > n ? `${String(s).slice(0, n)}…` : String(s || ''));
const txt = (s) => `<div class="bn-txt">${esc(s || '') || '<span class="faint">Empty message</span>'}</div>`;

const COND_OPS = { equals: 'equals', not_equals: 'is not', contains: 'contains', gt: 'is greater than', lt: 'is less than', exists: 'is set', not_exists: 'is not set' };
const fillPreview = (body, params = {}, ex = {}) => String(body || '').replace(/\{\{\s*(\d+)\s*\}\}/g, (m, k) => params[k] || ex[k] || m);
function gotoLabel(d) {
  const bot = !d.botId || d.botId === S.bot.id ? S.bot : listBots().find((b) => b.id === d.botId);
  if (!bot) return 'Bot not found';
  const node = bot.nodes.find((x) => x.id === d.nodeId);
  const where = node ? `${NODE_TYPES[node.type]?.label}: ${truncate(node.data.text || node.data.question || node.data.keywords?.join(', ') || '', 24)}` : 'start';
  return bot.id === S.bot.id ? `Go to ${where}` : `Go to bot "${bot.title}" (${where})`;
}

function nodeBody(n) {
  const d = n.data;
  switch (n.type) {
    case 't_campaign': return `<div class="bn-tt">Campaign reply</div><div class="bn-hint">${d.campaign ? `Campaign: <b>${esc(d.campaign)}</b>` : 'Any campaign or template reply'}</div>`;
    case 't_handoff': return '<div class="bn-tt">Handoff</div><div class="bn-hint">Agent hands the chat back to the bot</div>';
    case 't_keyword': return `<div class="bn-tt">Keyword contains</div><div class="bn-kws">${(d.keywords || []).map((k) => `<span>${esc(k)}</span>`).join('') || '<span class="faint">No keywords</span>'}</div>`;
    case 't_any': return '<div class="bn-tt">Any message</div><div class="bn-hint">Matches any inbound message</div>';
    case 'message': return txt(d.text);
    case 'menu': return `${txt(d.text)}<div class="bn-btns">${(d.buttons || []).map((b) => `<div class="bn-btn">${d.style === 'list' ? icon('list', 'width="12" height="12"') : ''}${esc(b.title || 'Untitled')}<span class="port out" data-port="${esc(b.id)}"></span></div>`).join('')}
      <div class="bn-btn fb">FALLBACK<span class="port out" data-port="fallback"></span></div></div>`;
    case 'flow': return `${txt(d.text)}<div class="bn-chip">${icon('clipboard', 'width="13" height="13"')}${esc(d.flowName || 'No flow selected')}</div><div class="bn-btns"><div class="bn-btn">${esc(d.cta || 'Open form')}</div></div>`;
    case 'media': return `<div class="bn-media">${icon(d.mediaType === 'image' ? 'image' : 'file', 'width="22" height="22"')}<span>${esc(d.mediaType)}${d.url ? ` · ${esc(truncate(d.url.replace(/^https?:\/\//, ''), 28))}` : ''}</span></div>${d.caption ? txt(d.caption) : ''}`;
    case 'location': return d.mode === 'request'
      ? `${txt(d.text)}<div class="bn-btns"><div class="bn-btn">${icon('pin', 'width="12" height="12"')} Send location</div></div>`
      : `<div class="bn-media">${icon('pin', 'width="22" height="22"')}<span><b>${esc(d.name || 'Location')}</b><br>${esc(d.address || (d.lat ? `${d.lat}, ${d.lng}` : 'No address'))}</span></div>`;
    case 'capture': return `${txt(d.question)}<div class="bn-chip">Saves to <code>{{${esc(d.variable || 'var')}}}</code> · ${esc(d.validation)}</div>`;
    case 'ai': return `<div class="bn-txt muted">${esc(truncate(d.instructions, 120))}</div><div class="bn-chip">${icon('sparkles', 'width="13" height="13"')}Up to ${esc(d.maxTurns)} AI replies</div>`;
    case 'api': return `<div class="bn-api"><b>${esc(d.method)}</b> ${esc(truncate(d.url, 34))}</div><div class="bn-chip">Saves to <code>{{${esc(d.saveAs || 'result')}}}</code></div>
      <div class="bn-btns"><div class="bn-btn ok">Success<span class="port out" data-port="success"></span></div><div class="bn-btn bad">Error<span class="port out" data-port="error"></span></div></div>`;
    case 'handoff': return `${txt(d.text)}<div class="bn-chip">${icon('headphones', 'width="13" height="13"')}Team: ${esc(d.team || '—')}</div>`;
    case 'media_buttons': return `<div class="bn-media">${icon(d.mediaType === 'image' ? 'image' : d.mediaType === 'video' ? 'play' : 'file', 'width="22" height="22"')}<span>${esc(d.mediaType)}${d.url ? ` · ${esc(truncate(d.url.replace(/^https?:\/\//, ''), 24))}` : ''}</span></div>${txt(d.text)}
      <div class="bn-btns">${(d.buttons || []).map((b) => `<div class="bn-btn">${esc(b.title || 'Untitled')}<span class="port out" data-port="${esc(b.id)}"></span></div>`).join('')}<div class="bn-btn fb">FALLBACK<span class="port out" data-port="fallback"></span></div></div>`;
    case 'cta_url': return `${d.header ? `<div class="bn-tt">${esc(d.header)}</div>` : ''}${txt(d.text)}<div class="bn-btns"><div class="bn-btn">${icon('external', 'width="12" height="12"')} ${esc(d.button || 'Open')}</div></div>`;
    case 'template': {
      const t = d.templateId && getTemplate(d.templateId);
      if (!t) return '<div class="bn-txt faint">No template selected</div>';
      const e = effective(t);
      const qr = templateReplies(n);
      const other = e.buttons.filter((b) => b.type !== 'quick_reply');
      return `<div class="bn-chip" style="margin:0 0 8px">${icon('template', 'width="13" height="13"')}<span class="mono">${esc(t.name)}</span> · ${esc(TPL_STATUS[t.status] || t.status)}</div>${txt(fillPreview(e.body, d.params, e.examples))}
        ${other.length || qr.length ? `<div class="bn-btns">${other.map((b) => `<div class="bn-btn">${esc(b.text)}</div>`).join('')}${qr.map((r) => `<div class="bn-btn">↩ ${esc(r.label)}<span class="port out" data-port="${esc(r.id)}"></span></div>`).join('')}${qr.length ? '<div class="bn-btn fb">FALLBACK<span class="port out" data-port="fallback"></span></div>' : ''}</div>` : ''}`;
    }
    case 'address': return `${txt(d.text)}<div class="bn-btns"><div class="bn-btn">${icon('briefcase', 'width="12" height="12"')} Provide address</div></div><div class="bn-chip">Saves to <code>{{${esc(d.variable || 'address')}}}</code></div>`;
    case 'contact': return `<div class="bn-media">${icon('phone', 'width="22" height="22"')}<span><b>${esc(d.name || 'Contact')}</b><br>${esc(d.phone || '')}${d.org ? ` · ${esc(d.org)}` : ''}</span></div>`;
    case 'sticker': return `<div class="bn-media">${icon('star', 'width="22" height="22"')}<span>Sticker${d.url ? ` · ${esc(truncate(d.url.replace(/^https?:\/\//, ''), 24))}` : ''}</span></div>`;
    case 'reaction': return `<div class="bn-react">${esc(d.emoji || '👍')}</div><div class="bn-hint" style="text-align:center">Reacts to the customer's last message</div>`;
    case 'condition': return `<div class="bn-cond"><code>{{${esc(d.variable || '?')}}}</code> ${esc(COND_OPS[d.op] || d.op)} ${['exists', 'not_exists'].includes(d.op) ? '' : `<b>${esc(d.value)}</b>`}</div>
      <div class="bn-btns"><div class="bn-btn ok">True<span class="port out" data-port="true"></span></div><div class="bn-btn bad">False<span class="port out" data-port="false"></span></div></div>`;
    case 'delay': return `<div class="bn-tt">${icon('clock', 'width="13" height="13"')} Wait ${esc(d.amount)} ${esc(d.unit)}</div>`;
    case 'set_var': return `${d.variable ? `<div class="bn-cond"><code>{{${esc(d.variable)}}}</code> = <b>${esc(d.value)}</b></div>` : ''}${d.tag ? `<div class="bn-kws" style="margin-top:6px"><span>#${esc(d.tag)}</span></div>` : ''}${!d.variable && !d.tag ? '<div class="bn-txt faint">Nothing to set</div>' : ''}`;
    case 'goto': {
      const target = gotoLabel(d);
      return `<div class="bn-tt">${icon('refresh', 'width="13" height="13"')} ${esc(target)}</div>`;
    }
    default: return '';
  }
}

function issuesOf(n) {
  const out = [];
  const d = n.data;
  if (!isTrigger(n) && !S.bot.edges.some((e) => e.to === n.id)) out.push('Not connected: nothing leads to this node');
  if (isTrigger(n) && !S.bot.edges.some((e) => e.from === n.id)) out.push('Trigger is not connected to a node');
  if (['message'].includes(n.type) && !String(d.text || '').trim()) out.push('Message is empty');
  if (n.type === 'menu' && !(d.buttons || []).length) out.push('Menu needs at least one option');
  if (n.type === 'menu' && (d.buttons || []).some((b) => !String(b.title || '').trim())) out.push('A menu option has no title');
  if (n.type === 'flow' && !d.flowName) out.push('Pick a flow to send');
  if (n.type === 'capture' && !/^[a-z_][a-z0-9_]*$/i.test(d.variable || '')) out.push('Variable name must be letters, numbers or _');
  if (n.type === 't_keyword' && !(d.keywords || []).length) out.push('Add at least one keyword');
  if (n.type === 'api' && !/^https?:\/\/.+/.test(d.url || '')) out.push('Enter a full URL starting with https://');
  if (n.type === 'media_buttons' && !(d.buttons || []).length) out.push('Add at least one button');
  if (['media', 'media_buttons', 'sticker'].includes(n.type) && !/^https?:\/\/.+/.test(d.url || '')) out.push('Add a file URL');
  if (n.type === 'cta_url' && !/^https?:\/\/.+/.test(d.url || '')) out.push('Enter a URL starting with https://');
  if (n.type === 'cta_url' && !String(d.button || '').trim()) out.push('Add the button text');
  if (n.type === 'template') {
    const t = d.templateId && getTemplate(d.templateId);
    if (!t) out.push('Pick a template');
    else {
      if (t.status !== 'approved') out.push(`Template is "${TPL_STATUS[t.status] || t.status}". Only approved templates can be sent`);
      varsIn(effective(t).body).forEach((k) => { if (!String(d.params?.[k] || '').trim()) out.push(`Fill in {{${k}}} of the template`); });
    }
  }
  if (n.type === 'flow' && d.localId) {
    const f = getFlow(d.localId);
    if (!f) out.push('The selected flow was deleted');
    else if (!f.metaId) out.push('Upload this flow to WhatsApp first (Flows page)');
  }
  if (n.type === 'contact' && (!d.name || !d.phone)) out.push('Add a name and phone number');
  if (n.type === 'condition' && !d.variable) out.push('Pick the variable to check');
  if (n.type === 'set_var' && !d.variable && !d.tag) out.push('Set a variable or a tag');
  if (n.type === 'goto') {
    const bot = !d.botId || d.botId === S.bot.id ? S.bot : listBots().find((b) => b.id === d.botId);
    if (!bot) out.push('The target bot was deleted');
    else if (d.nodeId && !bot.nodes.some((x) => x.id === d.nodeId)) out.push('The target step was deleted');
    else if (!d.nodeId && bot.id === S.bot.id) out.push('Pick the step to jump to');
  }
  return out;
}

// Flows and templates saved in the database (via the API)
let savedFlows = [];
async function loadSaved() {
  const [f, t] = await Promise.allSettled([loadFlows(), loadTemplates()]);
  savedFlows = f.status === 'fulfilled' ? f.value.filter((x) => ['DRAFT', 'PUBLISHED'].includes(x.status)) : [];
  setRemoteTemplates(t.status === 'fulfilled' ? t.value : []);
  if (!S?.el?.querySelector('.bs')) return;
  renderNodes();
  if (S.sel) renderInspector();
}

function renderNodes() {
  const box = S.el.querySelector('#bs-nodes');
  let total = 0;
  box.innerHTML = S.bot.nodes.map((n) => {
    const t = NODE_TYPES[n.type];
    const outs = outputsOf(n);
    const multi = isMultiOut(n);
    const hasOut = S.bot.edges.some((e) => e.from === n.id);
    const end = !isTrigger(n) && !hasOut;
    const iss = issuesOf(n);
    total += iss.length;
    const running = S.sim?.activeNode === n.id;
    return `<div class="bn ${isTrigger(n) ? 'trigger' : ''} t-${n.type} ${S.sel?.kind === 'node' && S.sel.id === n.id ? 'sel' : ''} ${iss.length ? 'has-issue' : ''} ${running ? 'running' : ''}" data-id="${n.id}" style="left:${n.x}px;top:${n.y}px">
      <div class="bn-h">
        <span class="bn-ic">${icon(t.icon)}</span>
        <span class="bn-type">${isTrigger(n) ? 'Trigger' : esc(t.label)}</span>
        ${iss.length ? `<span class="bn-warn" title="${esc(iss.join('\n'))}">${icon('alert')}</span>` : ''}
        ${end && !['handoff', 'goto'].includes(n.type) ? '<span class="bn-endtag">End</span>' : ''}
        <button class="bn-more" data-more title="More">${icon('more')}</button>
      </div>
      <div class="bn-b">${nodeBody(n)}</div>
      ${!isTrigger(n) ? '<span class="port in" title="Connect here"></span>' : ''}
      ${!multi && outs.length ? '<span class="port out single" data-port="out" title="Drag to connect"></span>' : ''}
      ${end && n.type !== 'goto' ? `<div class="bn-end"><b>${n.type === 'handoff' ? 'HANDOFF' : 'END'}</b>${n.type === 'handoff' ? 'A human agent takes over the chat.' : 'Conversation stops here — no further bot messages.'}</div>` : ''}
    </div>`;
  }).join('');
  const chip = S.el.querySelector('#bs-issues');
  const noTrigger = !S.bot.nodes.some(isTrigger);
  const count = total + (noTrigger ? 1 : 0);
  chip.innerHTML = count
    ? `<button class="pill warn issue-btn" title="Click to see what to fix">${icon('alert', 'width="12" height="12"')} ${count} to fix</button>`
    : `<span class="pill ok">${icon('check', 'width="12" height="12"')} Ready</span>`;
  chip.querySelector('.issue-btn')?.addEventListener('click', showIssues);
  renderEdges();
  renderMinimap();
}

function portPos(nodeId, port, side) {
  const nodeEl = S.el.querySelector(`.bn[data-id="${nodeId}"]`);
  if (!nodeEl) return null;
  const p = side === 'in' ? nodeEl.querySelector('.port.in') : nodeEl.querySelector(`.port.out[data-port="${CSS.escape(port)}"]`);
  if (!p) return null;
  const wr = S.el.querySelector('#bs-world').getBoundingClientRect();
  const r = p.getBoundingClientRect();
  return { x: (r.left + r.width / 2 - wr.left) / S.vp.zoom, y: (r.top + r.height / 2 - wr.top) / S.vp.zoom };
}
const curve = (a, b) => {
  const dx = Math.max(50, Math.abs(b.x - a.x) / 2);
  return `M${a.x},${a.y} C${a.x + dx},${a.y} ${b.x - dx},${b.y} ${b.x},${b.y}`;
};

function renderEdges() {
  const svg = S.el.querySelector('#bs-edges');
  const labels = S.el.querySelector('#bs-labels');
  let paths = '';
  let lbl = '';
  // Drop connections to deleted nodes or removed buttons. A Template node's buttons come from
  // the WhatsApp templates, which load later (or may fail to load): keep its connections until
  // its template is known, or they would be deleted and saved without them.
  S.bot.edges = S.bot.edges.filter((e) => {
    const from = nodeById(e.from);
    if (!from || !nodeById(e.to)) return false;
    if (from.type === 'template' && from.data.templateId && !getTemplate(from.data.templateId)) return true;
    return outputsOf(from).some((o) => o.id === e.fromPort);
  });
  for (const e of S.bot.edges) {
    const a = portPos(e.from, e.fromPort, 'out');
    const b = portPos(e.to, null, 'in');
    if (!a || !b) continue;
    const sel = S.sel?.kind === 'edge' && S.sel.id === e.id;
    const d = curve(a, b);
    paths += `<path d="${d}" class="edge ${sel ? 'sel' : ''}"/><path d="${d}" class="edge-hit" data-edge="${e.id}"/>`;
    const text = edgeLabel(S.bot, e);
    const mx = (a.x + b.x) / 2; const my = (a.y + b.y) / 2;
    if (text || sel) {
      lbl += `<div class="edge-lbl ${sel ? 'sel' : ''}" data-edge="${e.id}" style="left:${mx}px;top:${my}px">${esc(text)}${sel ? `<button data-del-edge="${e.id}" title="Remove connection">${icon('x', 'width="11" height="11"')}</button>` : ''}</div>`;
    }
  }
  if (S.drag?.kind === 'connect' && S.drag.to) paths += `<path d="${curve(S.drag.a, S.drag.to)}" class="edge temp"/>`;
  svg.innerHTML = paths;
  labels.innerHTML = lbl;
}

// ---------------------------------------------------------------------------
// Canvas interaction
// ---------------------------------------------------------------------------
function initCanvas() {
  const cv = S.el.querySelector('#bs-canvas');

  cv.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('.bs-zoom, .bs-mini')) return;
    const delEdge = e.target.closest('[data-del-edge]');
    if (delEdge) { removeEdge(delEdge.dataset.delEdge); return; }
    const more = e.target.closest('[data-more]');
    if (more) { e.stopPropagation(); nodeMenu(more.closest('.bn').dataset.id, more); return; }
    const out = e.target.closest('.port.out');
    if (out) {
      const id = out.closest('.bn').dataset.id;
      S.drag = { kind: 'connect', from: id, port: out.dataset.port, a: portPos(id, out.dataset.port, 'out'), to: null };
      cv.setPointerCapture(e.pointerId);
      cv.classList.add('connecting');
      return;
    }
    const nodeEl = e.target.closest('.bn');
    if (nodeEl) {
      const n = nodeById(nodeEl.dataset.id);
      S.drag = { kind: 'move', id: n.id, sx: e.clientX, sy: e.clientY, ox: n.x, oy: n.y, moved: false };
      if (S.sel?.id !== n.id) select({ kind: 'node', id: n.id });
      cv.setPointerCapture(e.pointerId);
      return;
    }
    const edgeEl = e.target.closest('[data-edge]');
    if (edgeEl) { select({ kind: 'edge', id: edgeEl.dataset.edge }); return; }
    S.drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, ox: S.vp.x, oy: S.vp.y, moved: false };
    cv.setPointerCapture(e.pointerId);
    cv.classList.add('panning');
  });

  cv.addEventListener('pointermove', (e) => {
    const d = S?.drag;
    if (!d) return;
    if (d.kind === 'pan') {
      S.vp.x = d.ox + e.clientX - d.sx;
      S.vp.y = d.oy + e.clientY - d.sy;
      d.moved ||= Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) > 3;
      applyViewport();
    } else if (d.kind === 'move') {
      const n = nodeById(d.id);
      const dx = (e.clientX - d.sx) / S.vp.zoom; const dy = (e.clientY - d.sy) / S.vp.zoom;
      if (!d.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
      d.moved = true;
      n.x = Math.round(d.ox + dx); n.y = Math.round(d.oy + dy);
      const elx = S.el.querySelector(`.bn[data-id="${n.id}"]`);
      elx.style.left = `${n.x}px`; elx.style.top = `${n.y}px`;
      renderEdges();
    } else if (d.kind === 'connect') {
      d.to = toWorld(e.clientX, e.clientY);
      S.el.querySelectorAll('.bn.drop').forEach((x) => x.classList.remove('drop'));
      const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('.bn');
      if (over && over.dataset.id !== d.from && !isTrigger(nodeById(over.dataset.id))) over.classList.add('drop');
      renderEdges();
    }
  });

  const end = (e) => {
    const d = S?.drag;
    if (!d) return;
    S.drag = null;
    cv.classList.remove('panning', 'connecting');
    if (d.kind === 'pan') {
      if (!d.moved) select(null); else queueViewportSave();
    } else if (d.kind === 'move') {
      if (d.moved) changed(false), renderMinimap();
    } else if (d.kind === 'connect') {
      S.el.querySelectorAll('.bn.drop').forEach((x) => x.classList.remove('drop'));
      const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('.bn');
      const target = over && nodeById(over.dataset.id);
      if (target && target.id !== d.from && !isTrigger(target)) {
        S.bot.edges = S.bot.edges.filter((x) => !(x.from === d.from && x.fromPort === d.port));
        S.bot.edges.push({ id: uid('e'), from: d.from, fromPort: d.port, to: target.id });
        changed();
      } else renderEdges();
    }
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);

  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) zoomAt(S.vp.zoom * Math.exp(-e.deltaY * 0.0025), e.clientX, e.clientY);
    else { S.vp.x -= e.deltaX; S.vp.y -= e.deltaY; applyViewport(); queueViewportSave(); }
  }, { passive: false });

  cv.addEventListener('dblclick', (e) => {
    const nodeEl = e.target.closest('.bn');
    if (nodeEl) openPanel('inspect');
  });

  on(document, 'keydown', (e) => {
    if (!S) return;
    const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveNow().then((ok) => ok && toast('Bot saved', 'ok')); return; }
    if (typing || document.querySelector('.modal-bg')) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel) { e.preventDefault(); deleteSelection(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && S.sel?.kind === 'node') { e.preventDefault(); duplicateNode(S.sel.id); }
    if (e.key === 'Escape') select(null);
  });
  on(window, 'resize', () => S && renderMinimap());
}

function select(sel) {
  S.sel = sel;
  S.el.querySelectorAll('.bn.sel').forEach((x) => x.classList.remove('sel'));
  if (sel?.kind === 'node') S.el.querySelector(`.bn[data-id="${sel.id}"]`)?.classList.add('sel');
  renderEdges();
  renderMinimap();
  if (sel?.kind === 'node') openPanel(S.panel === 'test' ? 'test' : 'inspect');
  else if (S.panel === 'inspect') openPanel(null);
}

function deleteSelection() {
  if (S.sel?.kind === 'edge') return removeEdge(S.sel.id);
  if (S.sel?.kind === 'node') removeNode(S.sel.id);
}
function removeEdge(id) {
  S.bot.edges = S.bot.edges.filter((e) => e.id !== id);
  S.sel = null;
  changed();
}
function removeNode(id) {
  S.bot.nodes = S.bot.nodes.filter((n) => n.id !== id);
  S.bot.edges = S.bot.edges.filter((e) => e.from !== id && e.to !== id);
  S.sel = null;
  if (S.panel === 'inspect') openPanel(null);
  changed();
}
function duplicateNode(id) {
  const src = nodeById(id);
  const n = { ...JSON.parse(JSON.stringify(src)), id: uid('n'), x: src.x + 40, y: src.y + 40 };
  if (n.type === 'menu' || n.type === 'media_buttons') n.data.buttons = n.data.buttons.map((b) => ({ ...b, id: uid('b') }));
  S.bot.nodes.push(n);
  select({ kind: 'node', id: n.id });
  changed();
}

function nodeMenu(id, anchor) {
  document.querySelector('.ctx-menu')?.remove();
  const m = document.createElement('div');
  m.className = 'ctx-menu';
  m.innerHTML = `<button data-a="edit">${icon('edit')} Edit</button><button data-a="dup">${icon('copy')} Duplicate <kbd>⌘D</kbd></button><button data-a="del" class="danger">${icon('trash')} Delete <kbd>Del</kbd></button>`;
  const r = anchor.getBoundingClientRect();
  document.body.append(m);
  // Keep the menu on screen (small screens, nodes near an edge)
  m.style.left = `${Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, r.right - m.offsetWidth))}px`;
  m.style.top = `${Math.max(8, r.bottom + 4 + m.offsetHeight > innerHeight ? r.top - m.offsetHeight - 4 : r.bottom + 4)}px`;
  const close = () => { m.remove(); document.removeEventListener('pointerdown', away, true); };
  const away = (e) => { if (!m.contains(e.target)) close(); };
  setTimeout(() => document.addEventListener('pointerdown', away, true), 0);
  m.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (!a) return;
    close();
    if (a === 'edit') { select({ kind: 'node', id }); openPanel('inspect'); }
    if (a === 'dup') duplicateNode(id);
    if (a === 'del') removeNode(id);
  });
}

function showIssues() {
  const list = [];
  if (!S.bot.nodes.some(isTrigger)) list.push({ label: 'Bot', msg: 'Add a trigger so the bot knows when to start' });
  S.bot.nodes.forEach((n) => issuesOf(n).forEach((msg) => list.push({ id: n.id, label: NODE_TYPES[n.type].label, msg })));
  modal({
    title: 'What to fix',
    body: `<ul class="issues">${list.map((x) => `<li>${icon('alert', 'width="14" height="14"')}<div><b>${esc(x.label)}</b> ${esc(x.msg)}${x.id ? ` <a href="#" data-go="${x.id}">Show</a>` : ''}</div></li>`).join('')}</ul>`,
    onMount: (el, close) => el.querySelectorAll('[data-go]').forEach((a) => a.addEventListener('click', (e) => {
      e.preventDefault(); close();
      const n = nodeById(a.dataset.go);
      const r = S.el.querySelector('#bs-canvas').getBoundingClientRect();
      S.vp.x = r.width / 2 - (n.x + 130) * S.vp.zoom; S.vp.y = r.height / 2 - (n.y + 60) * S.vp.zoom;
      applyViewport();
      select({ kind: 'node', id: n.id });
    })),
  });
}

async function openSettings() {
  let accounts = [];
  try { accounts = await botAccounts(); } catch { /* shown as "no account" */ }
  if (!S) return;
  modal({
    title: 'Bot settings',
    body: `
      <label class="field"><span>Title</span><input class="input" name="title" maxlength="60" value="${esc(S.bot.title)}"></label>
      <label class="field"><span>Description</span><textarea class="input" name="description" maxlength="200">${esc(S.bot.description || '')}</textarea></label>
      <div class="grid2">
        <label class="field"><span>WhatsApp account</span><select class="input" name="account">${accountOptions(accounts, S.bot.accountId)}</select></label>
        <div class="field"><span>Created</span><div class="input" style="background:var(--panel-2)">${fmtDate(S.bot.createdAt || S.bot.updatedAt)}</div></div>
      </div>
      <div class="banner bad" style="margin:8px 0 0"><div class="grow"><b>Delete this bot</b>Removes the bot and its whole flow. This can't be undone.</div><button class="btn sm danger" id="bs-del">Delete</button></div>`,
    footer: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="bs-apply">Save</button>',
    onMount: (el, close) => {
      el.querySelector('#bs-apply').addEventListener('click', () => {
        S.bot.title = el.querySelector('[name=title]').value.trim() || S.bot.title;
        S.bot.description = el.querySelector('[name=description]').value.trim();
        S.bot.accountId = el.querySelector('[name=account]').value;
        S.el.querySelector('#bs-name').value = S.bot.title;
        close(); saveNow().then((ok) => ok && toast('Settings saved', 'ok'));
      });
      el.querySelector('#bs-del').addEventListener('click', () => {
        if (!confirm(`Delete "${S.bot.title}"? This can't be undone.`)) return;
        const id = S.bot.id;
        close(); clearTimeout(S.saveTimer); S.saveTimer = null;
        deleteBot(id).then(() => { toast('Bot deleted'); location.hash = '#/bot'; }, (e) => toast(e.message, 'bad'));
      });
    },
  });
}

// ---------------------------------------------------------------------------
// Side panel: inspector or test chat
// ---------------------------------------------------------------------------
function openPanel(kind) {
  const side = S.el.querySelector('#bs-side');
  if (S.panel === 'test' && kind !== 'test') { S.sim?.destroy(); S.sim = null; }
  if (kind === 'inspect' && !(S.sel?.kind === 'node')) kind = null;
  S.panel = kind;
  S.el.querySelector('#bs-test').classList.toggle('active', kind === 'test');
  side.classList.toggle('hidden', !kind);
  if (kind === 'inspect') renderInspector();
  if (kind === 'test' && !S.sim) {
    side.innerHTML = '';
    S.sim = createSimulator(side, {
      getBot: () => S.bot,
      onClose: () => openPanel(S.sel?.kind === 'node' ? 'inspect' : null),
      onActive: () => renderNodes(),
    });
  }
  setTimeout(() => S && renderMinimap(), 0);
}

const field = (label, inner, hint = '') => `<label class="field"><span>${label}</span>${inner}${hint ? `<small>${hint}</small>` : ''}</label>`;
const inp = (k, v, attrs = '') => `<input class="input" data-f="${k}" value="${esc(v ?? '')}" ${attrs}>`;
const area = (k, v, attrs = '') => `<textarea class="input" data-f="${k}" ${attrs}>${esc(v ?? '')}</textarea>`;
const sel = (k, v, opts) => `<select class="input" data-f="${k}">${opts.map(([val, lab]) => `<option value="${esc(val)}" ${String(val) === String(v) ? 'selected' : ''}>${esc(lab)}</option>`).join('')}</select>`;
const VARS_HINT = 'Use variables like {{name}} or {{phone}}.';
const buttonsEditor = (d, max, lim) => `<div class="field"><span>Options <span class="faint">(${(d.buttons || []).length}/${max}, max ${lim} characters)</span></span>
  <div class="opt-list">${(d.buttons || []).map((b, i) => `<div class="row opt"><span class="opt-n">${i + 1}</span><input class="input" data-btn="${esc(b.id)}" maxlength="${lim}" value="${esc(b.title)}"><button class="btn ghost icon-btn sm" data-rm-btn="${esc(b.id)}" title="Remove">${icon('x')}</button></div>`).join('')}</div>
  <button class="btn sm" id="add-btn" data-max="${max}" ${(d.buttons || []).length >= max ? 'disabled' : ''}>${icon('plus')} Add option</button>
  <small>Each option gets its own connection dot. <b>Fallback</b> is used when the customer types something else.</small></div>`;
const tplBubble = (t, params) => {
  const e = effective(t);
  return templateBubble({ ...e, examples: Object.fromEntries(varsIn(e.body).map((k) => [k, params?.[k] || e.examples?.[k] || `{{${k}}}`])) });
};

function inspectorForm(n) {
  const d = n.data;
  switch (n.type) {
    case 't_campaign': return field('Campaign / template name', inp('campaign', d.campaign, 'placeholder="Leave empty for any campaign"'), 'Starts when a customer replies to this campaign.');
    case 't_handoff': return '<p class="muted small">Starts when an agent ends a handoff and returns the chat to the bot.</p>';
    case 't_keyword': return field('Keywords', inp('keywords', (d.keywords || []).join(', '), 'placeholder="hi, hello, menu"'), 'Comma separated. Matches if the message contains any of them (not case-sensitive).');
    case 't_any': return '<p class="muted small">Starts on any inbound message when no keyword trigger matches.</p>';
    case 'message': return field('Message', area('text', d.text, 'rows="7" maxlength="4096"'), VARS_HINT);
    case 'menu': {
      const max = d.style === 'list' ? 10 : 3;
      const lim = d.style === 'list' ? 24 : 20;
      return `${field('Message', area('text', d.text, 'rows="4" maxlength="1024"'))}
        ${field('Style', sel('style', d.style, [['buttons', 'Reply buttons (up to 3)'], ['list', 'List (up to 10)']]))}
        ${buttonsEditor(d, max, lim)}`;
    }
    case 'flow': {
      const drafts = listFlows().filter((f) => !f.metaId);
      const opt = (v, label, on) => `<option value="${esc(v)}" ${on ? 'selected' : ''}>${esc(label)}</option>`;
      const saved = savedFlows.map((f) => opt(`wa:${f.id}`, `${f.name} · ${f.status === 'PUBLISHED' ? 'Published' : 'Draft'}`, !d.localId && f.id === d.flowId)).join('');
      const local = drafts.map((f) => opt(f.id, `${f.name} (not uploaded)`, f.id === d.localId)).join('');
      return `${field('Flow', `<select class="input" id="flow-pick"><option value="">${savedFlows.length || drafts.length ? 'Choose a flow…' : 'No flows yet'}</option>${saved ? `<optgroup label="On WhatsApp">${saved}</optgroup>` : ''}${local ? `<optgroup label="Drafts in this browser">${local}</optgroup>` : ''}</select>`, 'Flows from the Flows page. <a href="#/flows/new/blank">Create a new flow</a>')}
        ${field('Message', area('text', d.text, 'rows="3" maxlength="1024"'))}
        ${field('Button text', inp('cta', d.cta, 'maxlength="30"'))}`;
    }
    case 'media': return `${field('Type', sel('mediaType', d.mediaType, [['image', 'Image'], ['video', 'Video'], ['document', 'Document'], ['audio', 'Audio']]))}
      ${field('File URL', inp('url', d.url, 'placeholder="https://…"'), 'Upload support comes with the backend.')}
      ${d.mediaType !== 'audio' ? field('Caption', area('caption', d.caption, 'rows="3" maxlength="1024"'), VARS_HINT) : ''}`;
    case 'location': return `${field('Mode', sel('mode', d.mode, [['send', 'Send a location pin'], ['request', 'Ask for the customer\'s location']]))}
      ${d.mode === 'request' ? field('Message', area('text', d.text, 'rows="3"')) : `
        ${field('Place name', inp('name', d.name))}${field('Address', inp('address', d.address))}
        <div class="grid2">${field('Latitude', inp('lat', d.lat, 'placeholder="19.0760"'))}${field('Longitude', inp('lng', d.lng, 'placeholder="72.8777"'))}</div>`}`;
    case 'capture': return `${field('Question', area('question', d.question, 'rows="3"'))}
      <div class="grid2">${field('Save answer as', inp('variable', d.variable, 'placeholder="name"'), 'Use it later as {{variable}}')}
      ${field('Validation', sel('validation', d.validation, [['text', 'Any text'], ['number', 'Number'], ['email', 'Email'], ['phone', 'Phone number'], ['date', 'Date']]))}</div>
      ${field('Error message', inp('error', d.error), 'Sent when the answer fails validation.')}`;
    case 'ai': return `${field('Instructions', area('instructions', d.instructions, 'rows="7"'), 'Tell the AI who it is and what it may answer.')}
      ${field('Max AI replies', sel('maxTurns', d.maxTurns, [[1, '1'], [3, '3'], [5, '5'], [10, '10']]), 'Then the bot continues to the next node.')}`;
    case 'api': return `<div class="grid2" style="grid-template-columns:110px 1fr">${field('Method', sel('method', d.method, [['GET', 'GET'], ['POST', 'POST'], ['PUT', 'PUT'], ['PATCH', 'PATCH'], ['DELETE', 'DELETE']]))}${field('URL', inp('url', d.url))}</div>
      ${d.method !== 'GET' ? field('Body (JSON)', area('body', d.body, 'rows="5" class="input mono"'), VARS_HINT) : ''}
      ${field('Save response as', inp('saveAs', d.saveAs))}
      <p class="small muted">Calls run on the server once the backend is connected. <b>Success</b> and <b>Error</b> each get a connection.</p>`;
    case 'media_buttons': return `${field('Type', sel('mediaType', d.mediaType, [['image', 'Image'], ['video', 'Video'], ['document', 'Document']]))}
      ${field('File URL', inp('url', d.url, 'placeholder="https://…"'))}
      ${field('Message', area('text', d.text, 'rows="3" maxlength="1024"'), VARS_HINT)}
      ${field('Footer <span class="faint">(optional)</span>', inp('footer', d.footer, 'maxlength="60"'))}
      ${buttonsEditor(d, 3, 20)}`;
    case 'cta_url': return `${field('Header <span class="faint">(optional)</span>', inp('header', d.header, 'maxlength="60"'))}
      ${field('Message', area('text', d.text, 'rows="3" maxlength="1024"'), VARS_HINT)}
      ${field('Footer <span class="faint">(optional)</span>', inp('footer', d.footer, 'maxlength="60"'))}
      <div class="grid2">${field('Button text', inp('button', d.button, 'maxlength="20"'))}${field('URL', inp('url', d.url, 'placeholder="https://"'))}</div>`;
    case 'template': {
      const all = listTemplates().slice().sort((a, b) => (a.status === 'approved' ? 0 : 1) - (b.status === 'approved' ? 0 : 1));
      const t = d.templateId && getTemplate(d.templateId);
      const vars = t ? varsIn(effective(t).body) : [];
      return `${field('Template', `<select class="input" data-f="templateId"><option value="">Choose a template…</option>${all.map((x) => `<option value="${esc(x.id)}" ${x.id === d.templateId ? 'selected' : ''}>${esc(x.name || 'untitled')} · ${esc(TPL_STATUS[x.status] || x.status)}</option>`).join('')}</select>`, all.length ? 'Templates on WhatsApp and your drafts. <a href="#/templates/new">Create a new template</a>' : 'No templates yet. <a href="#/templates/new">Create a new template</a>')}
        ${vars.length ? `<div class="field"><span>Values for the variables</span>${vars.map((k) => `<label class="row" style="margin-bottom:6px"><code style="width:44px">{{${k}}}</code><input class="input" data-param="${k}" value="${esc(d.params?.[k] || '')}" placeholder="e.g. {{name}} or ${esc(effective(t).examples?.[k] || 'text')}"></label>`).join('')}<small>Use bot variables like {{name}} to personalise.</small></div>` : ''}
        ${t ? `<div class="tpl-preview-bg sm">${tplBubble(t, d.params)}</div>` : ''}
        ${templateReplies({ data: d }).length ? '<p class="small muted">Each quick-reply button gets its own connection dot.</p>' : ''}`;
    }
    case 'address': return `${field('Message', area('text', d.text, 'rows="3"'))}${field('Save address as', inp('variable', d.variable))}
      <p class="small muted">Shows WhatsApp's address form. Available for Indian phone numbers.</p>`;
    case 'contact': return `${field('Name', inp('name', d.name))}${field('Phone (with country code)', inp('phone', d.phone, 'placeholder="+91…"'))}
      ${field('Company <span class="faint">(optional)</span>', inp('org', d.org))}${field('Email <span class="faint">(optional)</span>', inp('email', d.email))}`;
    case 'sticker': return field('Sticker URL (.webp)', inp('url', d.url, 'placeholder="https://…/sticker.webp"'), '512×512 WebP, up to 100 KB.');
    case 'reaction': return `<div class="field"><span>Emoji</span><div class="emoji-pick">${['👍', '❤️', '😂', '😮', '🙏', '🎉', '✅', '🔥'].map((e) => `<button data-emoji="${e}" class="${d.emoji === e ? 'active' : ''}">${e}</button>`).join('')}</div></div>${field('Or type any emoji', inp('emoji', d.emoji, 'maxlength="8"'))}`;
    case 'condition': return `${field('Variable', inp('variable', d.variable, 'placeholder="age"'), 'A variable saved earlier, e.g. by a Capture step.')}
      ${field('Check', sel('op', d.op, Object.entries(COND_OPS)))}
      ${['exists', 'not_exists'].includes(d.op) ? '' : field('Value', inp('value', d.value))}
      <p class="small muted"><b>True</b> and <b>False</b> each get a connection dot.</p>`;
    case 'delay': return `<div class="grid2">${field('Wait', inp('amount', d.amount, 'type="number" min="1"'))}${field('Unit', sel('unit', d.unit, [['seconds', 'Seconds'], ['minutes', 'Minutes'], ['hours', 'Hours']]))}</div>
      <p class="small muted">Shows a typing indicator, then continues.</p>`;
    case 'set_var': return `<div class="grid2">${field('Variable', inp('variable', d.variable, 'placeholder="interest"'))}${field('Value', inp('value', d.value, 'placeholder="web or {{name}}"'))}</div>
      ${field('Tag the contact <span class="faint">(optional)</span>', inp('tag', d.tag, 'placeholder="lead"'), 'Tags help you filter contacts later.')}`;
    case 'goto': {
      const bots = listBots();
      const target = !d.botId || d.botId === S.bot.id ? S.bot : bots.find((b) => b.id === d.botId);
      const nodes = (target?.nodes || []).filter((x) => !isTrigger(x) && x.id !== n.id);
      return `${field('Bot', sel('botId', d.botId || S.bot.id, bots.map((b) => [b.id, b.id === S.bot.id ? `${b.title} (this bot)` : b.title])))}
        ${field('Step', sel('nodeId', d.nodeId, [['', target && target.id !== S.bot.id ? 'Start of the bot' : 'Choose a step…'], ...nodes.map((x) => [x.id, `${NODE_TYPES[x.type].label}: ${truncate(x.data.text || x.data.question || x.data.instructions || '', 30)}`])]))}`;
    }
    case 'handoff': return `${field('Message to customer', area('text', d.text, 'rows="3"'))}
      ${field('Team', sel('team', d.team, [['Sales', 'Sales'], ['Support', 'Support'], ['Billing', 'Billing']]))}
      <p class="small muted">The bot stops and the chat shows up in the team's inbox.</p>`;
    default: return '';
  }
}

async function renderInspector() {
  const side = S.el.querySelector('#bs-side');
  const n = nodeById(S.sel?.id);
  if (!n) return openPanel(null);
  const t = NODE_TYPES[n.type];
  const iss = issuesOf(n);
  side.innerHTML = `
    <div class="side-h">
      <span class="bn-ic ${isTrigger(n) ? 'trig' : ''}">${icon(t.icon)}</span>
      <div class="grow"><b>${esc(t.label)}</b><div class="small muted">${esc(t.hint)}</div></div>
      <button class="btn ghost icon-btn" id="ins-close" title="Close">${icon('x')}</button>
    </div>
    <div class="side-b">
      ${iss.length ? `<div class="banner warn" style="margin-bottom:14px">${icon('alert')}<div>${iss.map(esc).join('<br>')}</div></div>` : ''}
      ${inspectorForm(n)}
    </div>
    <div class="side-f">
      <button class="btn sm" id="ins-dup">${icon('copy')} Duplicate</button>
      <div class="grow"></div>
      <button class="btn sm danger" id="ins-del">${icon('trash')} Delete</button>
    </div>`;
  side.querySelector('#ins-close').addEventListener('click', () => select(null));
  side.querySelector('#ins-dup').addEventListener('click', () => duplicateNode(n.id));
  side.querySelector('#ins-del').addEventListener('click', () => removeNode(n.id));

  const rerenderForm = new Set(['style', 'mode', 'mediaType', 'method', 'templateId', 'botId', 'op']);
  side.querySelectorAll('[data-f]').forEach((x) => x.addEventListener(x.tagName === 'SELECT' ? 'change' : 'input', () => {
    const k = x.dataset.f;
    let v = x.value;
    if (k === 'keywords') v = v.split(',').map((s) => s.trim()).filter(Boolean);
    if (k === 'maxTurns' || k === 'amount') v = Number(v);
    n.data[k] = v;
    if (k === 'botId') n.data.nodeId = '';
    if (k === 'templateId') {
      // Name + language let the server find the template even if its id changes
      const t = v && getTemplate(v);
      n.data.params = {};
      n.data.templateName = t?.name || '';
      n.data.templateLanguage = t?.language || '';
    }
    if (k === 'style') n.data.buttons = n.data.buttons.slice(0, v === 'list' ? 10 : 3);
    changed();
    if (rerenderForm.has(k)) renderInspector(); else refreshWarn(n);
  }));
  side.querySelectorAll('[data-btn]').forEach((x) => x.addEventListener('input', () => {
    n.data.buttons.find((b) => b.id === x.dataset.btn).title = x.value;
    changed(); refreshWarn(n);
  }));
  side.querySelectorAll('[data-rm-btn]').forEach((x) => x.addEventListener('click', () => {
    n.data.buttons = n.data.buttons.filter((b) => b.id !== x.dataset.rmBtn);
    changed(); renderInspector();
  }));
  side.querySelector('#add-btn')?.addEventListener('click', () => {
    if (n.data.buttons.length >= Number(side.querySelector('#add-btn').dataset.max || 10)) return;
    n.data.buttons.push({ id: uid('b'), title: `Option ${n.data.buttons.length + 1}` });
    changed(); renderInspector();
    const inputs = side.querySelectorAll('[data-btn]');
    inputs[inputs.length - 1]?.select();
  });
  const pick = side.querySelector('#flow-pick');
  pick?.addEventListener('change', () => {
    const v = pick.value;
    if (v.startsWith('wa:')) {
      const f = savedFlows.find((x) => `wa:${x.id}` === v);
      n.data.localId = ''; n.data.flowId = f?.id || ''; n.data.flowName = f?.name || '';
    } else {
      const f = getFlow(v);
      n.data.localId = f?.id || ''; n.data.flowId = f?.metaId || ''; n.data.flowName = f?.name || '';
      if (f?.model?.cta && n.data.cta === 'Open form') n.data.cta = f.model.cta;
    }
    changed(); refreshWarn(n);
  });
  side.querySelectorAll('[data-param]').forEach((x) => x.addEventListener('input', () => {
    n.data.params = { ...(n.data.params || {}), [x.dataset.param]: x.value };
    changed(); refreshWarn(n);
    const t = getTemplate(n.data.templateId);
    const pv = side.querySelector('.tpl-preview-bg');
    if (t && pv) pv.innerHTML = tplBubble(t, n.data.params);
  }));
  side.querySelectorAll('[data-emoji]').forEach((x) => x.addEventListener('click', () => { n.data.emoji = x.dataset.emoji; changed(); renderInspector(); }));
}

function refreshWarn(n) {
  const side = S.el.querySelector('#bs-side');
  const iss = issuesOf(n);
  let b = side.querySelector('.side-b > .banner.warn');
  if (!iss.length) { b?.remove(); return; }
  if (!b) { b = document.createElement('div'); b.className = 'banner warn'; b.style.marginBottom = '14px'; side.querySelector('.side-b').prepend(b); }
  b.innerHTML = `${icon('alert')}<div>${iss.map(esc).join('<br>')}</div>`;
}
