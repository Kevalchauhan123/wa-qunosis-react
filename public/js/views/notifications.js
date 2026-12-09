// Platform → Notifications: "when this event happens, tell these people".
// People see them in the bell in the header (it checks for new ones every few seconds),
// and optionally get an email made from an email template.
import { api, esc, toast, modal, icon, utc, errorBox } from '../core.js';
import { listPage, actionButtons, popupMenu, fmtDate } from '../ui/data-table.js';
import { showErrors, field } from '../ui/forms.js';
import { variablesIn, fillVars } from './email-shared.js';

let list = null;
let rows = [];
let opts = null; // events, roles, workspaces, people, emailTemplates
let seq = 0;

export const LEVELS = { info: ['Info', 'info'], success: ['Success', 'ok'], warning: ['Warning', 'warn'], danger: ['Problem', 'bad'] };

async function load() {
  const me = seq;
  try {
    const [d, o] = await Promise.all([api('/api/notifications'), opts ? Promise.resolve(opts) : api('/api/notifications/options')]);
    if (me !== seq) return;
    rows = d.data || [];
    opts = o;
    list?.setBanner('');
  } catch (e) {
    if (me !== seq) return;
    list?.setBanner(errorBox(e, 'Could not load notifications'));
  }
  list?.refresh();
}

const eventOf = (key) => opts?.events.find((e) => e.key === key);
const roleName = (slug) => opts?.roles.find((r) => r.slug === slug)?.name || slug;
const who = (n) => {
  const parts = [...n.roles.map(roleName), ...n.users.map((u) => u.name)];
  if (n.notifySubject) parts.push(eventOf(n.event)?.subject || 'The person it\'s about');
  return parts;
};

export function mount(el) {
  seq += 1;
  list = listPage(el, {
    title: 'Notifications',
    icon: 'bell',
    newLabel: 'New notification',
    onNew: () => edit(null),
    getData: () => rows,
    searchText: (n) => `${n.name} ${n.eventLabel} ${n.event} ${n.title}`,
    empty: {
      icon: 'bell', title: 'No notifications yet',
      text: 'Tell your team when something happens: a campaign finishes, a chat is assigned, a template is approved…',
      steps: ['Pick <b>New notification</b> and choose an event', 'Write the title and message, using {{variables}}', 'Choose who gets it, then <b>Send test</b>'],
    },
    filters: [
      { key: 'event', label: 'Event', get options() { return (opts?.events || []).filter((e) => rows.some((n) => n.event === e.key)).map((e) => [e.key, e.label]); }, get: (n) => n.event },
      { key: 'status', label: 'Status', options: [['active', 'On'], ['disabled', 'Off']], get: (n) => n.status },
    ],
    initialSort: [{ column: 'name', dir: 'asc' }],
    onRefresh: load,
    columns: [
      { title: 'Name', field: 'name', minWidth: 200, widthGrow: 2, formatter: (c) => {
        const n = c.getRow().getData();
        return `<div class="cell-2l"><b>${esc(n.name)}</b><span class="small muted">${esc(n.title)}</span></div>`;
      } },
      { title: 'When', field: 'eventLabel', minWidth: 190, widthGrow: 2, formatter: (c) => {
        const n = c.getRow().getData();
        return `<div class="cell-2l"><span>${esc(n.eventLabel)}</span><span class="small faint">${esc(n.workspace ? `Only in ${n.workspace.name}` : 'Every workspace')}</span></div>`;
      } },
      { title: 'Who gets it', field: 'roles', minWidth: 200, widthGrow: 2, headerSort: false, formatter: (c) => {
        const p = who(c.getRow().getData());
        return `<span title="${esc(p.join(', '))}">${esc(p.slice(0, 3).join(', '))}${p.length > 3 ? ` <span class="faint">+${p.length - 3}</span>` : ''}</span>`;
      } },
      { title: 'Sent as', field: 'sendEmail', width: 130, formatter: (c) => `<span class="pill plain">In app</span>${c.getValue() ? ' <span class="pill plain">Email</span>' : ''}` },
      { title: 'Status', field: 'status', width: 100, formatter: (c) => (c.getValue() === 'active' ? '<span class="pill ok">On</span>' : '<span class="pill">Off</span>') },
      { title: 'Last sent', field: 'lastFiredAt', width: 150, formatter: (c) => {
        const n = c.getRow().getData();
        return n.lastFiredAt ? `<div class="cell-2l"><span>${esc(fmtDate(utc(n.lastFiredAt)))}</span><span class="small faint">${n.firedCount} time${n.firedCount === 1 ? '' : 's'}</span></div>` : '<span class="faint">Never</span>';
      } },
      { width: 110, actions: () => actionButtons([
        { act: 'edit', icon: 'edit', title: 'Edit', kind: 'info' },
        { act: 'more', icon: 'more', title: 'More' },
      ]) },
    ],
    onAction: (act, n, btn) => {
      if (act === 'edit') edit(n);
      if (act === 'more') {
        popupMenu(btn, [
          { label: 'Send test to me', icon: 'send', onClick: () => test(n) },
          { label: n.status === 'active' ? 'Turn off' : 'Turn on', icon: 'zap', onClick: () => setStatus(n, n.status === 'active' ? 'disabled' : 'active') },
          { label: 'Delete', icon: 'trash', danger: true, onClick: () => remove(n) },
        ]);
      }
    },
    onRowClick: (n) => edit(n),
  });
  load();
}

export function unmount() {
  seq += 1;
  list?.destroy();
  list = null;
}

async function test(n) {
  try {
    await api(`/api/notifications/${n.id}/test`, { method: 'POST' });
    toast('Test sent: look at the bell at the top', 'ok');
    document.dispatchEvent(new CustomEvent('notifications-check'));
  } catch (e) { toast(e.message, 'bad'); }
}

async function setStatus(n, status) {
  try { await api(`/api/notifications/${n.id}`, { method: 'PATCH', body: { status } }); toast(status === 'active' ? 'Turned on' : 'Turned off', 'ok'); load(); } catch (e) { toast(e.message, 'bad'); }
}

function remove(n) {
  modal({
    title: 'Delete notification?',
    body: `<p style="margin:0">Delete <b>${esc(n.name)}</b>? People stop getting it. Notifications already in their bell stay.</p>`,
    footer: '<button class="btn" data-close>Cancel</button><button class="btn danger-solid" id="go">Delete</button>',
    onMount: (el, close) => el.querySelector('#go').addEventListener('click', async () => {
      try { await api(`/api/notifications/${n.id}`, { method: 'DELETE' }); close(); toast('Deleted', 'ok'); load(); } catch (e) { toast(e.message, 'bad'); }
    }),
  });
}

// ---------------------------------------------------------------------------
// Create / edit
// ---------------------------------------------------------------------------
async function edit(n) {
  if (!opts) {
    try { opts = await api('/api/notifications/options'); } catch (e) { toast(e.message, 'bad'); return; }
  }
  const first = opts.events[0];
  const v = n || { event: first.key, title: '', body: '', link: first.link, level: first.level, roles: [], users: [], notifySubject: false, skipActor: true, sendEmail: false, status: 'active' };
  const groups = [...new Set(opts.events.map((e) => e.group))];
  const userIds = new Set(v.users.map((u) => u.id));

  modal({
    title: n ? `Edit ${n.name}` : 'New notification',
    wide: true,
    body: `<div class="ntf-edit">
      <div class="ntf-form">
        ${field('event', 'When this happens <i class="req">*</i>', `<select class="input" name="event">${groups.map((g) => `<optgroup label="${esc(g)}">${opts.events.filter((e) => e.group === g).map((e) => `<option value="${e.key}" ${e.key === v.event ? 'selected' : ''}>${esc(e.label)}</option>`).join('')}</optgroup>`).join('')}</select>`)}
        <p class="small muted" data-edesc style="margin:-4px 0 12px"></p>
        ${field('name', 'Name <i class="req">*</i>', `<input class="input" name="name" maxlength="120" value="${esc(v.name || '')}" placeholder="e.g. Tell managers when a campaign finishes" autocomplete="off">`)}
        ${field('title', 'Title <i class="req">*</i>', `<input class="input" name="title" maxlength="255" value="${esc(v.title)}" placeholder="Campaign {{campaign}} finished" autocomplete="off">`)}
        ${field('body', 'Message', `<textarea class="input" name="body" rows="3" maxlength="2000" placeholder="{{sent}} sent, {{failed}} failed">${esc(v.body || '')}</textarea>`)}
        <div class="field no-float"><span>Variables <span class="faint">(click to add where the cursor is)</span></span><div class="ntf-vars" data-vars></div></div>
        <div class="grid2">
          ${field('link', 'Opens', `<input class="input mono" name="link" maxlength="255" value="${esc(v.link || '')}" placeholder="#/campaigns" autocomplete="off" spellcheck="false">`, 'An app page like #/chats, or an https:// address.')}
          ${field('level', 'Type', `<select class="input" name="level">${Object.entries(LEVELS).map(([k, [l]]) => `<option value="${k}" ${k === v.level ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}
        </div>

        <div class="detail-h">Who gets it</div>
        <div class="field no-float" data-f="roles"><span>Roles</span><div class="ntf-checks">${opts.roles.map((r) => `<label class="chk"><input type="checkbox" name="role" value="${esc(r.slug)}" ${v.roles.includes(r.slug) ? 'checked' : ''}> ${esc(r.name)}${r.scope === 'platform' ? ' <span class="faint small">(platform)</span>' : ''}</label>`).join('')}</div>
          <small>Workspace roles: people in the workspace where it happened. Platform roles: always.</small><small class="f-err"></small></div>
        <label class="chk" data-subject style="margin-bottom:10px"><input type="checkbox" name="notifySubject" ${v.notifySubject ? 'checked' : ''}> <span data-subject-label></span></label>
        <div class="field no-float" data-f="users"><span>Specific people <span class="faint">(${userIds.size} picked)</span></span>
          <input class="input" data-people-q placeholder="Search your team…" autocomplete="off">
          <div class="ntf-people" data-people>${opts.people.map((p) => `<label class="chk" data-name="${esc(`${p.name} ${p.email || ''}`.toLowerCase())}"><input type="checkbox" name="user" value="${esc(p.id)}" ${userIds.has(p.id) ? 'checked' : ''}> ${esc(p.name)} <span class="faint small">${esc(p.role || '')}</span></label>`).join('') || '<span class="small faint">No one yet.</span>'}</div><small class="f-err"></small></div>
        <label class="chk" style="margin-bottom:12px"><input type="checkbox" name="skipActor" ${v.skipActor ? 'checked' : ''}> Don't tell the person who did it</label>
        ${field('workspace', 'Workspaces', `<select class="input" name="workspace"><option value="">Every workspace</option>${opts.workspaces.map((w) => `<option value="${esc(w.id)}" ${v.workspace?.id === w.id ? 'selected' : ''}>Only ${esc(w.name)}</option>`).join('')}</select>`)}

        <div class="detail-h">Email too</div>
        <label class="row small" style="margin-bottom:10px"><span class="switch"><input type="checkbox" name="sendEmail" ${v.sendEmail ? 'checked' : ''}><span></span></span>Also send an email (through the email queue)</label>
        <div data-email-wrap>${field('emailTemplate', 'Email template', `<select class="input" name="emailTemplate"><option value="">Pick a template…</option>${opts.emailTemplates.map((t) => `<option value="${esc(t.id)}" ${v.emailTemplate?.id === t.id ? 'selected' : ''}>${esc(t.name)} · ${esc(t.slug)}${t.status !== 'active' ? ' (off)' : ''}</option>`).join('')}</select>`, 'The template gets the same variables, plus {{recipient}} and {{title}}.')}</div>
        <label class="row small" style="margin-top:6px"><span class="switch"><input type="checkbox" name="active" ${v.status !== 'disabled' ? 'checked' : ''}><span></span></span>On</label>
        <div class="f-err-general banner bad hidden" style="margin-top:12px"></div>
      </div>
      <aside class="ntf-side"><div class="detail-h" style="margin-top:0">Preview</div><div class="ntf-preview" data-preview></div>
        <p class="small faint" style="margin:8px 0 0">With sample values. People see it in the bell at the top of the app.</p></aside>
    </div>`,
    footer: `${n ? `<button class="btn" data-test style="margin-right:auto">${icon('send')} Send test to me</button>` : ''}<button class="btn" data-close>Cancel</button><button class="btn primary" id="go">${n ? 'Save' : 'Create notification'}</button>`,
    onMount: (el, close) => {
      const $ = (s) => el.querySelector(s);
      const inp = (name) => el.querySelector(`[name=${name}]`);
      let lastField = inp('title');
      let nameTouched = !!n;
      ['title', 'body'].forEach((k) => inp(k).addEventListener('focus', () => { lastField = inp(k); }));
      inp('name').addEventListener('input', () => { nameTouched = true; });

      const ev = () => eventOf(inp('event').value);
      const preview = () => {
        const e = ev();
        const vars = e?.vars || {};
        const [, kind] = LEVELS[inp('level').value] || LEVELS.info;
        const title = fillVars(inp('title').value || e?.label || '', vars, false);
        const body = fillVars(inp('body').value, vars, false);
        $('[data-preview]').innerHTML = `<div class="ntf-item unread lvl-${kind}"><span class="ntf-dot"></span><div class="ntf-txt"><b>${esc(title)}</b>${body ? `<span>${esc(body)}</span>` : ''}<span class="faint small">just now</span></div></div>`;
        const unknown = variablesIn(inp('title').value, inp('body').value).filter((x) => !(x in vars));
        $('[data-vars]').querySelector('.ntf-unknown')?.remove();
        if (unknown.length) $('[data-vars]').insertAdjacentHTML('beforeend', `<span class="ntf-unknown small" style="color:var(--warn)">This event doesn't fill in: ${unknown.map((x) => `{{${esc(x)}}}`).join(', ')}</span>`);
      };
      const onEvent = (fresh) => {
        const e = ev();
        $('[data-edesc]').textContent = e?.description || '';
        $('[data-vars]').innerHTML = Object.entries(e?.vars || {}).map(([k, s]) => `<button type="button" class="btn sm ntf-var" data-var="${esc(k)}" title="e.g. ${esc(s)}">{{${esc(k)}}}</button>`).join('');
        $('[data-subject]').classList.toggle('hidden', !e?.subject);
        $('[data-subject-label]').textContent = e?.subject ? `Also: ${e.subject.toLowerCase()}` : '';
        if (fresh) {
          inp('link').value = e?.link || '';
          inp('level').value = e?.level || 'info';
          if (!nameTouched) inp('name').value = e?.label || '';
        }
        preview();
      };
      const emailWrap = () => $('[data-email-wrap]').classList.toggle('hidden', !inp('sendEmail').checked);

      inp('event').addEventListener('change', () => onEvent(true));
      $('[data-vars]').addEventListener('click', (e) => {
        const b = e.target.closest('[data-var]');
        if (!b) return;
        const f = lastField;
        const ins = `{{${b.dataset.var}}}`;
        const [s, t] = [f.selectionStart ?? f.value.length, f.selectionEnd ?? f.value.length];
        f.value = f.value.slice(0, s) + ins + f.value.slice(t);
        f.focus();
        f.setSelectionRange(s + ins.length, s + ins.length);
        preview();
      });
      el.addEventListener('input', (e) => { if (e.target.matches('[name=title], [name=body]')) preview(); });
      inp('level').addEventListener('change', preview);
      inp('sendEmail').addEventListener('change', emailWrap);
      $('[data-people-q]').addEventListener('input', (e) => {
        const q = e.target.value.trim().toLowerCase();
        el.querySelectorAll('[data-people] [data-name]').forEach((l) => l.classList.toggle('hidden', !!q && !l.dataset.name.includes(q)));
      });
      el.addEventListener('change', (e) => {
        if (e.target.name === 'user') el.querySelector('[data-f=users] > span .faint').textContent = `(${el.querySelectorAll('[name=user]:checked').length} picked)`;
      });
      onEvent(!n);
      emailWrap();

      const body = () => ({
        name: inp('name').value.trim(), event: inp('event').value, title: inp('title').value.trim(), body: inp('body').value.trim(),
        link: inp('link').value.trim(), level: inp('level').value,
        roles: [...el.querySelectorAll('[name=role]:checked')].map((x) => x.value),
        users: [...el.querySelectorAll('[name=user]:checked')].map((x) => x.value),
        notifySubject: inp('notifySubject').checked && !!ev()?.subject, skipActor: inp('skipActor').checked,
        workspace: inp('workspace').value || null, sendEmail: inp('sendEmail').checked, emailTemplate: inp('emailTemplate').value || null,
        status: inp('active').checked ? 'active' : 'disabled',
      });
      const save = async (btn) => {
        const b = body();
        const errs = {};
        if (!b.name) errs.name = ['Give it a name.'];
        if (!b.title) errs.title = ['Write a title.'];
        if (!b.roles.length && !b.users.length && !b.notifySubject) errs.roles = ['Pick who gets this notification.'];
        if (b.sendEmail && !b.emailTemplate) errs.emailTemplate = ['Pick the email template to send.'];
        if (Object.keys(errs).length) { showErrors(el, errs); return null; }
        btn.disabled = true;
        try {
          const saved = await api(n ? `/api/notifications/${n.id}` : '/api/notifications', { method: n ? 'PATCH' : 'POST', body: b });
          return saved;
        } catch (ex) { showErrors(el, ex.errors || {}, ex.errors ? '' : ex.message); return null; } finally { btn.disabled = false; }
      };
      $('#go').addEventListener('click', async (e) => {
        const saved = await save(e.target);
        if (!saved) return;
        close();
        toast(n ? 'Notification saved' : 'Notification created', 'ok');
        load();
      });
      $('[data-test]')?.addEventListener('click', async (e) => {
        const saved = await save(e.target);
        if (saved) { await test(saved); load(); }
      });
      setTimeout(() => (n ? inp('name') : inp('event')).focus(), 0);
    },
  });
}
