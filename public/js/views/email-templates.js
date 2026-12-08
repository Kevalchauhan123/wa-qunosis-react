// Platform → Email → Templates: emails written in HTML with {{variables}}.
// The app sends a template by its key (e.g. "welcome") as a notification;
// the background email sender delivers it.
import { api, esc, toast, modal, icon, utc, page, errorBox } from '../core.js';
import { listPage, actionButtons, popupMenu, fmtDate } from '../ui/data-table.js';
import { showErrors, field } from '../ui/forms.js';
import { currentUser } from '../auth.js';
import { variablesIn, fillVars, previewFrame, setPreview } from './email-shared.js';

let list = null;
let rows = [];
let seq = 0;
let cleanup = null; // editor: listeners to remove on unmount

const slugify = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);

const STARTER = `<!doctype html>
<html>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#1d1d1f">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:32px 12px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden">
        <tr><td style="background:#cf3f2b;color:#ffffff;padding:20px 28px;font-size:20px;font-weight:bold">Qunosis</td></tr>
        <tr><td style="padding:28px">
          <h1 style="margin:0 0 12px;font-size:22px">Hi {{name}},</h1>
          <p style="margin:0 0 16px;line-height:1.6">Write your message here.</p>
          <p style="margin:24px 0"><a href="{{button_url}}" style="background:#cf3f2b;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:bold;display:inline-block">Open Qunosis</a></p>
          <p style="margin:0;color:#6b6b73;font-size:13px">Thanks,<br>The Qunosis team</p>
        </td></tr>
      </table>
      <p style="color:#9a9aa2;font-size:12px;margin:16px 0 0">You get this email because you have a Qunosis account.</p>
    </td></tr>
  </table>
</body>
</html>`;

export function mount(el, { params = [] } = {}) {
  seq += 1;
  if (params[0]) return editor(el, params[0] === 'new' ? null : decodeURIComponent(params[0]));
  return listView(el);
}

export function unmount() {
  seq += 1;
  list?.destroy();
  list = null;
  cleanup?.();
  cleanup = null;
}

// ---------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------
async function load() {
  const me = seq;
  try {
    const d = await api('/api/email/templates');
    if (me !== seq) return;
    rows = d.data || [];
    list?.setBanner('');
  } catch (e) {
    if (me !== seq) return;
    list?.setBanner(errorBox(e, 'Could not load email templates'));
  }
  list?.refresh();
}

function listView(el) {
  list = listPage(el, {
    title: 'Email templates',
    icon: 'template',
    newLabel: 'New template',
    onNew: () => { location.hash = '#/email-templates/new'; },
    getData: () => rows.map((t) => ({ ...t, varCount: (t.used || []).length })),
    searchText: (t) => `${t.name} ${t.slug} ${t.subject} ${t.description || ''}`,
    empty: {
      icon: 'template', title: 'No email templates yet',
      text: 'Write an email in HTML once and reuse it. Put {{name}} style variables where the details change.',
    },
    filters: [{ key: 'status', label: 'Status', options: [['active', 'On'], ['disabled', 'Off']], get: (t) => t.status }],
    initialSort: [{ column: 'name', dir: 'asc' }],
    onRefresh: load,
    columns: [
      { title: 'Name', field: 'name', minWidth: 200, widthGrow: 2, formatter: (c) => {
        const t = c.getRow().getData();
        return `<div class="cell-2l"><b>${esc(t.name)}</b><span class="small muted">${esc(t.description || '')}</span></div>`;
      } },
      { title: 'Key', field: 'slug', minWidth: 140, formatter: (c) => `<code>${esc(c.getValue())}</code>` },
      { title: 'Subject', field: 'subject', minWidth: 220, widthGrow: 3, formatter: (c) => esc(c.getValue()) },
      { title: 'Variables', field: 'varCount', width: 110, hozAlign: 'right' },
      { title: 'Status', field: 'status', width: 100, formatter: (c) => (c.getValue() === 'active' ? '<span class="pill ok">On</span>' : '<span class="pill">Off</span>') },
      { title: 'Updated', field: 'updatedAt', width: 160, sorter: (a, b) => Date.parse(utc(a)) - Date.parse(utc(b)), formatter: (c) => fmtDate(utc(c.getValue())) },
      { width: 110, actions: () => actionButtons([{ act: 'edit', icon: 'edit', title: 'Edit' }, { act: 'more', icon: 'more', title: 'More' }]) },
    ],
    onAction: (act, t, btn) => {
      const full = rows.find((x) => x.id === t.id) || t;
      if (act === 'edit') location.hash = `#/email-templates/${full.id}`;
      if (act === 'more') {
        popupMenu(btn, [
          { label: 'Edit', icon: 'edit', onClick: () => { location.hash = `#/email-templates/${full.id}`; } },
          { label: 'Send test email', icon: 'send', onClick: () => testModal(full, sampleMap(full.variables)) },
          { label: 'Duplicate', icon: 'copy', onClick: () => duplicate(full) },
          { label: full.status === 'active' ? 'Turn off' : 'Turn on', icon: full.status === 'active' ? 'pause' : 'play', onClick: () => setStatus(full, full.status === 'active' ? 'disabled' : 'active') },
          { divider: true },
          { label: 'Delete', icon: 'trash', danger: true, onClick: () => remove(full) },
        ]);
      }
    },
    onRowClick: (t) => { location.hash = `#/email-templates/${t.id}`; },
  });
  load();
}

const sampleMap = (vars) => Object.fromEntries((vars || []).map((v) => [v.name, v.sample || '']));

async function duplicate(t) {
  try {
    const c = await api(`/api/email/templates/${t.id}/duplicate`, { method: 'POST' });
    toast('Copied. The copy is off until you turn it on.', 'ok');
    location.hash = `#/email-templates/${c.id}`;
  } catch (e) { toast(e.message, 'bad'); }
}

async function setStatus(t, status) {
  try { await api(`/api/email/templates/${t.id}`, { method: 'PATCH', body: { status } }); toast(status === 'active' ? 'Turned on' : 'Turned off', 'ok'); load(); } catch (e) { toast(e.message, 'bad'); }
}

function remove(t, after) {
  modal({
    title: 'Delete template?',
    body: `<p style="margin:0">Delete <b>${esc(t.name)}</b> (<code>${esc(t.slug)}</code>)? Notifications that use this key stop being sent. Emails already sent stay in the log.</p>`,
    footer: '<button class="btn" data-close>Cancel</button><button class="btn danger-solid" id="go">Delete</button>',
    onMount: (el, close) => el.querySelector('#go').addEventListener('click', async () => {
      try {
        await api(`/api/email/templates/${t.id}`, { method: 'DELETE' });
        close();
        toast('Template deleted', 'ok');
        if (after) after(); else load();
      } catch (e) { toast(e.message, 'bad'); }
    }),
  });
}

// ---------------------------------------------------------------------------
// Test email (queued; the background sender delivers it)
// ---------------------------------------------------------------------------
async function testModal(t, samples) {
  const names = t.used || variablesIn(t.subject, t.html, t.text);
  let gateways = [];
  try { gateways = ((await api('/api/email/gateways')).data || []).filter((g) => g.status === 'active'); } catch { /* default only */ }
  modal({
    title: 'Send a test email',
    body: `
      ${gateways.length ? '' : `<div class="banner warn">${icon('server')}<div><b>No email gateway yet</b>The test waits in the queue until you <a href="#/email-gateways" data-close>add a gateway</a>.</div></div>`}
      ${field('to', 'Send to', `<input class="input" name="to" type="email" value="${esc(currentUser()?.email || '')}" autocomplete="off">`)}
      ${gateways.length > 1 ? field('gateway', 'Gateway', `<select class="input" name="gateway"><option value="">Default gateway</option>${gateways.map((g) => `<option value="${esc(g.id)}">${esc(g.name)}${g.isDefault ? ' (default)' : ''}</option>`).join('')}</select>`) : ''}
      ${names.length ? `<div class="detail-h">Values</div>${names.map((n) => field(`v_${n}`, esc(`{{${n}}}`), `<input class="input" data-var="${esc(n)}" value="${esc(samples[n] || '')}" autocomplete="off">`)).join('')}` : ''}
      <div data-result></div><div class="f-err-general banner bad hidden"></div>`,
    footer: '<button class="btn" data-close>Close</button><button class="btn primary" id="go">Send test</button>',
    onMount: (el) => {
      const go = el.querySelector('#go');
      go.addEventListener('click', async () => {
        const to = el.querySelector('[name=to]').value.trim();
        if (!/^\S+@\S+\.\S+$/.test(to)) return showErrors(el, { to: ['Enter a valid email.'] });
        showErrors(el, {});
        const variables = {};
        el.querySelectorAll('[data-var]').forEach((i) => { variables[i.dataset.var] = i.value; });
        go.disabled = true;
        try {
          const r = await api(`/api/email/templates/${t.id}/test`, { method: 'POST', body: { to, variables, gateway: el.querySelector('[name=gateway]')?.value || '' } });
          el.querySelector('[data-result]').innerHTML = r.workerOnline
            ? `<div class="banner ok">${icon('check')}<div><b>Test queued</b>It goes out within a few seconds. Follow it in <a href="#/emails" data-close>Emails</a>.</div></div>`
            : `<div class="banner warn">${icon('clock')}<div><b>Test queued, but the email sender isn't running</b>It goes out when the background sender is back. You can follow it in <a href="#/emails" data-close>Emails</a>.</div></div>`;
          go.textContent = 'Send again';
        } catch (ex) { showErrors(el, ex.errors || {}, ex.errors ? '' : ex.message); }
        go.disabled = false;
        return null;
      });
    },
  });
}

// ---------------------------------------------------------------------------
// Editor: details, HTML, variables with sample values, live preview
// ---------------------------------------------------------------------------
async function editor(el, id) {
  const me = seq;
  let t = { name: '', slug: '', description: '', subject: '', html: STARTER, text: '', status: 'active', variables: [] };
  if (id) {
    el.innerHTML = page({ back: { href: '#/email-templates', label: 'Email templates' }, title: 'Email template', body: '<div class="card"><div class="card-b"><div class="skeleton" style="width:40%"></div><div class="skeleton" style="width:70%;margin-top:10px"></div></div></div>' });
    try { t = await api(`/api/email/templates/${encodeURIComponent(id)}`); } catch (e) {
      if (me === seq) el.innerHTML = page({ back: { href: '#/email-templates', label: 'Email templates' }, title: 'Email template', body: errorBox(e, 'Could not open the template') });
      return;
    }
    if (me !== seq) return;
  }
  const samples = sampleMap(t.variables);
  let slugTouched = !!id;
  let dirty = false;

  el.innerHTML = page({
    back: { href: '#/email-templates', label: 'Email templates' },
    title: `<span data-title>${esc(t.name || 'New email template')}</span>`,
    sub: id ? `Key <code>${esc(t.slug)}</code> · updated ${esc(fmtDate(utc(t.updatedAt)))}` : 'Write the email in HTML. Use {{name}} style variables where the details change.',
    actions: `<span class="small muted" data-state></span>
      ${id ? `<button class="btn icon-btn" data-more title="More">${icon('more')}</button>` : ''}
      <button class="btn" data-test>${icon('send')} Send test</button>
      <button class="btn primary" data-save>${icon('check')} ${id ? 'Save' : 'Create template'}</button>`,
    body: `<div class="etpl">
      <div class="etpl-main">
        <div class="card"><div class="card-b">
          <div class="grid2">
            ${field('name', 'Name <i class="req">*</i>', `<input class="input" name="name" maxlength="120" value="${esc(t.name)}" placeholder="e.g. Welcome" autocomplete="off">`)}
            ${field('slug', 'Key <i class="req">*</i>', `<input class="input mono" name="slug" maxlength="80" value="${esc(t.slug)}" placeholder="welcome" autocomplete="off" spellcheck="false">`, 'The app sends this email by its key.')}
          </div>
          ${field('subject', 'Subject <i class="req">*</i>', `<input class="input" name="subject" maxlength="255" value="${esc(t.subject)}" placeholder="Welcome to Qunosis, {{name}}" autocomplete="off">`)}
          ${field('description', 'Description', `<input class="input" name="description" maxlength="500" value="${esc(t.description || '')}" placeholder="When this email is sent" autocomplete="off">`)}
          <label class="row small"><span class="switch"><input type="checkbox" name="active" ${t.status !== 'disabled' ? 'checked' : ''}><span></span></span>On (turned-off templates are not sent)</label>
          <div class="f-err-general banner bad hidden" style="margin:12px 0 0"></div>
        </div></div>

        <div class="card etpl-code" data-f="html">
          <div class="card-h"><h3>${icon('code')} HTML <i class="req">*</i></h3><span class="grow"></span>
            <select class="input etpl-insert" data-insert title="Put a variable where the cursor is"><option value="">Insert variable…</option></select>
            <button class="btn sm" data-starter title="Replace the HTML with a ready-made layout">${icon('file')} Layout</button>
          </div>
          <textarea class="code-area" name="html" spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off" aria-label="Email HTML">${esc(t.html || '')}</textarea>
          <small class="f-err" style="padding:0 16px 10px;display:block"></small>
        </div>

        <details class="card etpl-textv" ${t.text ? 'open' : ''}>
          <summary class="card-h"><h3>Plain-text version</h3><span class="small muted">Optional. Empty: made from the HTML.</span></summary>
          <textarea class="code-area small-area" name="text" spellcheck="false" aria-label="Plain-text version">${esc(t.text || '')}</textarea>
        </details>

        <div class="card"><div class="card-h"><h3>Variables</h3><span class="small muted">Sample values, used in the preview and in test emails</span></div>
          <div class="card-b" data-vars></div></div>
      </div>

      <aside class="etpl-side"><div class="card etpl-preview">
        <div class="card-h"><h3>${icon('eye')} Preview</h3><span class="grow"></span>
          <div class="seg" data-device><button data-w="desktop" class="active">Desktop</button><button data-w="mobile">Mobile</button></div></div>
        <div class="etpl-subject"><span class="small muted">Subject</span><b data-psubject></b></div>
        <div class="etpl-frame-wrap">${previewFrame()}</div>
      </div></aside>
    </div>`,
  });

  const $ = (s) => el.querySelector(s);
  const inp = (n) => el.querySelector(`[name=${n}]`);
  const html = inp('html');
  const frame = $('.email-frame');

  const used = () => variablesIn(inp('subject').value, html.value, inp('text').value);
  const values = () => Object.fromEntries(used().map((n) => [n, samples[n] ?? '']));

  const setState = (text) => { $('[data-state]').textContent = text; };
  const markDirty = () => { if (!dirty) { dirty = true; setState('Unsaved changes'); } };

  // Variables panel: one row per {{name}} used, with its sample value
  let lastNames = '';
  const drawVars = () => {
    const names = used();
    const key = names.join('|');
    if (key === lastNames) return;
    lastNames = key;
    $('[data-vars]').innerHTML = names.length
      ? `<div class="etpl-vars">${names.map((n) => `<label class="etpl-var"><code>{{${esc(n)}}}</code><input class="input" data-sample="${esc(n)}" value="${esc(samples[n] || '')}" placeholder="Sample value" autocomplete="off"></label>`).join('')}</div>`
      : '<p class="small muted" style="margin:0">No variables yet. Type <code>{{name}}</code> in the subject or HTML, or use <b>Insert variable</b>.</p>';
    $('[data-insert]').innerHTML = `<option value="">Insert variable…</option>${names.map((n) => `<option value="${esc(n)}">{{${esc(n)}}}</option>`).join('')}<option value="__new">New variable…</option>`;
  };
  $('[data-vars]').addEventListener('input', (e) => {
    const i = e.target.closest('[data-sample]');
    if (!i) return;
    samples[i.dataset.sample] = i.value;
    markDirty();
    preview();
  });

  // Live preview (a little after typing stops)
  let pt;
  const preview = () => {
    clearTimeout(pt);
    pt = setTimeout(() => {
      const v = values();
      $('[data-psubject]').textContent = fillVars(inp('subject').value, v, false) || '(no subject)';
      setPreview(frame, fillVars(html.value, v, true));
    }, 200);
  };

  ['name', 'slug', 'subject', 'description', 'html', 'text'].forEach((n) => inp(n).addEventListener('input', () => {
    markDirty();
    if (n === 'name') {
      $('[data-title]').textContent = inp('name').value || 'New email template';
      if (!slugTouched) inp('slug').value = slugify(inp('name').value);
    }
    if (n === 'slug') slugTouched = true;
    if (['subject', 'html', 'text'].includes(n)) { drawVars(); preview(); }
  }));
  inp('active').addEventListener('change', markDirty);

  // Code box: Tab indents, Ctrl/⌘+S saves
  html.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      html.setRangeText('  ', html.selectionStart, html.selectionEnd, 'end');
      html.dispatchEvent(new Event('input'));
    }
  });
  const onKey = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
  };
  document.addEventListener('keydown', onKey);

  const insertAtCursor = (text) => {
    html.focus();
    html.setRangeText(text, html.selectionStart, html.selectionEnd, 'end');
    html.dispatchEvent(new Event('input'));
  };
  $('[data-insert]').addEventListener('change', (e) => {
    let n = e.target.value;
    e.target.value = '';
    if (n === '__new') {
      n = (prompt('Variable name (letters, numbers and _ only), e.g. first_name') || '').trim();
      if (!n) return;
      if (!/^[A-Za-z_][A-Za-z0-9_.]{0,59}$/.test(n)) { toast('Use letters, numbers, _ or . and start with a letter.', 'bad'); return; }
    }
    if (n) insertAtCursor(`{{${n}}}`);
  });
  $('[data-starter]').addEventListener('click', () => {
    if (html.value.trim() && !confirm('Replace the HTML with the ready-made layout?')) return;
    html.value = STARTER;
    html.dispatchEvent(new Event('input'));
  });

  // Desktop / mobile preview width
  $('[data-device]').addEventListener('click', (e) => {
    const b = e.target.closest('[data-w]');
    if (!b) return;
    $('[data-device]').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    frame.classList.toggle('mobile', b.dataset.w === 'mobile');
  });

  // Unsaved changes
  const guard = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', guard);
  const backLink = el.querySelector('.page-head > a');
  backLink?.addEventListener('click', (e) => { if (dirty && !confirm('Leave without saving your changes?')) e.preventDefault(); });
  cleanup = () => { window.removeEventListener('beforeunload', guard); document.removeEventListener('keydown', onKey); clearTimeout(pt); };

  let saving = false;
  async function save() {
    if (saving) return false;
    const body = {
      name: inp('name').value.trim(), slug: inp('slug').value.trim(), description: inp('description').value.trim(),
      subject: inp('subject').value.trim(), html: html.value, text: inp('text').value.trim(),
      status: inp('active').checked ? 'active' : 'disabled',
      variables: used().map((n) => ({ name: n, sample: samples[n] || '' })),
    };
    const errs = {};
    if (!body.name) errs.name = ['Give it a name.'];
    if (!/^[a-z0-9][a-z0-9._-]{1,79}$/.test(body.slug)) errs.slug = ['Use 2-80 lowercase letters, numbers, ".", "-" or "_".'];
    if (!body.subject) errs.subject = ['Write a subject.'];
    if (!body.html.trim()) errs.html = ['Write the email HTML.'];
    if (Object.keys(errs).length) { showErrors(el, errs); return false; }
    showErrors(el, {});
    saving = true;
    const btn = $('[data-save]');
    btn.disabled = true;
    try {
      const saved = await api(t.id ? `/api/email/templates/${t.id}` : '/api/email/templates', { method: t.id ? 'PATCH' : 'POST', body });
      const created = !t.id;
      t = saved;
      dirty = false;
      setState('Saved');
      toast(created ? 'Template created' : 'Template saved', 'ok');
      if (created) {
        // Stay on this page; just give it its own address (no reload)
        history.replaceState(null, '', `#/email-templates/${t.id}`);
        btn.innerHTML = `${icon('check')} Save`;
      }
      return true;
    } catch (ex) {
      showErrors(el, ex.errors || {}, ex.errors ? '' : ex.message);
      if (ex.errors?.html) $('.etpl-code').scrollIntoView({ behavior: 'smooth', block: 'center' });
      return false;
    } finally {
      saving = false;
      btn.disabled = false;
    }
  }
  $('[data-save]').addEventListener('click', save);
  $('[data-test]').addEventListener('click', async () => {
    // The test uses the saved template: save first
    if ((dirty || !t.id) && !(await save())) return;
    testModal({ ...t, used: used() }, { ...samples });
  });
  $('[data-more]')?.addEventListener('click', (e) => popupMenu(e.currentTarget, [
    { label: 'Duplicate', icon: 'copy', onClick: () => duplicate(t) },
    { divider: true },
    { label: 'Delete', icon: 'trash', danger: true, onClick: () => remove(t, () => { dirty = false; location.hash = '#/email-templates'; }) },
  ]));

  drawVars();
  preview();
}
