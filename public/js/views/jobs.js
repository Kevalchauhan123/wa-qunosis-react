// Platform → Jobs: the background jobs (console commands) on the server,
// whether each is running, when it started, its last run and its history.
// Read-only: jobs are started on the server (systemd and cron). Refreshes every 10 s.
import { api, esc, modal, icon, utc, errorBox } from '../core.js';
import { listPage, fmtDate } from '../ui/data-table.js';

let list = null;
let rows = [];
let seq = 0;
let timer = null;

export const STATE = {
  running: ['Running', 'ok'], ok: ['OK', 'ok'], failed: ['Failed', 'bad'], stopped: ['Stopped', 'bad'],
  late: ['Late', 'warn'], never: ['Never ran', ''],
};
const statePill = (j) => {
  const [label, kind] = STATE[j.state] || [j.state, ''];
  return `<span class="pill ${kind}">${esc(j.optional && j.state === 'never' ? 'Not used' : label)}</span>`;
};
const RUN = { ok: ['OK', 'ok'], failed: ['Failed', 'bad'], running: ['Running', 'info'], started: ['Started', 'info'], stopped: ['Stopped', 'warn'] };
const when = (s) => (s ? esc(fmtDate(utc(s))) : '—');
const ago = (s) => {
  if (!s) return '';
  const sec = Math.max(0, (Date.now() - Date.parse(utc(s))) / 1000);
  if (sec < 60) return `${Math.round(sec)} s ago`;
  if (sec < 3600) return `${Math.floor(sec / 60)} min ago`;
  if (sec < 86400) return `${Math.floor(sec / 3600)} h ago`;
  return `${Math.floor(sec / 86400)} d ago`;
};
const dur = (ms) => (ms == null ? '—' : ms < 1000 ? `${ms} ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s`);
const every = (s) => (s < 60 ? `every ${s} s` : s < 3600 ? `every ${s / 60} min` : s < 86400 ? `every ${s / 3600} h` : 'daily');

async function load() {
  const me = seq;
  try {
    const d = await api('/api/jobs');
    if (me !== seq) return;
    rows = d.data || [];
    const s = d.summary || {};
    const bad = rows.filter((j) => (j.state === 'failed' || j.state === 'stopped') && !j.optional);
    const late = rows.filter((j) => j.state === 'late');
    list?.setBanner(`${bad.length ? `<div class="banner bad">${icon('alert')}<div><b>${bad.length} job${bad.length === 1 ? '' : 's'} need${bad.length === 1 ? 's' : ''} attention</b>${bad.map((j) => `${esc(j.label)} is ${esc(STATE[j.state][0].toLowerCase())}`).join(' · ')}. Click a job for details.</div></div>` : ''}
      ${late.length ? `<div class="banner warn">${icon('clock')}<div><b>Running late</b>${late.map((j) => esc(j.label)).join(', ')} didn't run when expected. Check the server's cron.</div></div>` : ''}
      <div class="email-stats"><span><b>${s.running || 0}</b> running</span><span><b>${s.ok || 0}</b> OK</span><span class="${s.failed ? 'bad' : ''}"><b>${s.failed || 0}</b> failed</span><span class="${s.stopped ? 'bad' : ''}"><b>${s.stopped || 0}</b> stopped</span><span><b>${s.never || 0}</b> never ran</span></div>`);
  } catch (e) {
    if (me !== seq) return;
    list?.setBanner(errorBox(e, 'Could not load jobs'));
  }
  list?.refresh();
  clearTimeout(timer);
  if (me === seq) timer = setTimeout(() => (document.hidden ? (timer = setTimeout(load, 10_000)) : load()), 10_000);
}

export function mount(el) {
  seq += 1;
  list = listPage(el, {
    title: 'Jobs',
    icon: 'clock',
    getData: () => rows,
    searchText: (j) => `${j.label} ${j.command} ${j.description}`,
    empty: { icon: 'clock', title: 'No jobs', text: 'Background jobs show up here.' },
    filters: [
      { key: 'kind', label: 'Type', options: [['worker', 'Always running'], ['scheduled', 'Scheduled']], get: (j) => j.kind },
      { key: 'state', label: 'Status', options: Object.entries(STATE).map(([k, [l]]) => [k, l]), get: (j) => j.state },
    ],
    initialSort: [{ column: 'order', dir: 'asc' }],
    onRefresh: load,
    columns: [
      { title: '', field: 'order', visible: false, sorter: (a, b, ra, rb) => rows.indexOf(ra.getData()) - rows.indexOf(rb.getData()) },
      { title: 'Job', field: 'label', minWidth: 220, widthGrow: 2, formatter: (c) => {
        const j = c.getRow().getData();
        return `<div class="cell-2l"><b>${esc(j.label)}${j.optional ? ' <span class="pill plain">Optional</span>' : ''}</b><span class="small mono faint">${esc(j.command)}</span></div>`;
      } },
      { title: 'Type', field: 'kind', width: 160, formatter: (c) => {
        const j = c.getRow().getData();
        return `<div class="cell-2l"><span>${j.kind === 'worker' ? 'Always running' : 'Scheduled'}</span><span class="small faint">${esc(every(j.every))}</span></div>`;
      } },
      { title: 'Status', field: 'state', width: 120, formatter: (c) => statePill(c.getRow().getData()) },
      { title: 'Started', field: 'startedAt', width: 160, formatter: (c) => {
        const j = c.getRow().getData();
        return j.startedAt ? `<div class="cell-2l"><span>${when(j.startedAt)}</span><span class="small faint">${j.kind === 'worker' && j.heartbeatAt ? `seen ${esc(ago(j.heartbeatAt))}` : esc(ago(j.startedAt))}</span></div>` : '<span class="faint">—</span>';
      } },
      { title: 'Last run', field: 'lastRunAt', minWidth: 220, widthGrow: 2, formatter: (c) => {
        const j = c.getRow().getData();
        if (j.state === 'failed' && j.lastError) return `<div class="cell-2l"><span style="color:var(--bad)" title="${esc(j.lastError)}">${esc(j.lastError.split('\n')[0])}</span><span class="small faint">${esc(ago(j.lastErrorAt))}</span></div>`;
        return j.lastRunAt ? `<div class="cell-2l"><span>${esc(j.lastResult || 'Done')}</span><span class="small faint">${esc(ago(j.lastRunAt))} · took ${esc(dur(j.lastDurationMs))}</span></div>` : '<span class="faint">—</span>';
      } },
      { title: 'Runs', field: 'runs', width: 110, formatter: (c) => {
        const j = c.getRow().getData();
        return `<div class="cell-2l"><span>${j.runs.toLocaleString()}</span>${j.failures ? `<span class="small" style="color:var(--bad)">${j.failures.toLocaleString()} failed</span>` : '<span class="small faint">0 failed</span>'}</div>`;
      } },
    ],
    onRowClick: (j) => details(j),
  });
  load();
}

export function unmount() {
  seq += 1;
  clearTimeout(timer);
  timer = null;
  list?.destroy();
  list = null;
}

const dl = (k, v) => `<dt>${k}</dt><dd>${v}</dd>`;

function details(row) {
  modal({
    title: row.label,
    wide: true,
    body: '<div data-body><div class="skeleton" style="width:60%"></div><div class="skeleton" style="width:80%;margin-top:10px"></div></div>',
    footer: '<button class="btn" data-close>Close</button>',
    onMount: async (el) => {
      let d;
      try { d = await api(`/api/jobs/${row.id}`); } catch (e) { el.querySelector('[data-body]').innerHTML = errorBox(e, 'Could not load the job'); return; }
      if (!el.isConnected) return;
      const j = d.job;
      el.querySelector('[data-body]').innerHTML = `
        <p class="muted" style="margin-top:0">${esc(j.description)}</p>
        ${j.state === 'stopped' ? `<div class="banner bad">${icon('alert')}<div><b>Not running</b>It hasn't checked in since ${when(j.heartbeatAt)}. Start it on the server: <code>${esc(j.how)}</code></div></div>` : ''}
        ${j.state === 'never' && !j.optional ? `<div class="banner warn">${icon('clock')}<div><b>Never ran on this server</b>Set it up: ${esc(j.how)}</div></div>` : ''}
        ${j.lastError && j.state === 'failed' ? `<div class="banner bad">${icon('alert')}<div><b>Last error · ${when(j.lastErrorAt)}</b><pre class="email-text" style="margin:6px 0 0">${esc(j.lastError)}</pre></div></div>` : ''}
        <dl class="detail-grid">
          ${dl('Status', statePill(j))}
          ${dl('Command', `<code>${esc(j.command)}</code>`)}
          ${dl('How it runs', esc(j.how))}
          ${dl('Type', `${j.kind === 'worker' ? 'Always running' : 'Scheduled'}, ${esc(every(j.every))}`)}
          ${dl(j.kind === 'worker' ? 'Process started' : 'Last started', `${when(j.startedAt)}${j.startedAt ? ` <span class="faint small">(${esc(ago(j.startedAt))})</span>` : ''}`)}
          ${j.kind === 'worker' ? dl('Last seen', `${when(j.heartbeatAt)}${j.heartbeatAt ? ` <span class="faint small">(${esc(ago(j.heartbeatAt))})</span>` : ''}`) : ''}
          ${dl('Last run', j.lastRunAt ? `${when(j.lastRunAt)} · took ${esc(dur(j.lastDurationMs))}` : '—')}
          ${dl('Last result', esc(j.lastResult || '—'))}
          ${dl('Runs', `${j.runs.toLocaleString()} (${j.failures.toLocaleString()} failed) · ${j.processed.toLocaleString()} items handled`)}
          ${j.host ? dl('Server', `${esc(j.host)}${j.pid ? ` <span class="faint small">· process ${esc(j.pid)}</span>` : ''}`) : ''}
        </dl>
        <div class="detail-h">History <span class="faint small">(last ${d.runs.length}${j.kind === 'worker' ? '; rounds with nothing to do are not listed' : ''})</span></div>
        ${d.runs.length ? `<div class="job-runs"><table class="tbl"><thead><tr><th>Started</th><th>Status</th><th>Took</th><th>Result</th></tr></thead><tbody>
          ${d.runs.map((r) => {
            const [l, k] = RUN[r.status] || [r.status, ''];
            return `<tr><td class="small">${when(r.startedAt)}</td><td><span class="pill ${k}">${esc(l)}</span></td><td class="small">${esc(dur(r.durationMs))}</td>
              <td class="small">${r.error ? `<span style="color:var(--bad)">${esc(r.error)}</span>` : esc(r.result || '')}</td></tr>`;
          }).join('')}</tbody></table></div>` : '<p class="small faint">No runs yet.</p>'}`;
    },
  });
}
