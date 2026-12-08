// Audit log: who did what, and when (GET /v1/audit). Server-side filters and paging.
import { api, page, esc, icon, utc, errorBox, modal, toast } from '../core.js';
import { fmtDate } from '../ui/data-table.js';
import { toCsv, download } from '../ui/forms.js';

let alive = false;
const f = { q: '', area: '', user: '', from: '', to: '', page: 1 };

export async function mount(el) {
  alive = true;
  let meta = { areas: [], users: [] };
  try { meta = await api('/api/audit/meta'); } catch { /* filters stay empty */ }
  if (!alive) return;
  el.innerHTML = page({
    actions: `<button class="btn" data-export title="Download what the filters show (up to 5,000 rows)">${icon('download')} Export</button>`,
    body: `
      <div class="filter-row">
        <div class="input-icon">${icon('search')}<input class="input" data-k="q" placeholder="Search what happened…" value="${esc(f.q)}"></div>
        <select class="input" data-k="area"><option value="">Everything</option>${meta.areas.map((a) => `<option value="${esc(a.key)}" ${f.area === a.key ? 'selected' : ''}>${esc(a.label)}</option>`).join('')}</select>
        <select class="input" data-k="user"><option value="">Anyone</option>${meta.users.map((u) => `<option value="${esc(u.id)}" ${f.user === u.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>
        <label class="date-f"><span>From</span><input class="input" type="date" data-k="from" value="${esc(f.from)}"></label>
        <label class="date-f"><span>To</span><input class="input" type="date" data-k="to" value="${esc(f.to)}"></label>
        <button class="btn ghost" data-clear>Clear</button>
      </div>
      <div class="card"><div data-list><div class="card-b"><span class="spinner"></span></div></div></div>`,
  });
  let t;
  el.querySelectorAll('[data-k]').forEach((x) => x.addEventListener(x.tagName === 'INPUT' && x.type !== 'date' ? 'input' : 'change', () => {
    clearTimeout(t);
    t = setTimeout(() => { f[x.dataset.k] = x.value.trim(); f.page = 1; load(el); }, x.type === 'search' || x.dataset.k === 'q' ? 300 : 0);
  }));
  el.querySelector('[data-clear]').addEventListener('click', () => {
    Object.assign(f, { q: '', area: '', user: '', from: '', to: '', page: 1 });
    el.querySelectorAll('[data-k]').forEach((x) => { x.value = ''; });
    load(el);
  });
  el.querySelector('[data-export]').addEventListener('click', (e) => exportCsv(e.currentTarget));
  load(el);
}

export function unmount() { alive = false; }

const query = (extra = {}) => {
  const q = new URLSearchParams();
  Object.entries({ ...f, ...extra }).forEach(([k, v]) => { if (v) q.set(k, v); });
  return q;
};

async function load(el) {
  const box = el.querySelector('[data-list]');
  box.style.opacity = '.6';
  let d;
  try { d = await api(`/api/audit?${query({ 'per-page': 50 })}`); } catch (e) { box.innerHTML = `<div class="card-b">${errorBox(e, 'Could not load the audit log')}</div>`; box.style.opacity = ''; return; }
  if (!alive || !box.isConnected) return;
  box.style.opacity = '';
  const m = d._meta;
  if (!d.items.length) {
    box.innerHTML = `<div class="card-b muted" style="padding:40px;text-align:center">${f.q || f.area || f.user || f.from || f.to ? 'Nothing matches these filters.' : 'Nothing has been recorded yet.'}</div>`;
    return;
  }
  box.innerHTML = `<div class="table-scroll"><table class="tbl audit-tbl"><thead><tr><th style="width:170px">When</th><th style="width:180px">Who</th><th style="width:140px">Area</th><th>What happened</th></tr></thead><tbody>
    ${d.items.map((a, i) => `<tr data-i="${i}" class="clickable"><td class="small">${fmtDate(utc(a.time))}</td><td><b>${esc(a.user?.name || 'System')}</b></td>
      <td><span class="pill plain">${esc(a.area || a.entityType || '')}</span></td><td>${esc(a.summary)}</td></tr>`).join('')}
  </tbody></table></div>
  <div class="row" style="justify-content:flex-end;padding:10px 16px;gap:8px"><span class="small muted">Page ${m.currentPage} of ${Math.max(1, m.pageCount)} · ${m.totalCount.toLocaleString()} entries</span>
    <button class="btn sm" data-pg="${f.page - 1}" ${f.page <= 1 ? 'disabled' : ''}>${icon('left')}</button><button class="btn sm" data-pg="${f.page + 1}" ${f.page >= m.pageCount ? 'disabled' : ''}>${icon('right')}</button></div>`;
  box.querySelectorAll('[data-pg]').forEach((b) => b.addEventListener('click', () => { f.page = Number(b.dataset.pg); load(el); }));
  box.querySelectorAll('tr[data-i]').forEach((tr) => tr.addEventListener('click', () => details(d.items[Number(tr.dataset.i)])));
}

function details(a) {
  const rows = [['When', fmtDate(utc(a.time))], ['Who', a.user?.name || 'System'], ['Action', a.action], ['Area', a.area || ''], ['Item', a.entityType ? `${a.entityType}${a.entityId ? ` · ${a.entityId}` : ''}` : ''], ['IP address', a.ip || ''], ['Browser / app', a.userAgent || '']];
  const metaRows = a.meta && typeof a.meta === 'object' && Object.keys(a.meta).length ? `<pre class="small">${esc(JSON.stringify(a.meta, null, 2))}</pre>` : '';
  modal({
    title: a.summary,
    body: `<table class="tbl kv-tbl">${rows.filter(([, v]) => v).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>${metaRows ? `<div class="field" style="margin-top:12px"><span>Details</span>${metaRows}</div>` : ''}`,
    footer: '<button class="btn" data-close>Close</button>',
  });
}

async function exportCsv(btn) {
  btn.disabled = true;
  const out = [['time_utc', 'user', 'area', 'action', 'summary', 'ip']];
  try {
    for (let p = 1; p <= 25; p += 1) {
      const d = await api(`/api/audit?${query({ 'per-page': 200, page: p })}`); // eslint-disable-line no-await-in-loop
      d.items.forEach((a) => out.push([a.time, a.user?.name || 'System', a.area || '', a.action, a.summary, a.ip || '']));
      if (p >= d._meta.pageCount) break;
    }
    download(`audit-log-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(out));
  } catch (e) { toast(e.message, 'bad'); }
  btn.disabled = false;
}
