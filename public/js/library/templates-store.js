// Template drafts saved in this browser. Templates on WhatsApp come from the API.

const KEY = 'qunosis.templates.v1';
const uid = () => `tpl_${Math.random().toString(36).slice(2, 9)}`;
const clone = (x) => JSON.parse(JSON.stringify(x));

export const CATEGORIES = [['MARKETING', 'Marketing'], ['UTILITY', 'Utility'], ['AUTHENTICATION', 'Authentication']];
export const LANGUAGES = [['en_US', 'English (US)'], ['en_GB', 'English (UK)'], ['en', 'English'], ['hi', 'Hindi'], ['gu', 'Gujarati'], ['mr', 'Marathi'], ['ta', 'Tamil'], ['te', 'Telugu'], ['bn', 'Bengali'], ['kn', 'Kannada']];
export const TPL_STATUS = { draft: 'Draft', pending: 'In review', approved: 'Approved', rejected: 'Rejected', paused: 'Paused', disabled: 'Disabled' };
export const TPL_STATUS_PILL = { draft: 'plain', pending: 'warn', approved: 'ok', rejected: 'bad', paused: 'warn', disabled: 'bad' };
export const HEADER_TYPES = [['none', 'None'], ['text', 'Text'], ['image', 'Image'], ['video', 'Video'], ['document', 'Document'], ['location', 'Location']];
export const BUTTON_TYPES = {
  quick_reply: { label: 'Quick reply', icon: 'chat', max: 10 },
  url: { label: 'Visit website', icon: 'external', max: 2 },
  phone: { label: 'Call phone number', icon: 'phone', max: 1 },
  copy_code: { label: 'Copy offer code', icon: 'copy', max: 1 },
  flow: { label: 'Open flow', icon: 'clipboard', max: 1 },
};
export const LIMITS = { name: 512, headerText: 60, body: 1024, footer: 60, buttonText: 25, buttons: 10 };

export const blankTemplate = () => ({
  name: '', category: 'MARKETING', language: 'en_US',
  header: { type: 'none', text: '', example: '', mediaUrl: '' },
  body: 'Hi {{1}}, thanks for connecting with Qunosis!', examples: { 1: 'Priya' },
  footer: '', buttons: [],
  auth: { expiry: 10, security: true, buttonText: 'Copy code' },
});

// Drafts you create here. Old sample templates (demo: true) are removed.
function read() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY));
    if (Array.isArray(v)) {
      const mine = v.filter((t) => !t.demo);
      if (mine.length !== v.length) localStorage.setItem(KEY, JSON.stringify(mine));
      return mine;
    }
  } catch { /* ignore */ }
  return [];
}
const write = (l) => localStorage.setItem(KEY, JSON.stringify(l));

export const listTemplates = () => read();

// Templates on WhatsApp (saved by the API). The bot uses these together with
// your drafts; ids look like wa_<id>.
let remote = [];
export function setRemoteTemplates(list) {
  remote = (list || []).map((m) => ({ ...fromMeta(m), id: `wa_${m.id}`, status: String(m.status || '').toLowerCase(), remote: true }));
}
export function listAllTemplates() {
  const mine = read();
  const known = new Set(mine.map((t) => `${t.name}|${t.language}`));
  return [...remote, ...mine.filter((t) => !known.has(`${t.name}|${t.language}`))];
}
export const getAnyTemplate = (id) => remote.find((t) => t.id === id) || getTemplate(id);
export const getTemplate = (id) => read().find((t) => t.id === id) || null;
export function saveTemplate(t) {
  const l = read();
  t.updatedAt = new Date().toISOString();
  const i = l.findIndex((x) => x.id === t.id);
  if (i >= 0) l[i] = t; else l.unshift(t);
  write(l);
  return t;
}
export const deleteTemplate = (id) => write(read().filter((t) => t.id !== id));
export function createTemplate(patch = {}) {
  const now = new Date().toISOString();
  return saveTemplate({ ...blankTemplate(), ...patch, id: uid(), status: 'draft', createdAt: now, updatedAt: now });
}
export function duplicateTemplate(id) {
  const src = getTemplate(id);
  if (!src) return null;
  const c = clone(src);
  return createTemplate({ ...c, name: `${src.name}_copy`.slice(0, LIMITS.name) });
}

// Variables {{1}}, {{2}} … in a string
export const varsIn = (s) => [...new Set([...String(s || '').matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);

// Auth templates have a fixed shape
export function effective(t) {
  if (t.category !== 'AUTHENTICATION') return t;
  const a = t.auth || {};
  return {
    ...t,
    header: { type: 'none' },
    body: `*{{1}}* is your verification code.${a.security ? ' For your security, do not share this code.' : ''}`,
    examples: { 1: '482913' },
    footer: a.expiry ? `This code expires in ${a.expiry} minutes.` : '',
    buttons: [{ type: 'copy_code', text: a.buttonText || 'Copy code' }],
  };
}

export function validateTemplate(t0) {
  const t = effective(t0);
  const errs = [];
  if (!/^[a-z0-9_]+$/.test(t.name || '')) errs.push('Name: use lowercase letters, numbers and _ only');
  if (t.category !== 'AUTHENTICATION') {
    const body = String(t.body || '');
    if (!body.trim()) errs.push('Body is required');
    if (body.length > LIMITS.body) errs.push(`Body is longer than ${LIMITS.body} characters`);
    const v = varsIn(body);
    if (v.length && v.some((n, i) => n !== i + 1)) errs.push('Body variables must be numbered in order: {{1}}, {{2}}, …');
    if (/^\s*\{\{\s*\d+\s*\}\}/.test(body) || /\{\{\s*\d+\s*\}\}[\s.!?]*$/.test(body)) errs.push('Body can\'t start or end with a variable');
    v.forEach((n) => { if (!String(t.examples?.[n] || '').trim()) errs.push(`Add a sample value for {{${n}}}`); });
    if (t.header.type === 'text') {
      if (!t.header.text.trim()) errs.push('Header text is empty');
      if (t.header.text.length > LIMITS.headerText) errs.push(`Header is longer than ${LIMITS.headerText} characters`);
      const hv = varsIn(t.header.text);
      if (hv.length > 1 || (hv.length && hv[0] !== 1)) errs.push('Header can have only one variable: {{1}}');
      if (hv.length && !t.header.example.trim()) errs.push('Add a sample value for the header variable');
    }
    if (['image', 'video', 'document'].includes(t.header.type) && !/^https?:\/\/.+/.test(t.header.mediaUrl || '')) errs.push(`Add a sample ${t.header.type} URL for the header`);
    if ((t.footer || '').length > LIMITS.footer) errs.push(`Footer is longer than ${LIMITS.footer} characters`);
    if (varsIn(t.footer).length) errs.push('Footer can\'t contain variables');
    if (t.buttons.length > LIMITS.buttons) errs.push(`Up to ${LIMITS.buttons} buttons`);
    Object.entries(BUTTON_TYPES).forEach(([k, m]) => {
      if (t.buttons.filter((x) => x.type === k).length > m.max) errs.push(`Up to ${m.max} "${m.label}" button${m.max > 1 ? 's' : ''}`);
    });
    t.buttons.forEach((x, i) => {
      const n = `Button ${i + 1}`;
      if (!String(x.text || '').trim()) errs.push(`${n}: add the button text`);
      if ((x.text || '').length > LIMITS.buttonText) errs.push(`${n}: text is longer than ${LIMITS.buttonText} characters`);
      if (x.type === 'url' && !/^https:\/\/[^\s]+$/.test(x.url || '')) errs.push(`${n}: enter a URL starting with https://`);
      if (x.type === 'url' && /\{\{1\}\}/.test(x.url || '') && !String(x.example || '').trim()) errs.push(`${n}: add a sample for the URL variable`);
      if (x.type === 'phone' && !/^\+\d{8,15}$/.test(String(x.phone || '').replace(/\s/g, ''))) errs.push(`${n}: enter a phone number with country code, e.g. +919876543210`);
      if (x.type === 'copy_code' && !String(x.example || '').trim()) errs.push(`${n}: add a sample offer code`);
      if (x.type === 'flow' && !x.flowId) errs.push(`${n}: pick a flow`);
    });
  }
  return errs;
}

// Convert a template from Meta (components) into our model, to copy it as a draft
export function fromMeta(m) {
  const t = blankTemplate();
  t.name = m.name;
  t.category = m.category || 'MARKETING';
  t.language = m.language || 'en_US';
  t.examples = {};
  for (const c of m.components || []) {
    if (c.type === 'HEADER') {
      t.header.type = String(c.format || 'TEXT').toLowerCase();
      t.header.text = c.text || '';
      t.header.example = c.example?.header_text?.[0] || '';
      t.header.mediaUrl = c.example?.header_handle?.[0] || '';
    }
    if (c.type === 'BODY') {
      t.body = c.text || '';
      (c.example?.body_text?.[0] || []).forEach((v, i) => { t.examples[i + 1] = v; });
    }
    if (c.type === 'FOOTER') t.footer = c.text || '';
    if (c.type === 'BUTTONS') {
      t.buttons = (c.buttons || []).map((x) => ({
        QUICK_REPLY: { type: 'quick_reply', text: x.text },
        URL: { type: 'url', text: x.text, url: x.url, example: x.example?.[0] || '' },
        PHONE_NUMBER: { type: 'phone', text: x.text, phone: x.phone_number },
        COPY_CODE: { type: 'copy_code', text: x.text || 'Copy offer code', example: x.example || '' },
        FLOW: { type: 'flow', text: x.text, flowId: x.flow_id || '', flowName: '' },
      }[x.type] || { type: 'quick_reply', text: x.text || '' }));
    }
  }
  return t;
}
