// Flows saved in this browser (frontend only). Each record keeps the builder
// model; once uploaded to WhatsApp it also remembers the Meta flow ID/status.
import { FLOW_TEMPLATES, BLANK_MODEL } from '../flow-lib.js';

const KEY = 'qunosis.flows.v1';
const uid = () => `flow_${Math.random().toString(36).slice(2, 9)}`;
const clone = (x) => JSON.parse(JSON.stringify(x));

export const FLOW_STATUS = { local: 'Local draft', DRAFT: 'Draft on WhatsApp', PUBLISHED: 'Published', DEPRECATED: 'Deprecated' };
export const FLOW_STATUS_PILL = { local: 'plain', DRAFT: 'info', PUBLISHED: 'ok', DEPRECATED: 'bad' };
export const flowStatus = (f) => f.metaStatus || 'local';

// Drafts you create here. Old sample flows are removed.
const SAMPLE_IDS = new Set(['flow_candidate', 'flow_lead', 'flow_appointment']);
function read() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY));
    if (Array.isArray(v)) {
      const mine = v.filter((f) => !SAMPLE_IDS.has(f.id));
      if (mine.length !== v.length) localStorage.setItem(KEY, JSON.stringify(mine));
      return mine;
    }
  } catch { /* ignore */ }
  return [];
}
const write = (list) => localStorage.setItem(KEY, JSON.stringify(list));

export const listFlows = () => read();
export const getFlow = (id) => read().find((f) => f.id === id) || null;

export function saveFlow(f) {
  const list = read();
  f.updatedAt = new Date().toISOString();
  f.name = f.model?.name || f.name;
  const i = list.findIndex((x) => x.id === f.id);
  if (i >= 0) list[i] = f; else list.unshift(f);
  write(list);
  return f;
}
export const deleteFlow = (id) => write(read().filter((f) => f.id !== id));

export function createFlow(templateKey) {
  const tpl = FLOW_TEMPLATES.find((t) => t.key === templateKey);
  const model = clone(tpl ? tpl.model : BLANK_MODEL());
  const now = new Date().toISOString();
  return saveFlow({ id: uid(), name: model.name, model, metaId: null, metaStatus: null, createdAt: now, updatedAt: now });
}

export function duplicateFlow(id) {
  const src = getFlow(id);
  if (!src) return null;
  const c = clone(src);
  c.id = uid();
  c.model.name = `${src.model.name} (copy)`;
  c.metaId = null;
  c.metaStatus = null;
  c.createdAt = new Date().toISOString();
  return saveFlow(c);
}
