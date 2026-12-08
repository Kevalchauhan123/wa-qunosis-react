// Settings → Roles & Permissions, from the API (/v1/roles, /v1/permissions).
import { esc, icon, toast, modal, page } from '../core.js';
import { listPage, actionButtons, fmtDate } from '../ui/data-table.js';
import { authFetch, can } from '../auth.js';
import { utc } from './users.js';

const ACTIONS = [['view', 'View'], ['create', 'Create'], ['edit', 'Edit'], ['delete', 'Delete']];

let list = null;
let root;
// Bumps on every mount/unmount; a load that started under another value stops (you left the page)
let seq = 0;
let rows = [];
let groups = []; // [{ module, label, permissions: [{name, action, label}] }]
let total = 0;

async function loadPermissions() {
  if (groups.length) return;
  groups = await authFetch('/permissions');
  total = groups.reduce((n, g) => n + g.permissions.length, 0);
}

export async function mount(el, { params }) {
  root = el;
  const me = ++seq;
  root.innerHTML = '<div class="page"><div class="card"><div class="card-b"><div class="skeleton" style="width:40%"></div><div class="skeleton" style="width:70%;margin-top:10px"></div></div></div></div>';
  try { await loadPermissions(); } catch (e) {
    root.innerHTML = page({ title: 'Roles & Permissions', body: `<div class="banner bad">${icon('alert')}<div><b>Could not load permissions</b> ${esc(e.message)}</div></div>` });
    return;
  }
  if (me !== seq) return;
  if (params[0] === 'edit' && params[1]) return mountEditor(Number(params[1]));
  return mountList();
}
export function unmount() { seq++; list?.destroy(); list = null; }

// ---------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------
async function load() {
  const me = seq;
  try { rows = await authFetch('/roles'); list?.setBanner(''); } catch (e) {
    list?.setBanner(`<div class="banner bad">${icon('alert')}<div><b>Could not load roles</b> ${esc(e.message)}</div></div>`);
  }
  if (me === seq) list?.refresh();
}

function mountList() {
  list = listPage(root, {
    title: 'Roles & Permissions',
    icon: 'key',
    newLabel: 'New role',
    onNew: can('roles.create') ? () => newRole() : null,
    getData: () => rows.map((r) => ({ ...r, perms: r.permissions.length })),
    searchText: (r) => `${r.name} ${r.slug} ${r.description || ''}`,
    filters: [{ key: 'type', label: 'Type', options: [['system', 'System'], ['custom', 'Custom']], get: (r) => (r.is_system ? 'system' : 'custom') }],
    initialSort: [{ column: 'perms', dir: 'desc' }],
    onRefresh: load,
    columns: [
      { title: 'Role', field: 'name', minWidth: 240, widthGrow: 2, formatter: (c) => {
        const r = c.getRow().getData();
        return `<div class="cell-2l"><a href="#/roles/edit/${r.id}" class="bs-title">${esc(r.name)}</a><span class="small muted">${esc(r.description || '—')}</span></div>`;
      } },
      { title: 'Type', field: 'is_system', width: 120, formatter: (c) => (c.getValue() ? `<span class="pill plain">${icon('lock', 'width="11" height="11"')} System</span>` : '<span class="pill info">Custom</span>') },
      { title: 'Users', field: 'users_count', width: 100, sorter: 'number', formatter: (c) => `<a href="#/users" class="bs-title">${c.getValue()}</a>` },
      { title: 'Permissions', field: 'perms', width: 220, sorter: 'number', formatter: (c) => {
        const pct = total ? Math.round((c.getValue() / total) * 100) : 0;
        return `<div class="perm-bar"><i style="width:${pct}%"></i></div><span class="small muted">${c.getValue()} of ${total}</span>`;
      } },
      { title: 'Updated', field: 'updated_at', width: 170, sorter: (a, b) => Date.parse(utc(a)) - Date.parse(utc(b)), formatter: (c) => fmtDate(utc(c.getValue())) },
      { width: 160, actions: (r) => actionButtons([
        can('roles.create') && { act: 'copy', icon: 'copy', title: 'Duplicate', kind: 'info' },
        { act: 'edit', icon: r.is_system || !can('roles.edit') ? 'eye' : 'edit', title: r.is_system || !can('roles.edit') ? 'View' : 'Edit', kind: 'ok' },
        !r.is_system && can('roles.delete') && { act: 'delete', icon: 'trash', title: 'Delete', kind: 'bad' },
      ]) },
    ],
    onAction: async (act, r) => {
      if (act === 'edit') location.hash = `#/roles/edit/${r.id}`;
      if (act === 'copy') {
        try {
          const c = await authFetch('/roles', { method: 'POST', body: { name: `${r.name} (copy)`.slice(0, 80), description: r.description, permissions: r.permissions } });
          toast(`Created "${c.name}"`, 'ok');
          load();
        } catch (e) { toast(e.errors ? Object.values(e.errors).flat().join(' ') : e.message, 'bad'); }
      }
      if (act === 'delete') {
        if (r.users_count) return toast(`${r.users_count} user${r.users_count > 1 ? 's have' : ' has'} this role. Move them to another role first.`, 'bad');
        modal({
          title: 'Delete role?',
          body: `<p style="margin:0">Delete the <b>${esc(r.name)}</b> role? This can't be undone.</p>`,
          footer: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="r-del">Delete</button>',
          onMount: (el, close) => el.querySelector('#r-del').addEventListener('click', async () => {
            try { await authFetch(`/roles/${r.id}`, { method: 'DELETE' }); close(); toast('Role deleted'); load(); } catch (e) { toast(e.message, 'bad'); }
          }),
        });
      }
    },
  });
  load();
}

function newRole() {
  modal({
    title: 'New role',
    body: `<label class="field"><span>Role name <i class="req">*</i></span><input class="input" name="name" maxlength="80" placeholder="e.g. Support Agent"></label>
      <label class="field"><span>Description</span><input class="input" name="description" maxlength="255" placeholder="What this role is for"></label>
      <p class="small muted" style="margin:0">You'll pick the permissions on the next screen. It starts with "View chats".</p>`,
    footer: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="r-create">Create role</button>',
    onMount: (el, close) => {
      const go = async () => {
        const name = el.querySelector('[name=name]').value.trim();
        if (!name) return toast('Enter a role name', 'bad');
        try {
          const r = await authFetch('/roles', { method: 'POST', body: { name, description: el.querySelector('[name=description]').value.trim() || null, permissions: ['chats.view'] } });
          close();
          location.hash = `#/roles/edit/${r.id}`;
        } catch (e) { toast(e.errors ? Object.values(e.errors).flat().join(' ') : e.message, 'bad'); }
      };
      el.querySelector('#r-create').addEventListener('click', go);
      el.querySelector('[name=name]').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      setTimeout(() => el.querySelector('[name=name]').focus(), 0);
    },
  });
}

// ---------------------------------------------------------------------------
// Editor: permission matrix, saved with an explicit button
// ---------------------------------------------------------------------------
async function mountEditor(id) {
  const me = seq;
  let R;
  try { R = await authFetch(`/roles/${id}`); } catch (e) {
    root.innerHTML = page({ title: 'Role not found', back: { href: '#/roles', label: 'Back' }, body: `<div class="empty">${icon('key')}<h4>${esc(e.message)}</h4><a href="#/roles">Back to roles</a></div>` });
    return;
  }
  if (me !== seq) return;
  const locked = R.is_system || !can('roles.edit');
  const perms = new Set(R.permissions);
  let dirty = false;
  const has = (m, a) => perms.has(`${m}.${a}`);
  const exists = (m, a) => groups.find((g) => g.module === m)?.permissions.some((p) => p.action === a);

  root.innerHTML = page({
    back: { href: '#/roles', label: 'Back to roles' },
    title: `<span id="r-title">${esc(R.name)}</span>`,
    sub: `${R.is_system ? `<span class="pill plain">${icon('lock', 'width="11" height="11"')} System role · read-only</span>` : '<span class="pill info">Custom role</span>'} <span class="small faint">Updated ${esc(fmtDate(utc(R.updated_at)))}</span>`,
    actions: `<span class="small muted">${R.users_count} user${R.users_count === 1 ? '' : 's'} with this role</span>${locked ? '' : '<button class="btn primary" id="r-save" disabled>Save changes</button>'}`,
    body: `
      <div class="card" style="margin-bottom:16px"><div class="card-b grid2">
        <label class="field" style="margin:0"><span>Role name</span><input class="input" data-r="name" maxlength="80" value="${esc(R.name)}" ${locked ? 'disabled' : ''}></label>
        <label class="field" style="margin:0"><span>Description</span><input class="input" data-r="description" maxlength="255" value="${esc(R.description || '')}" ${locked ? 'disabled' : ''}></label>
      </div></div>
      <div class="card">
        <div class="card-h"><h3>Permissions</h3><span class="small muted" id="r-count"></span><div class="grow"></div>
          ${locked ? '' : '<button class="btn sm" data-preset="none">Clear all</button><button class="btn sm" data-preset="view">View only</button><button class="btn sm" data-preset="all">Select all</button>'}</div>
        <div class="table-scroll"><table class="tbl perm-tbl">
          <thead><tr><th>Area</th>${ACTIONS.map(([a, l]) => `<th class="c">${locked ? l : `<label class="chk"><input type="checkbox" data-col="${a}"> ${l}</label>`}</th>`).join('')}<th class="c">All</th></tr></thead>
          <tbody>${groups.map((g) => `<tr>
            <td><b>${esc(g.permissions[0]?.label.replace(/^\w+\s/, '') || g.module)}</b><div class="small muted">${esc(g.label || '')}</div></td>
            ${ACTIONS.map(([a]) => `<td class="c">${exists(g.module, a) ? `<input type="checkbox" class="perm" data-m="${g.module}" data-a="${a}" ${locked ? 'disabled' : ''}>` : '—'}</td>`).join('')}
            <td class="c"><input type="checkbox" data-row="${g.module}" ${locked ? 'disabled' : ''}></td></tr>`).join('')}</tbody>
        </table></div>
        <div class="card-b small muted" style="border-top:1px solid var(--line-2)">${R.is_system ? 'Platform Owner always has every permission.' : 'Create, Edit and Delete also turn on View. Turning off View turns off the rest for that area.'}</div>
      </div>`,
  });

  const save = root.querySelector('#r-save');
  const changed = () => { dirty = true; if (save) save.disabled = false; sync(); };
  const setArea = (m, list2) => { ACTIONS.forEach(([a]) => perms.delete(`${m}.${a}`)); list2.forEach((a) => exists(m, a) && perms.add(`${m}.${a}`)); };
  const toggle = (m, a, on) => {
    if (on) { perms.add(`${m}.${a}`); perms.add(`${m}.view`); } else if (a === 'view') setArea(m, []); else perms.delete(`${m}.${a}`);
  };
  function sync() {
    root.querySelectorAll('.perm').forEach((x) => { x.checked = has(x.dataset.m, x.dataset.a); });
    root.querySelectorAll('[data-row]').forEach((x) => {
      const avail = ACTIONS.filter(([a]) => exists(x.dataset.row, a)).length;
      const n = ACTIONS.filter(([a]) => has(x.dataset.row, a)).length;
      x.checked = n === avail; x.indeterminate = n > 0 && n < avail;
    });
    root.querySelectorAll('[data-col]').forEach((x) => {
      const n = groups.filter((g) => has(g.module, x.dataset.col)).length;
      x.checked = n === groups.length; x.indeterminate = n > 0 && n < groups.length;
    });
    root.querySelector('#r-count').textContent = `${perms.size} of ${total} turned on`;
  }

  root.querySelectorAll('[data-r]').forEach((x) => x.addEventListener('input', () => { root.querySelector('#r-title').textContent = x.dataset.r === 'name' ? (x.value || 'Untitled role') : root.querySelector('#r-title').textContent; changed(); }));
  root.querySelectorAll('.perm').forEach((x) => x.addEventListener('change', () => { toggle(x.dataset.m, x.dataset.a, x.checked); changed(); }));
  root.querySelectorAll('[data-row]').forEach((x) => x.addEventListener('change', () => { setArea(x.dataset.row, x.checked ? ACTIONS.map(([a]) => a) : []); changed(); }));
  root.querySelectorAll('[data-col]').forEach((x) => x.addEventListener('change', () => { groups.forEach((g) => exists(g.module, x.dataset.col) && toggle(g.module, x.dataset.col, x.checked)); changed(); }));
  root.querySelectorAll('[data-preset]').forEach((x) => x.addEventListener('click', () => {
    const p = x.dataset.preset;
    groups.forEach((g) => setArea(g.module, p === 'all' ? ACTIONS.map(([a]) => a) : p === 'view' ? ['view'] : []));
    changed();
  }));
  save?.addEventListener('click', async () => {
    const name = root.querySelector('[data-r=name]').value.trim();
    if (!name) return toast('Enter a role name', 'bad');
    save.disabled = true;
    save.textContent = 'Saving…';
    try {
      const r = await authFetch(`/roles/${R.id}`, { method: 'PATCH', body: { name, description: root.querySelector('[data-r=description]').value.trim() || null, permissions: [...perms] } });
      dirty = false;
      toast(`Saved "${r.name}"`, 'ok');
      save.textContent = 'Saved';
    } catch (e) {
      toast(e.errors ? Object.values(e.errors).flat().join(' ') : e.message, 'bad');
      save.disabled = false;
      save.textContent = 'Save changes';
    }
  });
  // Warn before leaving with unsaved changes
  const guard = (e) => {
    if (!dirty || me !== seq) { window.removeEventListener('beforeunload', guard); return; }
    e.preventDefault();
  };
  window.addEventListener('beforeunload', guard);
  sync();
}
