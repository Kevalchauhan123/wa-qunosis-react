// Flows → Responses (#/flows/responses/<metaId>): every form submitted for one flow,
// from the database. Search, paging, a details window per response and CSV export.
import { api, esc, icon, modal, toast, utc, errorBox, prettyNumber, statusPill } from '../core.js';
import { listPage, actionButtons, fmtDate } from '../ui/data-table.js';

let list = null;
let seq = 0;

// "screen_0_First_name_0" -> "First name"
export const fieldLabel = (k) => String(k).replace(/^screen_\d+_/i, '').replace(/_\d+$/, '').replace(/_/g, ' ').trim().replace(/^./, (c) => c.toUpperCase()) || k;
// Dropdown ids such as "0_Male" -> "Male"; lists -> "a, b"
export const fieldValue = (v) => {
  if (v === null || v === undefined || v === '') return '';
  if (Array.isArray(v)) return v.map(fieldValue).join(', ');
  if (typeof v === 'object') return JSON.stringify(v);
  const s = String(v);
  const m = s.match(/^\d+_(.+)$/);
  return m ? m[1].replace(/_/g, ' ') : s;
};
const contactName = (r) => r.contact?.name || (r.contact?.phone ? prettyNumber(r.contact.phone) : 'Unknown');

export async function mountResponses(el, flowId) {
  const me = ++seq;
  el.innerHTML = '<div class="page"><div class="empty"><span class="spinner"></span> Loading responses…</div></div>';
  let res;
  try { res = await api(`/api/flows/${encodeURIComponent(flowId)}/responses`); } catch (e) {
    if (me === seq) el.innerHTML = `<div class="page"><p><a href="#/flows">${icon('left')} Back to flows</a></p>${errorBox(e, 'Could not load responses')}</div>`;
    return;
  }
  if (me !== seq) return;
  const flow = res.flow || { id: flowId, name: 'Flow' };
  const fields = res.fields || [];
  const rows = (res.data || []).map((r) => ({ ...r, submitted: utc(r.submittedAt) }));
  const shown = fields.slice(0, 6); // more fields are in the details window and the CSV

  list = listPage(el, {
    title: `Responses · ${flow.name}`,
    icon: 'clipboard',
    extraActions: `<a class="btn" href="#/flows">${icon('left')} Flows</a>
      <button class="btn" data-export ${rows.length ? '' : 'disabled'}>${icon('file')} Export CSV</button>`,
    getData: () => rows,
    searchText: (r) => `${contactName(r)} ${r.contact?.phone || ''} ${Object.values(r.answers || {}).map(fieldValue).join(' ')}`,
    empty: {
      icon: 'clipboard', title: 'No responses yet',
      text: 'When someone fills in this form on WhatsApp, their answers appear here.',
      steps: ['Send the flow from Chats, a template or a bot', 'The customer fills it in on WhatsApp', 'Their answers show up here and in the chat'],
    },
    columns: [
      { title: 'Submitted', field: 'submitted', width: 170, sorter: (a, b) => Date.parse(a || 0) - Date.parse(b || 0), formatter: (c) => fmtDate(c.getValue()) },
      { title: 'Contact', field: 'contact', minWidth: 170, widthGrow: 1, sorter: (a, b) => String(a?.name || '').localeCompare(String(b?.name || '')), formatter: (c) => {
        const r = c.getRow().getData();
        return `<div class="cell-2l"><b>${esc(contactName(r))}</b><div class="small faint">${r.contact?.phone ? esc(prettyNumber(r.contact.phone)) : ''}</div></div>`;
      } },
      ...shown.map((k) => ({
        title: fieldLabel(k), field: `answers.${k}`, minWidth: 130, widthGrow: 1, tooltip: true, headerSort: true,
        formatter: (c) => esc(fieldValue(c.getRow().getData().answers?.[k])) || '<span class="faint">—</span>',
      })),
      { width: 120, actions: (r) => actionButtons([
        { act: 'view', icon: 'eye', title: 'View all answers', kind: 'info' },
        r.conversation && { act: 'chat', icon: 'chat', title: 'Open chat', kind: 'ok' },
      ]) },
    ],
    onAction: (act, r) => {
      if (act === 'view') details(flow, fields, r);
      if (act === 'chat') location.hash = `#/chats/${r.conversation}`;
    },
    onRowClick: (r) => details(flow, fields, r),
  });
  list.setBanner(fields.length > shown.length
    ? `<div class="banner info">${icon('info')}<div>This form has ${fields.length} fields. The table shows the first ${shown.length}; open a response or export CSV to see all of them.</div></div>` : '');
  el.querySelector('[data-export]')?.addEventListener('click', () => exportCsv(flow, fields, list.table.getData()));
}

export function unmountResponses() { seq++; list?.destroy(); list = null; }

function details(flow, fields, r) {
  const keys = [...new Set([...fields, ...Object.keys(r.answers || {})])].filter((k) => k in (r.answers || {}));
  modal({
    title: 'Form response',
    body: `
      <div class="row" style="gap:10px;margin-bottom:14px">
        <div class="grow"><b style="font-size:15px">${esc(contactName(r))}</b>
          <div class="small muted">${r.contact?.phone ? esc(prettyNumber(r.contact.phone)) : ''} · ${esc(fmtDate(r.submitted))}</div></div>
        ${flow.status ? statusPill(flow.status) : ''}
      </div>
      <div class="small muted" style="margin-bottom:8px">${esc(flow.name)}</div>
      <dl class="detail-grid">
        ${keys.map((k) => `<dt>${esc(fieldLabel(k))}</dt><dd>${esc(fieldValue(r.answers[k])) || '<span class="faint">—</span>'}</dd>`).join('') || '<dt>Answers</dt><dd class="faint">Empty</dd>'}
      </dl>`,
    footer: `<button class="btn" data-close>Close</button>${r.conversation ? `<button class="btn primary" id="fr-chat">${icon('chat')} Open chat</button>` : ''}`,
    onMount: (m, close) => m.querySelector('#fr-chat')?.addEventListener('click', () => { close(); location.hash = `#/chats/${r.conversation}`; }),
  });
}

function exportCsv(flow, fields, rows) {
  const cell = (v) => {
    const s = String(v ?? '');
    // Quote, and stop spreadsheet formulas
    return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
  };
  const head = ['Submitted', 'Name', 'Phone', ...fields.map(fieldLabel)];
  const lines = rows.map((r) => [fmtDate(r.submitted), contactName(r), r.contact?.phone || '', ...fields.map((k) => fieldValue(r.answers?.[k]))]);
  const csv = [head, ...lines].map((l) => l.map(cell).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }));
  a.download = `${String(flow.name || 'flow').toLowerCase().replace(/[^a-z0-9]+/g, '_')}_responses.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast(`Exported ${rows.length} response${rows.length === 1 ? '' : 's'}`, 'ok');
}
