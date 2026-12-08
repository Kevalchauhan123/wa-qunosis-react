// Bot Studio data: node types and bots, saved in the database through /v1/bots.
// loadBots() fetches them once; listBots() / getBot() then read the cache.

import { api, utc } from '../core.js';
import { getAnyTemplate as getTemplate, effective } from '../library/templates-store.js';

const KEY = 'qunosis.botstudio.v1';

export const uid = (p = 'n') => `${p}_${Math.random().toString(36).slice(2, 9)}`;
export const slugify = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'option';

export const STATUSES = ['draft', 'active', 'archived'];
export const STATUS_LABEL = { draft: 'Draft', active: 'Active', archived: 'Archived' };
export const STATUS_PILL = { draft: 'info', active: 'ok', archived: '' };

// ---------------------------------------------------------------------------
// Node types. group "trigger" starts a conversation; group "node" is a step.
// ---------------------------------------------------------------------------
export const NODE_TYPES = {
  t_campaign: { group: 'trigger', label: 'Campaign reply', icon: 'megaphone', hint: 'Customer replies to a campaign or template message.', data: () => ({ campaign: '' }) },
  t_handoff: { group: 'trigger', label: 'Handoff', icon: 'headphones', hint: 'An agent hands the chat back to the bot.', data: () => ({}) },
  t_keyword: { group: 'trigger', label: 'Keyword contains', icon: 'zap', hint: 'Incoming message contains one of the keywords.', data: () => ({ keywords: ['hi', 'hello'] }) },
  t_any: { group: 'trigger', label: 'Any message', icon: 'chat', hint: 'Matches any inbound message.', data: () => ({}) },

  // Messages
  message: { group: 'node', section: 'message', label: 'Message', icon: 'chat', hint: 'Send a text message.', data: () => ({ text: 'Hello! 👋' }) },
  menu: { group: 'node', section: 'message', label: 'Menu', icon: 'list', hint: 'Text with reply buttons (up to 3) or a list (up to 10).', data: () => ({ text: 'Please choose an option:', style: 'buttons', buttons: [{ id: uid('b'), title: 'Option 1' }, { id: uid('b'), title: 'Option 2' }] }) },
  media: { group: 'node', section: 'message', label: 'Media', icon: 'image', hint: 'Send an image, video, audio or document.', data: () => ({ mediaType: 'image', url: '', caption: '' }) },
  media_buttons: { group: 'node', section: 'message', label: 'Media + buttons', icon: 'image', hint: 'An image, video or document with up to 3 reply buttons.', data: () => ({ mediaType: 'image', url: '', text: 'Check out our latest offer!', footer: '', buttons: [{ id: uid('b'), title: 'Interested' }, { id: uid('b'), title: 'Not now' }] }) },
  cta_url: { group: 'node', section: 'message', label: 'Link button', icon: 'external', hint: 'A message with one button that opens a website.', data: () => ({ header: '', text: 'See all our plans and pricing on our website.', footer: '', button: 'View plans', url: 'https://qunosis.com' }) },
  template: { group: 'node', section: 'message', label: 'Template', icon: 'template', hint: 'Send an approved message template. Works outside the 24-hour window.', data: () => ({ templateId: '', params: {} }) },
  flow: { group: 'node', section: 'message', label: 'Flow', icon: 'clipboard', hint: 'Send a WhatsApp Flow (form).', data: () => ({ localId: '', flowId: '', flowName: '', text: 'Please fill in this short form.', cta: 'Open form' }) },
  location: { group: 'node', section: 'message', label: 'Location', icon: 'pin', hint: 'Send a location pin or ask for the customer\'s location.', data: () => ({ mode: 'send', name: 'Qunosis Solutions', address: '', lat: '', lng: '', text: 'Please share your location.' }) },
  address: { group: 'node', section: 'message', label: 'Address request', icon: 'briefcase', hint: 'WhatsApp\'s address form (India numbers only).', data: () => ({ text: 'Please share your delivery address.', variable: 'address' }) },
  contact: { group: 'node', section: 'message', label: 'Contact card', icon: 'phone', hint: 'Send a contact the customer can save.', data: () => ({ name: 'Qunosis Support', phone: '+917859931800', org: 'Qunosis Solutions LLP', email: '' }) },
  sticker: { group: 'node', section: 'message', label: 'Sticker', icon: 'star', hint: 'Send a sticker (WebP image).', data: () => ({ url: '' }) },
  reaction: { group: 'node', section: 'message', label: 'Reaction', icon: 'sparkles', hint: 'React with an emoji to the customer\'s last message.', data: () => ({ emoji: '👍' }) },
  // Logic
  capture: { group: 'node', section: 'logic', label: 'Capture', icon: 'capture', hint: 'Ask a question and save the answer in a variable.', data: () => ({ question: 'What is your name?', variable: 'name', validation: 'text', error: 'Sorry, that doesn\'t look right. Please try again.' }) },
  condition: { group: 'node', section: 'logic', label: 'Condition', icon: 'flow', hint: 'Go one way or another based on a variable.', data: () => ({ variable: 'name', op: 'exists', value: '' }) },
  delay: { group: 'node', section: 'logic', label: 'Delay', icon: 'clock', hint: 'Wait before the next step.', data: () => ({ amount: 5, unit: 'seconds' }) },
  set_var: { group: 'node', section: 'logic', label: 'Set variable / Tag', icon: 'edit', hint: 'Save a value or tag the contact.', data: () => ({ variable: 'interest', value: 'web', tag: '' }) },
  goto: { group: 'node', section: 'logic', label: 'Go to', icon: 'refresh', hint: 'Jump to another step in this bot or to another bot.', data: () => ({ botId: '', nodeId: '' }) },
  ai: { group: 'node', section: 'logic', label: 'AI', icon: 'sparkles', hint: 'Let AI answer using your instructions.', data: () => ({ instructions: 'You are a helpful assistant for Qunosis Solutions. Answer briefly.', maxTurns: 3 }) },
  api: { group: 'node', section: 'logic', label: 'API Call', icon: 'plug', hint: 'Call an external API. Continue on success or error.', data: () => ({ method: 'POST', url: 'https://', body: '{\n  "phone": "{{phone}}"\n}', saveAs: 'api_result' }) },
  handoff: { group: 'node', section: 'logic', label: 'Handoff', icon: 'headphones', hint: 'Hand the conversation to a human agent.', data: () => ({ team: 'Sales', text: 'Connecting you to our team. Please wait a moment.' }) },
};

export const isTrigger = (n) => NODE_TYPES[n.type]?.group === 'trigger';

// Output ports of a node: [{ id, label }]
// Quick-reply buttons of the template a Template node sends
export function templateReplies(n) {
  const t = n.data.templateId && getTemplate(n.data.templateId);
  if (!t) return [];
  return effective(t).buttons.map((b, i) => ({ b, i })).filter(({ b }) => b.type === 'quick_reply').map(({ b, i }) => ({ id: `qr_${i}`, label: b.text }));
}

// Output ports of a node: [{ id, label }]
export function outputsOf(n) {
  if (isTrigger(n)) return [{ id: 'out', label: '' }];
  switch (n.type) {
    case 'menu':
    case 'media_buttons': return [...(n.data.buttons || []).map((b) => ({ id: b.id, label: b.title })), { id: 'fallback', label: 'Fallback' }];
    case 'template': {
      const qr = templateReplies(n);
      return qr.length ? [...qr, { id: 'fallback', label: 'Fallback' }] : [{ id: 'out', label: '' }];
    }
    case 'api': return [{ id: 'success', label: 'Success' }, { id: 'error', label: 'Error' }];
    case 'condition': return [{ id: 'true', label: 'True' }, { id: 'false', label: 'False' }];
    case 'handoff':
    case 'goto': return [];
    default: return [{ id: 'out', label: '' }];
  }
}
export const MULTI_OUT = ['menu', 'media_buttons', 'api', 'condition'];
export const isMultiOut = (n) => MULTI_OUT.includes(n.type) || (n.type === 'template' && templateReplies(n).length > 0);

// Label shown on an edge, e.g. "Button: our_services"
export function edgeLabel(bot, e) {
  const from = bot.nodes.find((n) => n.id === e.from);
  if (!from) return '';
  if (from.type === 't_keyword') return `Keyword: ${(from.data.keywords || []).join(', ') || '—'}`;
  if (e.fromPort === 'fallback') return 'Fallback';
  if (from.type === 'menu' || from.type === 'media_buttons') {
    const b = (from.data.buttons || []).find((x) => x.id === e.fromPort);
    return b ? `Button: ${slugify(b.title)}` : '';
  }
  if (from.type === 'template') {
    const r = templateReplies(from).find((x) => x.id === e.fromPort);
    return r ? `Reply: ${slugify(r.label)}` : '';
  }
  if (from.type === 'api') return e.fromPort === 'error' ? 'Error' : 'Success';
  if (from.type === 'condition') return e.fromPort === 'true' ? 'True' : 'False';
  return '';
}

export function makeNode(type, x = 0, y = 0) {
  return { id: uid('n'), type, x: Math.round(x), y: Math.round(y), data: NODE_TYPES[type].data() };
}

// ---------------------------------------------------------------------------
// Storage: the API. Bots once kept in this browser are imported on first load.
// ---------------------------------------------------------------------------
const SAMPLE_IDS = new Set(['bot_qunosis_default', 'bot_ai_test', 'bot_lead_nurture']);
let cache = null;
let loading = null;
const queues = new Map(); // bot id -> pending save, so saves of one bot never overlap

function fromApi(b) {
  return {
    ...b,
    accountId: b.account?.id || '',
    account: b.account?.name || '—',
    createdAt: utc(b.createdAt),
    updatedAt: utc(b.updatedAt),
    lastRunAt: utc(b.lastRunAt),
  };
}
const toApi = (b) => ({
  title: b.title, description: b.description || '', status: b.status, aiFallback: !!b.aiFallback,
  account: b.accountId || null, nodes: b.nodes || [], edges: b.edges || [], viewport: b.viewport || null,
});
const put = (bot) => {
  const i = cache.findIndex((b) => b.id === bot.id);
  if (i >= 0) cache[i] = bot; else cache.unshift(bot);
  return bot;
};

async function importLocal() {
  let old = [];
  try { old = JSON.parse(localStorage.getItem(KEY)) || []; } catch { /* ignore */ }
  old = Array.isArray(old) ? old.filter((b) => b && !b.demo && !SAMPLE_IDS.has(b.id)) : [];
  if (!old.length) { localStorage.removeItem(KEY); return; }
  const r = await api('/api/bots/import', { method: 'POST', body: { bots: old.map((b) => ({ ...toApi(b), id: b.id })) } });
  const ids = Object.fromEntries((r.data || []).map((x) => [x.localId, x.bot.id]));
  // "Go to" steps pointed at the old browser ids: point them at the new ones
  for (const { bot } of r.data || []) {
    let hit = false;
    const nodes = (bot.nodes || []).map((n) => (n.type === 'goto' && ids[n.data?.botId] ? (hit = true, { ...n, data: { ...n.data, botId: ids[n.data.botId] } }) : n));
    if (hit) await api(`/api/bots/${bot.id}`, { method: 'PATCH', body: { nodes } });
  }
  localStorage.removeItem(KEY);
}

export async function loadBots(force = false) {
  if (cache && !force) return cache;
  loading ??= (async () => {
    try {
      if (localStorage.getItem(KEY)) await importLocal();
      const r = await api('/api/bots?per-page=500');
      cache = (r.items || r.data || []).map(fromApi);
      return cache;
    } finally { loading = null; }
  })();
  return loading;
}

export const listBots = () => cache || [];
export const getBot = (id) => (cache || []).find((b) => b.id === id) || null;

/** Save a bot (PATCH). Resolves with the saved bot; rejects with the API error (e.g. can't turn on without a trigger). */
export function saveBot(bot) {
  const body = toApi(bot);
  const run = (queues.get(bot.id) || Promise.resolve()).catch(() => {})
    .then(() => api(`/api/bots/${bot.id}`, { method: 'PATCH', body }))
    .then((saved) => put(fromApi(saved)));
  queues.set(bot.id, run);
  run.finally(() => { if (queues.get(bot.id) === run) queues.delete(bot.id); }).catch(() => {});
  return run;
}

export async function createBot(bot) {
  return put(fromApi(await api('/api/bots', { method: 'POST', body: toApi(bot) })));
}

export async function deleteBot(id) {
  await api(`/api/bots/${id}`, { method: 'DELETE' });
  cache = (cache || []).filter((b) => b.id !== id);
}

export async function duplicateBot(id) {
  return put(fromApi(await api(`/api/bots/${id}/duplicate`, { method: 'POST' })));
}

/** WhatsApp accounts a bot can answer on: [{ id, name }] */
export async function botAccounts() {
  const { data } = await api('/api/accounts');
  return (data || []).map((a) => ({ id: a.uuid, name: a.name || a.label || a.id, primary: a.primary }));
}

export function newBot({ title = 'Untitled bot', description = '', accountId = '', aiFallback = false } = {}) {
  const trigger = makeNode('t_any', 60, 200);
  const msg = makeNode('message', 360, 170);
  msg.data.text = 'Hi! 👋 Thanks for messaging us. How can we help?';
  return {
    accountId, title, description, status: 'draft', aiFallback,
    nodes: [trigger, msg],
    edges: [{ id: uid('e'), from: trigger.id, fromPort: 'out', to: msg.id }],
  };
}
