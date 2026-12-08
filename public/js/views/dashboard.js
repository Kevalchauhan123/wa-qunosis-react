// Dashboard: messages, response times, chats, team, campaigns and contacts
// for your workspace (GET /v1/analytics).
import { api, page, esc, icon, errorBox } from '../core.js';
import { lineChart, barChart } from '../ui/charts.js';

const RANGES = [[7, '7 days'], [30, '30 days'], [90, '90 days']];
let days = Number(localStorage.getItem('qunosis.dash.days')) || 30;
let account = '';
let alive = false;
let data = null;
let onResize = null;

const n = (v) => Number(v || 0).toLocaleString();
const pct = (v) => (v == null ? '—' : `${v}%`);
export const duration = (s) => {
  if (s == null) return '—';
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.round(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m`;
  return `${Math.floor(s / 86400)}d ${Math.round((s % 86400) / 3600)}h`;
};
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const shortDay = (s) => new Date(`${s}T00:00:00`).toLocaleDateString([], { day: 'numeric', month: 'short' });
const longDay = (s) => new Date(`${s}T00:00:00`).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const hourLabel = (h) => `${String(h).padStart(2, '0')}:00`;

export async function mount(el) {
  alive = true;
  let accounts = [];
  try { accounts = (await api('/api/accounts')).data || []; } catch { /* no accounts yet */ }
  if (!alive) return;
  el.innerHTML = page({
    actions: `
      ${accounts.length > 1 ? `<select class="input" data-account style="width:auto"><option value="">All WhatsApp accounts</option>${accounts.map((a) => `<option value="${esc(a.uuid)}">${esc(a.label || a.name)}</option>`).join('')}</select>` : ''}
      <div class="seg" data-range>${RANGES.map(([d, l]) => `<button data-d="${d}" class="${d === days ? 'active' : ''}">${l}</button>`).join('')}</div>
      <button class="btn icon-btn" data-reload title="Refresh">${icon('refresh')}</button>`,
    body: '<div data-dash><div class="stats">' + '<div class="stat"><div class="skeleton" style="width:60%"></div><div class="skeleton" style="width:40%;height:24px;margin-top:8px"></div></div>'.repeat(4) + '</div></div>',
  });
  el.querySelector('[data-range]').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    days = Number(b.dataset.d);
    localStorage.setItem('qunosis.dash.days', String(days));
    el.querySelectorAll('[data-range] button').forEach((x) => x.classList.toggle('active', x === b));
    load(el);
  });
  el.querySelector('[data-account]')?.addEventListener('change', (e) => { account = e.target.value; load(el); });
  el.querySelector('[data-reload]').addEventListener('click', () => load(el));
  let t;
  onResize = () => { clearTimeout(t); t = setTimeout(() => data && drawCharts(el), 150); };
  window.addEventListener('resize', onResize);
  document.addEventListener('theme-changed', onResize);
  load(el);
}

export function unmount() {
  alive = false;
  window.removeEventListener('resize', onResize);
  document.removeEventListener('theme-changed', onResize);
}

async function load(el) {
  const to = new Date();
  const from = new Date(Date.now() - (days - 1) * 86400000);
  const q = new URLSearchParams({ from: ymd(from), to: ymd(to) });
  if (account) q.set('account', account);
  const box = el.querySelector('[data-dash]');
  box.style.opacity = data ? '.55' : '';
  try {
    data = await api(`/api/analytics?${q}`);
  } catch (e) {
    if (alive) box.innerHTML = errorBox(e, 'Could not load the dashboard');
    box.style.opacity = '';
    return;
  }
  if (!alive) return;
  box.style.opacity = '';
  render(box);
}

const tile = (k, v, sub = '', hint = '') => `<div class="stat" ${hint ? `title="${esc(hint)}"` : ''}><div class="k">${esc(k)}</div><div class="v">${v}</div>${sub ? `<div class="small muted" style="margin-top:2px">${sub}</div>` : ''}</div>`;

function render(box) {
  const { messages: m, response: r, chats: c, contacts: ct, campaigns: cp, team, topTemplates } = data;
  const empty = !m.sent && !m.received && !c.new;
  box.innerHTML = `
    ${empty ? `<div class="banner info">${icon('info')}<div><b>No messages in this period yet</b>Numbers show up here as soon as you send or receive WhatsApp messages.</div></div>` : ''}
    <div class="stats stats-6">
      ${tile('Messages sent', n(m.sent), `${n(m.templates)} templates · ${n(m.failed)} failed`)}
      ${tile('Delivered', pct(m.deliveryRate), `${n(m.delivered)} of ${n(m.sent)}`, 'Share of sent messages that reached the phone')}
      ${tile('Read', pct(m.readRate), `${n(m.read)} read`, 'Share of sent messages that were opened (only when the customer has read receipts on)')}
      ${tile('Messages received', n(m.received), `${n(c.new)} new chats`)}
      ${tile('Avg first response', duration(r.avgSeconds), r.count ? `over ${n(r.count)} replies` : 'No replies yet', 'Time from a customer message to your first reply (team or bot)')}
      ${tile('Contacts', n(ct.total), `${n(ct.new)} new · ${n(ct.optedOut)} opted out`)}
    </div>

    <div class="card dash-card">
      <div class="card-h"><h3>Messages per day</h3><span class="grow"></span><span class="small muted">${shortDay(data.range.from)} – ${shortDay(data.range.to)} · ${esc(data.range.timezone)}</span></div>
      <div class="card-b"><div data-chart="daily"></div></div>
    </div>

    <div class="dash-2">
      <div class="card dash-card">
        <div class="card-h"><h3>Busiest hours</h3><span class="grow"></span><span class="small muted">Customer messages by hour</span></div>
        <div class="card-b"><div data-chart="hours"></div></div>
      </div>
      <div class="card dash-card">
        <div class="card-h"><h3>Chats right now</h3><span class="grow"></span><a href="#/chats" class="small">Open inbox</a></div>
        <div class="dash-kv">
          ${[['Open', c.open, ''], ['Pending', c.pending, ''], ['Waiting for a reply', c.waiting, 'Last message is from the customer'], ['Unassigned', c.unassigned, 'Not closed and nobody owns them'], ['Closed in this period', c.closed, ''], ['Sent by bots', m.byBots, 'Outgoing messages sent by a bot in this period'], ['Sent by your team', m.byAgents, ''], ['Sent by campaigns', m.byCampaigns, '']]
    .map(([k, v, h]) => `<div ${h ? `title="${esc(h)}"` : ''}><span>${esc(k)}</span><b>${n(v)}</b></div>`).join('')}
        </div>
      </div>
    </div>

    <div class="card dash-card">
      <div class="card-h"><h3>Team</h3><span class="grow"></span><span class="small muted">Messages sent, chats owned and closed in this period</span></div>
      ${team.length ? `<div class="table-scroll"><table class="tbl"><thead><tr><th>Person</th><th>Role</th><th class="num">Sent</th><th class="num">Open chats</th><th class="num">Closed</th><th class="num">Avg first response</th></tr></thead>
        <tbody>${team.map((u) => `<tr><td><b>${esc(u.name)}</b></td><td class="muted">${esc(u.role || '')}</td><td class="num">${n(u.sent)}</td><td class="num">${n(u.openChats)}</td><td class="num">${n(u.closed)}</td><td class="num">${duration(u.avgResponseSeconds)}</td></tr>`).join('')}</tbody></table></div>`
    : '<div class="card-b muted">No team activity yet.</div>'}
    </div>

    <div class="dash-2">
      <div class="card dash-card">
        <div class="card-h"><h3>Campaigns</h3><span class="grow"></span><a href="#/campaigns" class="small">All campaigns</a></div>
        ${cp.items.length ? `<div class="table-scroll"><table class="tbl"><thead><tr><th>Campaign</th><th class="num">Sent</th><th class="num">Delivered</th><th class="num">Read</th><th class="num">Replied</th><th class="num">Failed</th></tr></thead>
          <tbody>${cp.items.map((x) => `<tr><td><a href="#/campaigns/${esc(x.id)}">${esc(x.name)}</a></td><td class="num">${n(x.sent)}</td><td class="num">${n(x.delivered)}</td><td class="num">${n(x.read)}</td><td class="num">${n(x.replied)}</td><td class="num">${n(x.failed)}</td></tr>`).join('')}</tbody></table></div>`
    : '<div class="card-b muted">No campaigns started in this period.</div>'}
      </div>
      <div class="card dash-card">
        <div class="card-h"><h3>Most used templates</h3></div>
        ${topTemplates.length ? `<div class="table-scroll"><table class="tbl"><thead><tr><th>Template</th><th class="num">Sent</th><th class="num">Read</th><th class="num">Failed</th></tr></thead>
          <tbody>${topTemplates.map((x) => `<tr><td><code>${esc(x.name)}</code></td><td class="num">${n(x.sent)}</td><td class="num">${n(x.read)}</td><td class="num">${n(x.failed)}</td></tr>`).join('')}</tbody></table></div>`
    : '<div class="card-b muted">No templates sent in this period.</div>'}
      </div>
    </div>`;
  drawCharts(box);
}

function drawCharts(root) {
  const daily = root.querySelector('[data-chart="daily"]');
  const hours = root.querySelector('[data-chart="hours"]');
  if (!daily || !hours) return;
  lineChart(daily, {
    data: data.daily.map((d) => ({ ...d, label: shortDay(d.date), tip: longDay(d.date) })),
    series: [{ key: 'sent', label: 'Sent', color: 'var(--series-1)' }, { key: 'received', label: 'Received', color: 'var(--series-2)' }],
    height: 250,
  });
  barChart(hours, {
    data: data.hours.map((v, h) => ({ label: String(h).padStart(2, '0'), value: v, tip: `${hourLabel(h)}–${hourLabel((h + 1) % 24)}` })),
    color: 'var(--series-1)',
    valueLabel: 'Customer messages',
    labelEvery: 3,
    height: 210,
  });
}
