// Quick replies: saved answers. In a chat, type "/" and the shortcut.
import { api, esc, toast, modal, utc } from '../core.js';
import { listPage, actionButtons, fmtDate } from '../ui/data-table.js';
import { can } from '../auth.js';
import { showErrors, field } from '../ui/forms.js';

let list = null;
let rows = [];
let alive = false;

async function load() {
  try { rows = (await api('/api/quick-replies')).data; list?.setBanner(''); } catch (e) { list?.setBanner(`<div class="banner bad"><div><b>Could not load quick replies</b> ${esc(e.message)}</div></div>`); }
  if (alive) list?.refresh();
}

export function mount(el) {
  alive = true;
  const edit = can('chats.edit');
  list = listPage(el, {
    title: 'Quick replies',
    icon: 'zap',
    newLabel: 'New quick reply',
    onNew: edit ? () => open() : null,
    getData: () => rows,
    searchText: (r) => `${r.shortcut} ${r.title} ${r.body}`,
    empty: { icon: 'zap', title: 'No quick replies yet', text: 'Save answers you send often. In a chat, type <b>/</b> and the shortcut to drop one in.' },
    initialSort: [{ column: 'shortcut', dir: 'asc' }],
    onRefresh: load,
    onRowClick: edit ? (r) => open(rows.find((x) => x.id === r.id)) : null,
    columns: [
      { title: 'Shortcut', field: 'shortcut', width: 170, formatter: (c) => `<code>/${esc(c.getValue())}</code>` },
      { title: 'Title', field: 'title', width: 200, formatter: (c) => esc(c.getValue() || '') },
      { title: 'Message', field: 'body', minWidth: 260, widthGrow: 3, formatter: (c) => `<span class="small muted clamp-2">${esc(c.getValue())}</span>` },
      { title: 'Updated', field: 'updatedAt', width: 150, formatter: (c) => fmtDate(utc(c.getValue())) },
      ...(edit ? [{ width: 110, actions: () => actionButtons([{ act: 'edit', icon: 'edit', title: 'Edit', kind: 'ok' }, { act: 'del', icon: 'trash', title: 'Delete', kind: 'bad' }]) }] : []),
    ],
    onAction: (act, r) => {
      const full = rows.find((x) => x.id === r.id);
      if (act === 'edit') open(full);
      if (act === 'del') remove(full);
    },
  });
  load();
}

export function unmount() { alive = false; list?.destroy(); list = null; }

function remove(r) {
  modal({
    title: 'Delete quick reply?',
    body: `<p style="margin:0"><code>/${esc(r.shortcut)}</code> will be removed for everyone in your team.</p>`,
    footer: '<button class="btn" data-close>Cancel</button><button class="btn danger-solid" id="go">Delete</button>',
    onMount: (el, close) => el.querySelector('#go').addEventListener('click', async () => {
      try { await api(`/api/quick-replies/${r.id}`, { method: 'DELETE' }); close(); toast('Deleted'); load(); } catch (e) { toast(e.message, 'bad'); }
    }),
  });
}

function open(r = null) {
  modal({
    title: r ? 'Edit quick reply' : 'New quick reply',
    body: `<div class="grid2">
        ${field('shortcut', 'Shortcut <i class="req">*</i>', `<div class="prefix-input"><span>/</span><input class="input" name="shortcut" maxlength="30" value="${esc(r?.shortcut || '')}" placeholder="price"></div>`, 'Letters, numbers, dash or underscore.')}
        ${field('title', 'Title', `<input class="input" name="title" maxlength="100" value="${esc(r?.title || '')}" placeholder="Price list">`)}
      </div>
      ${field('body', 'Message <i class="req">*</i>', `<textarea class="input" name="body" rows="6" maxlength="4096" placeholder="Hi! Here is our price list…">${esc(r?.body || '')}</textarea>`, 'WhatsApp formatting works: *bold*, _italic_.')}
      <div class="f-err-general banner bad hidden"></div>`,
    footer: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="go">${r ? 'Save' : 'Create'}</button>`,
    onMount: (el, close) => {
      const sc = el.querySelector('[name=shortcut]');
      sc.addEventListener('input', () => { sc.value = sc.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''); });
      el.querySelector('#go').addEventListener('click', async (e) => {
        const body = { shortcut: sc.value.trim(), title: el.querySelector('[name=title]').value.trim(), body: el.querySelector('[name=body]').value.trim() };
        const errs = {};
        if (!body.shortcut) errs.shortcut = ['Enter a shortcut.'];
        if (!body.body) errs.body = ['Write the message.'];
        if (Object.keys(errs).length) return showErrors(el, errs);
        e.target.disabled = true;
        try {
          if (r) await api(`/api/quick-replies/${r.id}`, { method: 'PATCH', body });
          else await api('/api/quick-replies', { method: 'POST', body });
          close(); toast('Saved', 'ok'); load();
        } catch (ex) { showErrors(el, ex.errors || {}, ex.errors ? '' : ex.message); e.target.disabled = false; }
        return null;
      });
      setTimeout(() => sc.focus(), 0);
    },
  });
}
