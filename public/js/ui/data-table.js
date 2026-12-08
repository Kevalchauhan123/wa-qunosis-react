// Shared listing page built on Tabulator: header (title, search, New, filter,
// refresh) + table with paging. Used by Bot Studio, Flows, Templates, WhatsApp accounts and Phone numbers.
import { TabulatorFull as Tabulator } from '/vendor/tabulator.js';
import { esc, icon, page, emptyState, toast, utc } from '../core.js';

export const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', {
  day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', hour12: true,
}).replace(/\b(am|pm)\b/, (m) => m.toUpperCase()) : '—');

// Round action buttons for the last column. items: [{ act, icon, title, kind }]
export const actionButtons = (items) => `<div class="row-actions">${items.filter(Boolean).map((a) => `<button class="round-btn ${a.kind || ''}" data-act="${a.act}" title="${esc(a.title)}">${icon(a.icon)}</button>`).join('')}</div>`;

// Small popup menu anchored to an element. items: [{ label, icon, danger, onClick }]
export function popupMenu(anchor, items) {
  document.querySelector('.ctx-menu')?.remove();
  const m = document.createElement('div');
  m.className = 'ctx-menu';
  m.style.width = '220px';
  m.innerHTML = items.filter(Boolean).map((it, i) => (it.divider ? '<hr>' : `<button data-i="${i}" class="${it.danger ? 'danger' : ''}" ${it.disabled ? 'disabled' : ''}>${it.icon ? icon(it.icon) : ''}${esc(it.label)}</button>`)).join('');
  const r = anchor.getBoundingClientRect();
  document.body.append(m);
  const left = Math.min(window.innerWidth - m.offsetWidth - 8, r.right - m.offsetWidth);
  const top = r.bottom + 4 + m.offsetHeight > window.innerHeight ? r.top - m.offsetHeight - 4 : r.bottom + 4;
  m.style.left = `${Math.max(8, left)}px`;
  m.style.top = `${Math.max(8, top)}px`;
  const close = () => { m.remove(); document.removeEventListener('pointerdown', away, true); };
  const away = (e) => { if (!m.contains(e.target)) close(); };
  setTimeout(() => document.addEventListener('pointerdown', away, true), 0);
  m.addEventListener('click', (e) => {
    const b = e.target.closest('[data-i]');
    if (!b || b.disabled) return;
    close();
    items.filter(Boolean)[Number(b.dataset.i)].onClick?.();
  });
}

const PAGE_SIZES = [20, 30, 50];

// Page numbers to show: all when few, else first, last and a window round the current one
function pageList(pg, max) {
  if (max <= 7) return Array.from({ length: max }, (_, i) => i + 1);
  const start = Math.max(2, Math.min(pg - 1, max - 4));
  const end = Math.min(max - 1, Math.max(pg + 1, 5));
  const out = [1];
  if (start > 2) out.push('…');
  for (let i = start; i <= end; i += 1) out.push(i);
  if (end < max - 1) out.push('…');
  out.push(max);
  return out;
}

/**
 * Render a listing page into el.
 * opts: { title, icon, sub, newLabel, onNew, newHtml, extraActions, filters: [{ key, label, options: [[value, label]], get(row) }],
 *         columns, getData(): rows, searchText(row), empty: { icon, title, text }, onAction(act, row, event), banner,
 *         onSync(): Promise<string|void> (adds a "Sync" button that reads from Meta; resolve with a message to show),
 *         onRowClick(row) (click anywhere on a row except its links and buttons) }
 * returns { refresh(), destroy(), setBanner(html), setSynced(utcString), el }
 */
export function listPage(el, opts) {
  const filterState = Object.fromEntries((opts.filters || []).map((f) => [f.key, new Set()]));
  let q = '';
  el.classList.add('list-fill');
  el.innerHTML = page({
    title: `<span class="row" style="gap:10px">${icon(opts.icon, 'width="22" height="22"')}${esc(opts.title)}</span>`,
    sub: '',
    actions: `
      <div class="search-box" data-search><button type="button" class="search-toggle" data-search-open title="Search" aria-label="Search">${icon('search')}</button><input class="input" data-q placeholder="Search ${esc(opts.title.toLowerCase())}…" tabindex="-1"></div>
      ${opts.onSync ? `<button class="btn" data-sync title="Read the latest from WhatsApp (Meta) and save it here">${icon('refresh')} Sync</button>` : ''}
      ${opts.extraActions || ''}
      ${opts.onNew ? `<button class="btn primary" data-new>${icon('plus')} ${esc(opts.newLabel || 'New')}</button>` : ''}
      ${(opts.filters || []).length ? `<div class="pop-wrap">
        <button class="btn icon-btn" data-filter title="Filter">${icon('filter')}<span class="badge-dot hidden" data-fcount></span></button>
        <div class="popover hidden" data-fpop></div></div>` : ''}
      ${opts.onSync ? '' : `<button class="btn icon-btn" data-refresh title="Refresh">${icon('refresh')}</button>`}`,
    body: '<div data-banner></div><div class="card table-card"><div data-table></div><div class="lp-foot" data-foot></div></div>',
  });
  const $ = (s) => el.querySelector(s);

  const filtered = () => {
    const needle = q.trim().toLowerCase();
    return opts.getData().filter((row) => (!needle || (opts.searchText?.(row) || JSON.stringify(row)).toLowerCase().includes(needle))
      && (opts.filters || []).every((f) => !filterState[f.key].size || (f.match ? f.match(row, filterState[f.key]) : filterState[f.key].has(String(f.get(row))))));
  };
  const emptyHtml = () => {
    const any = opts.getData().length;
    const e = opts.empty || {};
    if (any) {
      return emptyState({ compact: true, icon: 'search', title: `No ${opts.title.toLowerCase()} match`, text: 'Try another search or clear the filters.',
        actions: [{ label: 'Clear search', icon: 'x', attrs: 'data-empty-clear' }] });
    }
    return emptyState({
      icon: e.icon || opts.icon, title: e.title || 'Nothing here yet', text: e.text || '', steps: e.steps || [],
      actions: [opts.onNew && { label: opts.newLabel || 'New', icon: 'plus', primary: true, attrs: 'data-empty-new' }, ...(e.actions || [])],
    });
  };

  const columns = opts.columns.map((c) => (c.actions ? {
    title: '', field: c.field || 'id', width: c.width || 170, minWidth: c.width || 170, headerSort: false, hozAlign: 'right', cssClass: 'cell-actions',
    formatter: (cell) => c.actions(cell.getRow().getData()),
    cellClick: (e, cell) => {
      const btn = e.target.closest('[data-act]');
      if (btn) opts.onAction?.(btn.dataset.act, cell.getRow().getData(), btn);
    },
  } : c));

  const table = new Tabulator($('[data-table]'), {
    data: filtered(),
    index: 'id',
    layout: 'fitColumns',
    placeholder: emptyHtml,
    height: '100%',
    pagination: true,
    paginationSize: PAGE_SIZES[0],
    initialSort: opts.initialSort || [{ column: 'updatedAt', dir: 'desc' }],
    // Phones: columns keep a readable width and the table scrolls sideways instead of squashing them
    columnDefaults: { headerSortTristate: false, resizable: false, vertAlign: 'middle', ...(matchMedia('(max-width: 760px)').matches ? { minWidth: 120 } : {}) },
    // selectable: checkboxes pick rows (clicking a row still opens it)
    ...(opts.selectable ? { selectableRows: 'highlight' } : {}),
    columns: [opts.selectable
      ? { formatter: 'rowSelection', titleFormatter: 'rowSelection', titleFormatterParams: { rowRange: 'active' }, width: 48, minWidth: 48, headerSort: false, hozAlign: 'center', headerHozAlign: 'center', cssClass: 'cell-select',
        // the whole cell toggles, not just the small box
        cellClick: (e, cell) => { if (e.target.tagName !== 'INPUT') cell.getRow().toggleSelect(); } }
      : { title: '#', formatter: 'rownum', width: 60, minWidth: 60, headerSort: false }, ...columns],
  });
  if (opts.selectable) table.on('rowSelectionChanged', () => opts.onSelect?.(table.getSelectedData()));
  table.on('cellClick', (e, cell) => {
    const link = e.target.closest('[data-open]');
    if (link) { e.preventDefault(); opts.onAction?.('edit', table.getRow(link.dataset.open)?.getData(), link); return; }
    if (opts.onRowClick && !e.target.closest('a, button, input, select, .cell-actions, .cell-select')) opts.onRowClick(cell.getRow().getData());
  });
  if (opts.onRowClick) el.classList.add('rows-clickable');

  // Pagination footer (our own UI; Tabulator's footer is hidden in CSS)
  const foot = $('[data-foot]');
  const renderFoot = () => {
    const total = table.getDataCount();
    const size = table.getPageSize() || PAGE_SIZES[0];
    const pg = table.getPage() || 1;
    const max = Math.max(1, table.getPageMax() || 1);
    const from = total ? (pg - 1) * size + 1 : 0;
    const to = Math.min(pg * size, total);
    foot.innerHTML = `
      <div class="lp-pill lp-pages">
        <button class="lp-nav" data-pg="${pg - 1}" ${pg <= 1 ? 'disabled' : ''} title="Previous page">${icon('left')}</button>
        ${pageList(pg, max).map((n) => (n === '…' ? '<span class="lp-gap">…</span>' : `<button class="lp-num${n === pg ? ' active' : ''}" data-pg="${n}">${n}</button>`)).join('')}
        <button class="lp-nav next" data-pg="${pg + 1}" ${pg >= max ? 'disabled' : ''} title="Next page">${icon('right')}</button>
      </div>
      <div class="lp-pill lp-sizes">
        ${PAGE_SIZES.map((n) => `<button class="lp-size${n === size ? ' active' : ''}" data-size="${n}">${n}${n === size ? ' Items' : ''}</button>`).join('')}
        <span class="lp-sep"></span>
        <span class="lp-count">Showing ${from}-${to}/${total}</span>
      </div>`;
  };
  foot.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.pg) table.setPage(Number(b.dataset.pg));
    if (b.dataset.size) table.setPageSize(Number(b.dataset.size));
  });
  table.on('tableBuilt', renderFoot);
  table.on('pageLoaded', renderFoot);
  table.on('dataProcessed', renderFoot);
  table.on('pageSizeChanged', renderFoot);

  const refresh = () => table.setData(filtered());
  $('[data-q]').addEventListener('input', (e) => { q = e.target.value; refresh(); });
  // Search starts as an icon; clicking it slides the box open. It closes again when empty and left.
  const box = $('[data-search]');
  const input = $('[data-q]');
  const openSearch = () => { box.classList.add('open'); input.tabIndex = 0; setTimeout(() => input.focus(), 50); };
  const closeSearch = () => { if (!input.value) { box.classList.remove('open'); input.tabIndex = -1; } };
  $('[data-search-open]').addEventListener('click', () => (box.classList.contains('open') && !input.value ? closeSearch() : openSearch()));
  input.addEventListener('blur', () => setTimeout(closeSearch, 120));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { input.value = ''; q = ''; refresh(); input.blur(); closeSearch(); }
  });
  // Buttons inside the empty state. Bound to this page's own element: `el` is the shared
  // #view container, so a listener there would outlive the page and fire on other pages.
  el.querySelector('.page').addEventListener('click', (e) => {
    if (e.target.closest('[data-empty-new]')) opts.onNew?.(e.target.closest('[data-empty-new]'));
    else if (e.target.closest('[data-empty-clear]')) {
      q = ''; $('[data-q]').value = ''; closeSearch();
      Object.values(filterState).forEach((x) => x.clear());
      el.querySelectorAll('[data-fk]').forEach((c) => { c.checked = false; });
      el.querySelector('[data-fcount]')?.classList.add('hidden');
      refresh();
    } else if (e.target.closest('[data-empty-act]')) opts.onEmptyAction?.(e.target.closest('[data-empty-act]').dataset.emptyAct);
  });
  el.querySelector('[data-new]')?.addEventListener('click', (e) => opts.onNew(e.currentTarget));
  $('[data-refresh]')?.addEventListener('click', () => (opts.onRefresh ? opts.onRefresh() : refresh()));
  $('[data-sync]')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Syncing…';
    try {
      const msg = await opts.onSync();
      toast(msg || 'Synced from WhatsApp', 'ok');
    } catch (ex) {
      toast(`Sync failed: ${ex.hint || ex.message}`, 'bad');
    } finally {
      btn.disabled = false;
      btn.innerHTML = `${icon('refresh')} Sync`;
    }
  });

  // Filter popover
  const pop = el.querySelector('[data-fpop]');
  if (pop) {
    const renderFilter = () => {
      pop.innerHTML = opts.filters.map((f) => `<div class="pop-h">${esc(f.label)}</div>
        ${f.options.map(([v, l]) => `<label class="chk"><input type="checkbox" data-fk="${f.key}" value="${esc(v)}" ${filterState[f.key].has(String(v)) ? 'checked' : ''}> ${esc(l)}</label>`).join('')}`).join('<div style="height:8px"></div>')
        + '<div class="row" style="margin-top:10px;justify-content:flex-end"><button class="btn sm ghost" data-fclear>Clear</button></div>';
      pop.querySelectorAll('[data-fk]').forEach((c) => c.addEventListener('change', () => {
        const s = filterState[c.dataset.fk];
        if (c.checked) s.add(c.value); else s.delete(c.value);
        count(); refresh();
      }));
      pop.querySelector('[data-fclear]').addEventListener('click', () => { Object.values(filterState).forEach((s) => s.clear()); renderFilter(); count(); refresh(); });
    };
    const count = () => {
      const n = Object.values(filterState).reduce((a, s) => a + s.size, 0);
      const b = el.querySelector('[data-fcount]');
      b.textContent = n;
      b.classList.toggle('hidden', !n);
    };
    renderFilter();
    el.querySelector('[data-filter]').addEventListener('click', (e) => {
      e.stopPropagation();
      const open = pop.classList.contains('hidden');
      pop.classList.toggle('hidden', !open);
      if (!open) return;
      const outside = (ev) => { if (!ev.target.closest('.pop-wrap')) { pop.classList.add('hidden'); document.removeEventListener('click', outside); } };
      setTimeout(() => document.addEventListener('click', outside), 0);
    });
  }

  return {
    el,
    table,
    refresh,
    destroy: () => { table.destroy(); el.classList.remove('list-fill', 'rows-clickable'); },
    setBanner: (html) => { $('[data-banner]').innerHTML = html || ''; },
    // Last sync time goes in the Sync button's tooltip (not shown on the page)
    setSynced: (at) => {
      const b = $('[data-sync]');
      if (b) b.title = `Read the latest from WhatsApp (Meta) and save it here. ${at ? `Last synced ${new Date(utc(at)).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}` : 'Not synced yet'}`;
    },
  };
}
