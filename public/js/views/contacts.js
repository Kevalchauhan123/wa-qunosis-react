// Contacts: everyone you message on WhatsApp (GET /v1/contacts).
// Add, edit, tag, opt out, import from CSV and export to CSV.
import { api, esc, toast, modal, icon, utc } from '../core.js';
import { listPage, actionButtons, popupMenu, fmtDate } from '../ui/data-table.js';
import { can } from '../auth.js';
import { showErrors, field, tagInput, parseCsv, toCsv, download } from '../ui/forms.js';

const SOURCES = { manual: 'Added by hand', import: 'Imported', whatsapp: 'From WhatsApp', campaign: 'Campaign', api: 'API' };
const MAX_LOAD = 20000;

let list = null;
let rows = [];
let meta = { tags: [], fields: [], total: 0, optedOut: 0 };
let accounts = [];
let selected = [];
let alive = false;
let elRef = null;

const label = (c) => c.name || c.profileName || `+${c.phone}`;

async function fetchAll() {
  const out = [];
  for (let page = 1; out.length < MAX_LOAD; page += 1) {
    const d = await api(`/api/contacts?per-page=1000&page=${page}`); // eslint-disable-line no-await-in-loop
    out.push(...d.items);
    if (page >= d._meta.pageCount) break;
  }
  return out;
}

async function load() {
  try {
    [rows, meta] = await Promise.all([fetchAll(), api('/api/contacts/meta')]);
    list?.setBanner(rows.length >= MAX_LOAD ? `<div class="banner info">${icon('info')}<div><b>Showing the newest ${MAX_LOAD.toLocaleString()} contacts</b>Use search to find older ones.</div></div>` : '');
  } catch (e) {
    list?.setBanner(`<div class="banner bad">${icon('alert')}<div><b>Could not load contacts</b> ${esc(e.message)}</div></div>`);
  }
  if (alive) { list?.refresh(); setSelected([]); }
}

function setSelected(r) {
  selected = r;
  const bar = elRef?.querySelector('[data-bulk]');
  if (!bar) return;
  bar.classList.toggle('hidden', !selected.length);
  bar.querySelector('[data-n]').textContent = `${selected.length} selected`;
}

export async function mount(el) {
  alive = true;
  elRef = el;
  el.innerHTML = '<div class="page"><div class="card"><div class="card-b"><div class="skeleton" style="width:40%"></div><div class="skeleton" style="width:70%;margin-top:10px"></div></div></div></div>';
  try {
    [meta, accounts] = await Promise.all([api('/api/contacts/meta'), api('/api/accounts').then((r) => r.data || []).catch(() => [])]);
  } catch { /* shown by load() */ }
  if (!alive) return;
  list = listPage(el, {
    title: 'Contacts',
    icon: 'users',
    newLabel: 'Add contact',
    onNew: can('contacts.create') ? () => openContact() : null,
    extraActions: `
      ${can('contacts.create') ? `<button class="btn" data-import>${icon('upload')} Import</button>` : ''}
      <button class="btn" data-export title="Download the contacts you see as a CSV file">${icon('download')} Export</button>`,
    selectable: can('contacts.edit'),
    onSelect: (data) => setSelected(data),
    getData: () => rows.map((c) => ({ ...c, label: label(c), tagList: (c.tags || []).join(', '), accountName: c.account?.name || '' })),
    searchText: (c) => `${c.label} ${c.phone} ${c.email || ''} ${c.tagList} ${Object.values(c.fields || {}).join(' ')}`,
    empty: {
      icon: 'users',
      title: 'No contacts yet',
      text: 'Contacts are added when someone messages you on WhatsApp. You can also add them by hand or import a CSV file.',
      actions: can('contacts.create') ? [{ label: 'Import CSV', icon: 'upload', attrs: 'data-empty-act="import"' }] : [],
    },
    onEmptyAction: (a) => a === 'import' && openImport(),
    filters: [
      ...(meta.tags.length ? [{ key: 'tag', label: 'Tag', options: meta.tags.map((t) => [t.name, `${t.name} (${t.count})`]), match: (c, set) => (c.tags || []).some((x) => set.has(x)) }] : []),
      { key: 'opt', label: 'Messaging', options: [['in', 'Can receive campaigns'], ['out', 'Opted out']], get: (c) => (c.optedOut ? 'out' : 'in') },
      { key: 'src', label: 'Source', options: Object.entries(SOURCES), get: (c) => c.source || 'whatsapp' },
      ...(accounts.length > 1 ? [{ key: 'acc', label: 'WhatsApp account', options: accounts.map((a) => [a.uuid, a.label || a.name]), get: (c) => c.account?.id }] : []),
    ],
    initialSort: [{ column: 'createdAt', dir: 'desc' }],
    onRefresh: load,
    onRowClick: (c) => openContact(rows.find((x) => x.id === c.id)),
    columns: [
      { title: 'Name', field: 'label', minWidth: 220, widthGrow: 3, formatter: (cell) => {
        const c = cell.getRow().getData();
        return `<div class="cell-2l"><b>${esc(c.label)}</b><span class="small muted">+${esc(c.phone)}${c.email ? ` · ${esc(c.email)}` : ''}</span></div>`;
      } },
      { title: 'Tags', field: 'tagList', minWidth: 160, widthGrow: 2, headerSort: false, formatter: (cell) => (cell.getRow().getData().tags || []).map((t) => `<span class="pill plain">${esc(t)}</span>`).join(' ') || '<span class="faint">—</span>' },
      { title: 'Status', field: 'optedOut', width: 130, formatter: (cell) => (cell.getValue() ? '<span class="pill bad" title="Won\'t receive campaigns">Opted out</span>' : '<span class="pill ok">Subscribed</span>') },
      { title: 'Source', field: 'source', width: 130, formatter: (cell) => esc(SOURCES[cell.getValue()] || 'From WhatsApp') },
      ...(accounts.length > 1 ? [{ title: 'Account', field: 'accountName', width: 140 }] : []),
      { title: 'Last message from them', field: 'lastInboundAt', width: 170, sorter: (a, b) => Date.parse(utc(a) || 0) - Date.parse(utc(b) || 0), formatter: (cell) => (cell.getValue() ? fmtDate(utc(cell.getValue())) : '<span class="faint">Never</span>') },
      { title: 'Added', field: 'createdAt', width: 150, sorter: (a, b) => Date.parse(utc(a)) - Date.parse(utc(b)), formatter: (cell) => fmtDate(utc(cell.getValue())) },
      { width: 110, actions: () => actionButtons([
        { act: 'chat', icon: 'chat', title: 'Open chat', kind: '' },
        (can('contacts.edit') || can('contacts.delete')) && { act: 'more', icon: 'more', title: 'More', kind: '' },
      ]) },
    ],
    onAction: (act, c, btn) => {
      const full = rows.find((x) => x.id === c.id);
      if (act === 'edit') openContact(full);
      if (act === 'chat') openChat(full);
      if (act === 'more') moreMenu(full, btn);
    },
  });

  // Bulk bar
  el.querySelector('.table-card').insertAdjacentHTML('beforebegin', `<div class="bulk-bar hidden" data-bulk>
    <b data-n></b>
    <button class="btn sm" data-b="addTag">${icon('tag')} Add tag</button>
    <button class="btn sm" data-b="removeTag">Remove tag</button>
    <button class="btn sm" data-b="optOut">Opt out</button>
    <button class="btn sm" data-b="optIn">Opt back in</button>
    ${can('contacts.delete') ? `<button class="btn sm danger" data-b="delete">${icon('trash')} Delete</button>` : ''}
    <button class="btn sm ghost" data-b="clear">Clear</button></div>`);
  el.querySelector('[data-bulk]').addEventListener('click', (e) => {
    const b = e.target.closest('[data-b]');
    if (b) bulk(b.dataset.b);
  });
  el.querySelector('[data-import]')?.addEventListener('click', () => openImport());
  el.querySelector('[data-export]').addEventListener('click', exportCsv);
  load();
}

export function unmount() { alive = false; list?.destroy(); list = null; elRef = null; }

function openChat(c) {
  if (!c) return;
  location.hash = `#/chats/phone:${c.phone}`;
}

function moreMenu(c, anchor) {
  popupMenu(anchor, [
    can('contacts.edit') && { label: 'Edit', icon: 'edit', onClick: () => openContact(c) },
    can('contacts.edit') && (c.optedOut
      ? { label: 'Opt back in', icon: 'check', onClick: () => patch(c, { optedOut: false }, `${label(c)} can receive campaigns again`) }
      : { label: 'Opt out of campaigns', icon: 'x', onClick: () => patch(c, { optedOut: true }, `${label(c)} won't receive campaigns`) }),
    can('contacts.delete') && { divider: true },
    can('contacts.delete') && { label: 'Delete', icon: 'trash', danger: true, onClick: () => confirmDelete([c]) },
  ]);
}

async function patch(c, body, msg) {
  try { await api(`/api/contacts/${c.id}`, { method: 'PATCH', body }); toast(msg, 'ok'); load(); } catch (e) { toast(e.message, 'bad'); }
}

function confirmDelete(list2) {
  const one = list2.length === 1;
  modal({
    title: one ? 'Delete contact?' : `Delete ${list2.length} contacts?`,
    body: `<p style="margin:0">${one ? `<b>${esc(label(list2[0]))}</b> and their chat history` : 'These contacts and their chat history'} will be deleted. This can't be undone.</p>`,
    footer: '<button class="btn" data-close>Cancel</button><button class="btn danger-solid" id="c-del">Delete</button>',
    onMount: (el, close) => el.querySelector('#c-del').addEventListener('click', async (e) => {
      e.target.disabled = true;
      try {
        if (one) await api(`/api/contacts/${list2[0].id}`, { method: 'DELETE' });
        else await api('/api/contacts/bulk', { method: 'POST', body: { ids: list2.map((x) => x.id), action: 'delete' } });
        close(); toast(one ? 'Contact deleted' : `${list2.length} contacts deleted`); load();
      } catch (ex) { toast(ex.message, 'bad'); e.target.disabled = false; }
    }),
  });
}

function bulk(action) {
  if (action === 'clear') { list.table.deselectRow(); return; }
  if (!selected.length) return;
  if (action === 'delete') { confirmDelete(selected); return; }
  const run = async (tag) => {
    try {
      const r = await api('/api/contacts/bulk', { method: 'POST', body: { ids: selected.map((x) => x.id), action, tag } });
      toast(`Updated ${r.count} contact${r.count === 1 ? '' : 's'}`, 'ok');
      load();
    } catch (e) { toast(e.message, 'bad'); }
  };
  if (action !== 'addTag' && action !== 'removeTag') { run(); return; }
  modal({
    title: action === 'addTag' ? `Add a tag to ${selected.length} contacts` : `Remove a tag from ${selected.length} contacts`,
    body: field('tag', 'Tag', `<input class="input" name="tag" maxlength="40" list="bulk-tags" autocomplete="off"><datalist id="bulk-tags">${meta.tags.map((t) => `<option value="${esc(t.name)}">`).join('')}</datalist>`),
    footer: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="t-ok">Apply</button>',
    onMount: (el, close) => {
      const inp = el.querySelector('[name=tag]');
      const go = () => { if (!inp.value.trim()) { showErrors(el, { tag: ['Enter a tag.'] }); return; } close(); run(inp.value.trim()); };
      el.querySelector('#t-ok').addEventListener('click', go);
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      setTimeout(() => inp.focus(), 0);
    },
  });
}

function openContact(c = null) {
  const editable = c ? can('contacts.edit') : can('contacts.create');
  const fields = Object.entries(c?.fields || {});
  const fieldRow = (k = '', v = '') => `<div class="kv-row"><input class="input" data-k placeholder="Field, e.g. city" value="${esc(k)}" maxlength="40" list="cf-names"><input class="input" data-v placeholder="Value" value="${esc(v)}" maxlength="500"><button type="button" class="btn icon-btn ghost" data-rm title="Remove">${icon('x')}</button></div>`;
  modal({
    title: c ? label(c) : 'Add contact',
    wide: true,
    body: `
      ${c ? `<div class="contact-sum">
        <span class="pill ${c.optedOut ? 'bad' : 'ok'}">${c.optedOut ? 'Opted out' : 'Subscribed'}</span>
        <span class="small muted">${esc(SOURCES[c.source] || 'From WhatsApp')} · added ${fmtDate(utc(c.createdAt))}${c.profileName ? ` · WhatsApp name: ${esc(c.profileName)}` : ''}</span>
        <span class="grow"></span><button class="btn sm" data-chat>${icon('chat')} Open chat</button></div>` : ''}
      <div class="grid2">
        ${field('phone', 'WhatsApp number <i class="req">*</i>', `<input class="input" name="phone" inputmode="tel" maxlength="20" value="${c ? `+${esc(c.phone)}` : ''}" placeholder="+91 98765 43210" ${c ? 'disabled' : ''}>`, c ? '' : 'With country code.')}
        ${field('name', 'Name', `<input class="input" name="name" maxlength="120" value="${esc(c?.customName || '')}" placeholder="${esc(c?.profileName || 'e.g. Priya Shah')}">`)}
        ${field('email', 'Email', `<input class="input" name="email" type="email" maxlength="190" value="${esc(c?.email || '')}" placeholder="name@company.com">`)}
        ${!c && accounts.length > 1 ? field('account', 'WhatsApp account', `<select class="input" name="account">${accounts.map((a) => `<option value="${esc(a.uuid)}" ${a.primary ? 'selected' : ''}>${esc(a.label || a.name)}</option>`).join('')}</select>`) : '<div></div>'}
      </div>
      <div class="field" data-f="tags"><span>Tags</span><div data-tags></div><small>Use tags to pick who gets a campaign.</small><small class="f-err"></small></div>
      <div class="field" data-f="fields"><span>Custom fields</span><div data-fields>${fields.map(([k, v]) => fieldRow(k, v)).join('')}</div>
        <datalist id="cf-names">${meta.fields.map((f) => `<option value="${esc(f)}">`).join('')}</datalist>
        <div><button type="button" class="btn sm ghost" data-add-field>${icon('plus')} Add field</button></div><small>Use these in campaign variables, e.g. {{city}}.</small><small class="f-err"></small></div>
      ${field('notes', 'Notes', `<textarea class="input" name="notes" rows="3" maxlength="2000" placeholder="Anything your team should know">${esc(c?.notes || '')}</textarea>`)}
      ${c && can('contacts.edit') ? `<label class="chk"><input type="checkbox" name="optedOut" ${c.optedOut ? 'checked' : ''}> Opted out: don't send campaigns to this contact</label>` : ''}
      <div class="f-err-general banner bad hidden" style="margin-top:12px"></div>`,
    footer: `${c && can('contacts.delete') ? '<button class="btn ghost danger" id="c-delete" style="margin-right:auto">Delete</button>' : ''}<button class="btn" data-close>${editable ? 'Cancel' : 'Close'}</button>${editable ? `<button class="btn primary" id="c-save">${c ? 'Save changes' : 'Add contact'}</button>` : ''}`,
    onMount: (el, close) => {
      const tags = tagInput(el.querySelector('[data-tags]'), c?.tags || [], meta.tags.map((t) => t.name));
      const fbox = el.querySelector('[data-fields]');
      el.querySelector('[data-add-field]').addEventListener('click', () => { fbox.insertAdjacentHTML('beforeend', fieldRow()); fbox.lastElementChild.querySelector('[data-k]').focus(); });
      fbox.addEventListener('click', (e) => { if (e.target.closest('[data-rm]')) e.target.closest('.kv-row').remove(); });
      el.querySelector('[data-chat]')?.addEventListener('click', () => { close(); openChat(c); });
      el.querySelector('#c-delete')?.addEventListener('click', () => { close(); confirmDelete([c]); });
      if (!editable) el.querySelectorAll('input, textarea, select').forEach((x) => { x.disabled = true; });
      const save = el.querySelector('#c-save');
      save?.addEventListener('click', async () => {
        const v = (n) => el.querySelector(`[name=${n}]`)?.value.trim() ?? '';
        const custom = {};
        fbox.querySelectorAll('.kv-row').forEach((r) => {
          const k = r.querySelector('[data-k]').value.trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
          if (k) custom[k] = r.querySelector('[data-v]').value.trim();
        });
        const body = { name: v('name'), email: v('email'), notes: v('notes'), tags: tags.get(), fields: custom };
        if (!c) { body.phone = v('phone'); if (v('account')) body.account = v('account'); }
        if (c && el.querySelector('[name=optedOut]')) body.optedOut = el.querySelector('[name=optedOut]').checked;
        if (!c && body.phone.replace(/\D/g, '').length < 8) return showErrors(el, { phone: ['Enter the WhatsApp number with country code.'] });
        showErrors(el);
        save.disabled = true;
        try {
          if (c) await api(`/api/contacts/${c.id}`, { method: 'PATCH', body });
          else await api('/api/contacts', { method: 'POST', body });
          close();
          toast(c ? 'Contact saved' : 'Contact added', 'ok');
          load();
        } catch (e) {
          showErrors(el, e.errors || {}, e.errors ? '' : e.message);
          save.disabled = false;
        }
      });
      setTimeout(() => el.querySelector(c ? '[name=name]' : '[name=phone]')?.focus(), 0);
    },
  });
}

// ---- CSV import ----
const GUESS = { phone: /^(phone|mobile|whatsapp|number|wa_?id|contact|msisdn|phone_?number|mobile_?number)$/, name: /^(name|full_?name|customer|contact_?name)$/, email: /^(e-?mail|email_?address)$/, tags: /^(tags?|labels?|groups?)$/, notes: /^(notes?|comments?)$/ };
const slug = (h) => String(h).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

function openImport() {
  let parsed = null; // { headers, data }
  modal({
    title: 'Import contacts',
    wide: true,
    body: `
      <div data-step="pick">
        <p class="muted" style="margin-top:0">Upload a CSV file with one contact per row and a header row. A <b>phone</b> column (with country code) is required. Columns called <b>name</b>, <b>email</b>, <b>tags</b> and <b>notes</b> are read as such; any other column becomes a custom field.</p>
        <label class="drop" data-drop><input type="file" accept=".csv,text/csv" hidden>${icon('upload', 'width="26" height="26"')}<b>Choose a CSV file</b><span class="small muted">or drop it here · up to 5,000 rows</span></label>
        <p class="small muted">Only import people who agreed to get WhatsApp messages from you. <a href="#" data-sample>Download a sample file</a></p>
      </div>
      <div data-step="map" class="hidden"></div>
      <div data-step="done" class="hidden"></div>`,
    footer: '<button class="btn" data-close>Cancel</button><button class="btn primary hidden" id="imp-go">Import</button>',
    onMount: (el, close) => {
      const input = el.querySelector('input[type=file]');
      const drop = el.querySelector('[data-drop]');
      el.querySelector('[data-sample]').addEventListener('click', (e) => {
        e.preventDefault();
        download('contacts-sample.csv', toCsv([['phone', 'name', 'email', 'tags', 'city'], ['+919876543210', 'Priya Shah', 'priya@example.com', 'vip;mumbai', 'Mumbai']]));
      });
      const readFile = async (f) => {
        if (!f) return;
        if (f.size > 5 * 1024 * 1024) { toast('That file is over 5 MB.', 'bad'); return; }
        const rowsRaw = parseCsv(await f.text());
        if (rowsRaw.length < 2) { toast('The file needs a header row and at least one contact.', 'bad'); return; }
        const headers = rowsRaw[0].map((h) => h.trim());
        const data = rowsRaw.slice(1);
        if (data.length > 5000) { toast('Import up to 5,000 contacts at a time. Split the file.', 'bad'); return; }
        parsed = { headers, data, file: f.name };
        showMap();
      };
      input.addEventListener('change', () => readFile(input.files[0]));
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('over'));
      drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); readFile(e.dataTransfer.files[0]); });

      const showMap = () => {
        const opts = (h) => {
          const s = slug(h);
          const guess = Object.keys(GUESS).find((k) => GUESS[k].test(s)) || (s ? `field:${s}` : 'skip');
          return `<select class="input" data-col>${['phone', 'name', 'email', 'tags', 'notes'].map((k) => `<option value="${k}" ${guess === k ? 'selected' : ''}>${k[0].toUpperCase() + k.slice(1)}</option>`).join('')}
            ${s ? `<option value="field:${esc(s)}" ${guess === `field:${s}` ? 'selected' : ''}>Custom field: ${esc(s)}</option>` : ''}<option value="skip" ${guess === 'skip' ? 'selected' : ''}>Don't import</option></select>`;
        };
        el.querySelector('[data-step="pick"]').classList.add('hidden');
        const m = el.querySelector('[data-step="map"]');
        m.classList.remove('hidden');
        m.innerHTML = `
          <p style="margin-top:0"><b>${esc(parsed.file)}</b> · ${parsed.data.length.toLocaleString()} rows. Check what each column is:</p>
          <div class="table-scroll map-tbl"><table class="tbl"><thead><tr><th>Column in file</th><th>Import as</th><th>First rows</th></tr></thead><tbody>
            ${parsed.headers.map((h, i) => `<tr><td><b>${esc(h || `(column ${i + 1})`)}</b></td><td style="width:220px">${opts(h)}</td><td class="small muted">${parsed.data.slice(0, 3).map((r) => esc(r[i] || '')).filter(Boolean).join(' · ')}</td></tr>`).join('')}
          </tbody></table></div>
          <div class="grid2" style="margin-top:14px">
            ${accounts.length > 1 ? field('account', 'WhatsApp account', `<select class="input" name="account">${accounts.map((a) => `<option value="${esc(a.uuid)}" ${a.primary ? 'selected' : ''}>${esc(a.label || a.name)}</option>`).join('')}</select>`) : '<div></div>'}
            <div class="field"><span>Add these tags to everyone</span><div data-imp-tags></div></div>
          </div>
          <label class="chk"><input type="checkbox" name="update"> Update contacts that already exist (otherwise they are skipped)</label>
          <div class="f-err-general banner bad hidden" style="margin-top:12px"></div>`;
        m.tags = tagInput(m.querySelector('[data-imp-tags]'), [], meta.tags.map((t) => t.name));
        el.querySelector('#imp-go').classList.remove('hidden');
        el.querySelector('#imp-go').textContent = `Import ${parsed.data.length.toLocaleString()} contacts`;
      };

      const go = el.querySelector('#imp-go');
      go.addEventListener('click', async () => {
        const m = el.querySelector('[data-step="map"]');
        const map = [...m.querySelectorAll('[data-col]')].map((s) => s.value);
        if (!map.includes('phone')) { showErrors(el, {}, 'Pick which column has the phone number.'); return; }
        if (map.filter((x) => x === 'phone').length > 1) { showErrors(el, {}, 'Only one column can be the phone number.'); return; }
        const out = parsed.data.map((r) => {
          const o = {};
          map.forEach((k, i) => {
            const v = (r[i] ?? '').trim();
            if (k === 'skip' || v === '') return;
            if (k === 'tags') o.tags = v.split(/[;|,]/).map((t) => t.trim()).filter(Boolean);
            else if (k.startsWith('field:')) o[k.slice(6)] = v;
            else o[k] = v;
          });
          return o;
        });
        const body = { rows: [], tags: m.tags.get(), update: m.querySelector('[name=update]').checked };
        const acc = m.querySelector('[name=account]')?.value;
        if (acc) body.account = acc;
        go.disabled = true;
        const total = { created: 0, updated: 0, skipped: 0, errors: [] };
        try {
          for (let i = 0; i < out.length; i += 1000) {
            go.textContent = `Importing ${Math.min(i + 1000, out.length).toLocaleString()} / ${out.length.toLocaleString()}…`;
            const r = await api('/api/contacts/import', { method: 'POST', body: { ...body, rows: out.slice(i, i + 1000) } }); // eslint-disable-line no-await-in-loop
            total.created += r.created; total.updated += r.updated; total.skipped += r.skipped;
            total.errors.push(...r.errors.map((x) => ({ ...x, row: x.row + i })));
          }
        } catch (e) {
          showErrors(el, {}, e.message);
          go.disabled = false;
          go.textContent = 'Try again';
          return;
        }
        m.classList.add('hidden');
        go.remove();
        const d = el.querySelector('[data-step="done"]');
        d.classList.remove('hidden');
        d.innerHTML = `<div class="banner ok">${icon('check')}<div><b>Import finished</b>${total.created} added · ${total.updated} updated · ${total.skipped} skipped</div></div>
          ${total.errors.length ? `<p class="small"><b>Rows that were skipped:</b></p><div class="table-scroll map-tbl"><table class="tbl"><thead><tr><th>Row</th><th>Phone</th><th>Problem</th></tr></thead><tbody>${total.errors.slice(0, 100).map((x) => `<tr><td>${x.row}</td><td>${esc(x.phone)}</td><td>${esc(x.error)}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
        el.querySelector('[data-close].btn').textContent = 'Done';
        load();
      });
    },
  });
}

function exportCsv() {
  const data = list.table.getData('active');
  if (!data.length) { toast('Nothing to export'); return; }
  const fieldNames = [...new Set(data.flatMap((c) => Object.keys(c.fields || {})))].sort();
  const out = [['phone', 'name', 'whatsapp_name', 'email', 'tags', 'opted_out', 'source', 'notes', 'added', ...fieldNames],
    ...data.map((c) => [`+${c.phone}`, c.customName || '', c.profileName || '', c.email || '', (c.tags || []).join(';'), c.optedOut ? 'yes' : 'no', c.source || '', c.notes || '', c.createdAt || '', ...fieldNames.map((f) => c.fields?.[f] ?? '')])];
  download(`contacts-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(out));
  toast(`Exported ${data.length} contacts`, 'ok');
}
