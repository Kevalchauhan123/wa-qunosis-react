// Platform → Email → Emails: every email the platform sends (queue + log).
// Writing an email here only queues it; the background email sender delivers it
// and retries failures.
import { api, esc, toast, modal, icon, utc, errorBox } from '../core.js';
import { listPage, actionButtons, popupMenu, fmtDate } from '../ui/data-table.js';
import { showErrors, field } from '../ui/forms.js';
import { statusPill, SOURCES, workerBanner, noGatewayBanner, variablesIn, fillVars, previewFrame, setPreview } from './email-shared.js';

let list = null;
let rows = [];
let stats = null;
let seq = 0;
let poll = null;
const LIMIT = 1000; // newest emails shown in the table

async function fetchRows() {
  const out = [];
  for (let page = 1; page <= LIMIT / 200; page += 1) {
    const d = await api(`/api/emails?per-page=200&page=${page}`); // eslint-disable-line no-await-in-loop
    out.push(...d.items);
    if (page >= d._meta.pageCount) break;
  }
  return out;
}

async function load() {
  const me = seq;
  try {
    const [r, s] = await Promise.all([fetchRows(), api('/api/emails/stats')]);
    if (me !== seq) return;
    rows = r;
    stats = s;
    list?.setBanner(banner());
  } catch (e) {
    if (me !== seq) return;
    list?.setBanner(errorBox(e, 'Could not load emails'));
  }
  list?.refresh();
  // While emails are on their way, check again every 10 s
  clearTimeout(poll);
  if (me === seq && rows.some((m) => m.status === 'queued' || m.status === 'sending')) poll = setTimeout(() => { if (!document.hidden) load(); else poll = setTimeout(load, 10_000); }, 10_000);
}

function banner() {
  if (!stats) return '';
  const c = stats.counts || {};
  const chips = `<div class="email-stats">
    <span><b>${Number(c.queued || 0) + Number(c.sending || 0)}</b> waiting</span>
    <span><b>${Number(stats.sentToday || 0)}</b> sent today</span>
    <span class="${c.failed ? 'bad' : ''}"><b>${Number(c.failed || 0)}</b> failed</span>
    <span><b>${Number(c.sent || 0)}</b> sent in all</span></div>`;
  return `${!stats.hasGateway ? noGatewayBanner : ''}${stats.hasGateway && !stats.workerOnline && (c.queued || c.sending) ? workerBanner : ''}${chips}`;
}

export function mount(el) {
  seq += 1;
  list = listPage(el, {
    title: 'Emails',
    icon: 'mail',
    newLabel: 'New email',
    onNew: () => compose(),
    getData: () => rows.map((m) => ({ ...m, when: m.sentAt || m.createdAt, templateSlug: m.template?.slug || '' })),
    searchText: (m) => `${m.to} ${m.toName || ''} ${m.subject} ${m.templateSlug}`,
    empty: {
      icon: 'mail', title: 'No emails yet',
      text: 'Emails the platform sends show up here: notifications, test emails and emails you write here.',
    },
    filters: [
      { key: 'status', label: 'Status', options: [['queued', 'Waiting'], ['sending', 'Sending'], ['sent', 'Sent'], ['failed', 'Failed'], ['cancelled', 'Cancelled']], get: (m) => m.status },
      { key: 'source', label: 'Type', options: Object.entries(SOURCES), get: (m) => m.source },
    ],
    initialSort: [{ column: 'when', dir: 'desc' }],
    onRefresh: load,
    columns: [
      { title: 'To', field: 'to', minWidth: 200, widthGrow: 2, formatter: (c) => {
        const m = c.getRow().getData();
        return `<div class="cell-2l"><b>${esc(m.toName || m.to)}</b><span class="small muted">${esc(m.toName ? m.to : (m.cc.length ? `+${m.cc.length} cc` : ''))}</span></div>`;
      } },
      { title: 'Subject', field: 'subject', minWidth: 240, widthGrow: 3, formatter: (c) => {
        const m = c.getRow().getData();
        return `<div class="cell-2l"><span>${esc(m.subject)}</span><span class="small muted">${m.template ? `<code>${esc(m.template.slug || '')}</code>` : esc(SOURCES[m.source] || '')}</span></div>`;
      } },
      { title: 'Type', field: 'source', width: 120, formatter: (c) => `<span class="pill plain">${esc(SOURCES[c.getValue()] || c.getValue())}</span>` },
      { title: 'Status', field: 'status', width: 140, formatter: (c) => {
        const m = c.getRow().getData();
        const tries = m.attempts > 1 || (m.status === 'queued' && m.attempts) ? ` <span class="small faint" title="Tries">${m.attempts}/${m.maxAttempts}</span>` : '';
        return `<span title="${esc(m.error || '')}">${statusPill(m.status)}${tries}</span>`;
      } },
      { title: 'When', field: 'when', width: 160, sorter: (a, b) => Date.parse(utc(a)) - Date.parse(utc(b)), formatter: (c) => fmtDate(utc(c.getValue())) },
      { width: 70, actions: () => actionButtons([{ act: 'more', icon: 'more', title: 'More' }]) },
    ],
    onAction: (act, m, btn) => {
      if (act !== 'more') return;
      popupMenu(btn, [
        { label: 'View', icon: 'eye', onClick: () => details(m) },
        ['failed', 'cancelled'].includes(m.status) && { label: 'Send again', icon: 'refresh', onClick: () => retry(m) },
        m.status === 'queued' && { label: 'Cancel', icon: 'x', danger: true, onClick: () => cancel(m) },
      ]);
    },
    onRowClick: (m) => details(m),
  });
  load();
}

export function unmount() {
  seq += 1;
  clearTimeout(poll);
  poll = null;
  list?.destroy();
  list = null;
}

async function retry(m, close) {
  try { await api(`/api/emails/${m.id}/retry`, { method: 'POST' }); close?.(); toast('Queued again', 'ok'); load(); } catch (e) { toast(e.message, 'bad'); }
}

async function cancel(m, close) {
  try { await api(`/api/emails/${m.id}/cancel`, { method: 'POST' }); close?.(); toast('Cancelled', 'ok'); load(); } catch (e) { toast(e.message, 'bad'); load(); }
}

// ---------------------------------------------------------------------------
// Details (click a row)
// ---------------------------------------------------------------------------
const dl = (k, v) => `<dt>${k}</dt><dd>${v}</dd>`;
const when = (s) => (s ? esc(fmtDate(utc(s))) : '—');

function details(row) {
  modal({
    title: 'Email',
    wide: true,
    body: '<div data-body><div class="skeleton" style="width:60%"></div><div class="skeleton" style="width:80%;margin-top:10px"></div></div>',
    footer: '<div data-foot class="row" style="width:100%;gap:10px"><button class="btn" data-close>Close</button></div>',
    onMount: async (el, close) => {
      let m;
      try { m = await api(`/api/emails/${row.id}`); } catch (e) { el.querySelector('[data-body]').innerHTML = errorBox(e, 'Could not open the email'); return; }
      if (!el.isConnected) return;
      el.querySelector('[data-body]').innerHTML = `
        ${m.status === 'failed' ? `<div class="banner bad">${icon('alert')}<div><b>Not sent</b>${esc(m.error || 'The mail server refused the email.')}</div></div>` : ''}
        ${m.status === 'queued' && m.error ? `<div class="banner warn">${icon('clock')}<div><b>Will try again ${when(m.availableAt)}</b>${esc(m.error)}</div></div>` : ''}
        <div class="row" style="gap:10px;margin-bottom:12px;flex-wrap:wrap"><b style="font-size:16px;flex:1;min-width:0;overflow-wrap:anywhere">${esc(m.subject)}</b>${statusPill(m.status)}</div>
        <dl class="detail-grid">
          ${dl('To', `${esc(m.toName ? `${m.toName} <${m.to}>` : m.to)}`)}
          ${m.cc.length ? dl('Cc', esc(m.cc.join(', '))) : ''}
          ${m.bcc.length ? dl('Bcc', esc(m.bcc.join(', '))) : ''}
          ${dl('Type', esc(SOURCES[m.source] || m.source))}
          ${dl('Template', m.template ? `${esc(m.template.name || 'Deleted template')} <code>${esc(m.template.slug || '')}</code>` : '—')}
          ${dl('Gateway', m.gateway ? esc(m.gateway.name) : '<span class="faint">Default</span>')}
          ${dl('Tries', `${m.attempts} of ${m.maxAttempts}`)}
          ${dl('Created', `${when(m.createdAt)}${m.createdBy ? ` by ${esc(m.createdBy.name)}` : ''}`)}
          ${dl('Sent', when(m.sentAt))}
          ${m.providerMessageId ? dl('Message ID', `<span class="mono" style="overflow-wrap:anywhere">${esc(m.providerMessageId)}</span>`) : ''}
        </dl>
        <div class="detail-h">Preview</div>
        <div class="email-frame-box">${previewFrame()}</div>
        ${m.text ? `<details style="margin-top:10px"><summary class="small muted">Plain-text version</summary><pre class="email-text">${esc(m.text)}</pre></details>` : ''}`;
      setPreview(el.querySelector('.email-frame'), m.html);
      const foot = el.querySelector('[data-foot]');
      if (['failed', 'cancelled'].includes(m.status)) foot.insertAdjacentHTML('beforeend', `<button class="btn primary" data-retry>${icon('refresh')} Send again</button>`);
      if (m.status === 'queued') foot.insertAdjacentHTML('beforeend', `<button class="btn danger" data-cancel>${icon('x')} Cancel email</button>`);
      foot.querySelector('[data-retry]')?.addEventListener('click', () => retry(m, close));
      foot.querySelector('[data-cancel]')?.addEventListener('click', () => cancel(m, close));
    },
  });
}

// ---------------------------------------------------------------------------
// New email: from a template, or your own HTML
// ---------------------------------------------------------------------------
async function compose() {
  let templates = [];
  let gateways = [];
  try {
    const [t, g] = await Promise.all([api('/api/email/templates'), api('/api/email/gateways')]);
    templates = (t.data || []).filter((x) => x.status === 'active');
    gateways = (g.data || []).filter((x) => x.status === 'active');
  } catch (e) { toast(e.message, 'bad'); return; }
  let mode = templates.length ? 'template' : 'html';

  modal({
    title: 'New email',
    wide: true,
    body: `
      ${gateways.length ? '' : noGatewayBanner}
      <div class="grid2">
        ${field('to', 'To <i class="req">*</i>', '<input class="input" name="to" type="email" maxlength="190" autocomplete="off">')}
        ${field('toName', 'Name', '<input class="input" name="toName" maxlength="120" autocomplete="off">')}
      </div>
      <details class="email-more"><summary class="small muted">Cc, Bcc, gateway, send later</summary>
        <div class="grid2" style="margin-top:10px">
          ${field('cc', 'Cc', '<input class="input" name="cc" autocomplete="off">', 'Separate addresses with commas.')}
          ${field('bcc', 'Bcc', '<input class="input" name="bcc" autocomplete="off">')}
          ${field('gateway', 'Gateway', `<select class="input" name="gateway"><option value="">Default gateway</option>${gateways.map((g) => `<option value="${esc(g.id)}">${esc(g.name)}${g.isDefault ? ' (default)' : ''}</option>`).join('')}</select>`)}
          ${field('sendAt', 'Send at', '<input class="input" name="sendAt" type="datetime-local">', 'Empty: send now.')}
        </div>
      </details>
      <div class="seg" data-mode style="margin:6px 0 14px">
        <button type="button" data-m="template" ${templates.length ? '' : 'disabled title="No templates turned on"'}>${icon('template')} Use a template</button>
        <button type="button" data-m="html">${icon('code')} Write HTML</button>
      </div>
      <div data-pane="template">
        ${field('template', 'Template', `<select class="input" name="template">${templates.map((t) => `<option value="${esc(t.id)}">${esc(t.name)} · ${esc(t.slug)}</option>`).join('')}</select>`)}
        <div data-vars></div>
      </div>
      <div data-pane="html">
        ${field('subject', 'Subject <i class="req">*</i>', '<input class="input" name="subject" maxlength="255" autocomplete="off">')}
        <div class="field no-float" data-f="html"><span>HTML <i class="req">*</i></span><textarea class="input code-area" name="html" rows="10" spellcheck="false" wrap="off" placeholder="<p>Hello!</p>"></textarea><small class="f-err"></small></div>
      </div>
      <div class="detail-h">Preview</div>
      <div class="email-frame-box"><div class="small muted" data-psubject style="padding:8px 12px;border-bottom:1px solid var(--line-2)"></div>${previewFrame('short')}</div>
      <div class="f-err-general banner bad hidden" style="margin-top:12px"></div>`,
    footer: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="go">Queue email</button>',
    onMount: (el, close) => {
      const $ = (s) => el.querySelector(s);
      const inp = (n) => el.querySelector(`[name=${n}]`);
      const frame = $('.email-frame');
      let full = null; // the picked template with its HTML
      let pt;

      const vals = () => Object.fromEntries([...el.querySelectorAll('[data-var]')].map((i) => [i.dataset.var, i.value]));
      const preview = () => {
        clearTimeout(pt);
        pt = setTimeout(() => {
          if (mode === 'template') {
            if (!full) { setPreview(frame, ''); $('[data-psubject]').textContent = ''; return; }
            const v = vals();
            $('[data-psubject]').textContent = `Subject: ${fillVars(full.subject, v, false)}`;
            setPreview(frame, fillVars(full.html, v, true));
          } else {
            $('[data-psubject]').textContent = `Subject: ${inp('subject').value}`;
            setPreview(frame, inp('html').value);
          }
        }, 200);
      };
      const pickTemplate = async () => {
        const id = inp('template').value;
        full = null;
        $('[data-vars]').innerHTML = '<div class="skeleton" style="width:50%"></div>';
        try { full = await api(`/api/email/templates/${id}`); } catch (e) { $('[data-vars]').innerHTML = errorBox(e); return; }
        if (inp('template').value !== id) return; // picked another meanwhile
        const samples = Object.fromEntries((full.variables || []).map((v) => [v.name, v.sample || '']));
        const names = variablesIn(full.subject, full.html, full.text);
        $('[data-vars]').innerHTML = names.length
          ? `<div class="grid2">${names.map((n) => field(`var_${n}`, esc(`{{${n}}}`), `<input class="input" data-var="${esc(n)}" placeholder="${esc(samples[n] ? `e.g. ${samples[n]}` : ' ')}" autocomplete="off">`)).join('')}</div>`
          : '<p class="small muted" style="margin:0 0 8px">This template has no variables.</p>';
        preview();
      };
      const setMode = (m) => {
        mode = m;
        $('[data-mode]').querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.m === m));
        el.querySelectorAll('[data-pane]').forEach((p) => p.classList.toggle('hidden', p.dataset.pane !== m));
        preview();
      };
      $('[data-mode]').addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (b && !b.disabled) setMode(b.dataset.m); });
      inp('template').addEventListener('change', pickTemplate);
      el.addEventListener('input', (e) => { if (e.target.matches('[data-var], [name=subject], [name=html]')) preview(); });
      setMode(mode);
      if (templates.length) pickTemplate();

      $('#go').addEventListener('click', async (e) => {
        const list2 = (s) => s.split(/[\s,;]+/).filter(Boolean);
        const body = {
          to: inp('to').value.trim(), toName: inp('toName').value.trim(),
          cc: list2(inp('cc').value), bcc: list2(inp('bcc').value), gateway: inp('gateway').value,
        };
        if (inp('sendAt').value) body.sendAt = new Date(inp('sendAt').value).toISOString();
        if (mode === 'template') {
          if (!full) return showErrors(el, { template: ['Pick a template.'] });
          body.template = full.id;
          body.variables = vals();
        } else {
          body.subject = inp('subject').value.trim();
          body.html = inp('html').value;
        }
        const errs = {};
        if (!/^\S+@\S+\.\S+$/.test(body.to)) errs.to = ['Enter a valid email.'];
        if (mode === 'html' && !body.subject) errs.subject = ['Write a subject.'];
        if (mode === 'html' && !body.html.trim()) errs.html = ['Write the email.'];
        if (Object.keys(errs).length) return showErrors(el, errs);
        e.target.disabled = true;
        try {
          await api('/api/emails', { method: 'POST', body });
          close();
          toast(body.sendAt ? 'Email scheduled' : 'Email queued', 'ok');
          load();
        } catch (ex) { showErrors(el, ex.errors || {}, ex.errors ? '' : ex.message); e.target.disabled = false; }
        return null;
      });
      setTimeout(() => inp('to').focus(), 0);
    },
  });
}
