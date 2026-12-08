// Chats: only conversations saved in the database (messages you sent and
// replies that arrived by webhook). "New chat" starts one with a number you type.
import { api, esc, icon, toast, timeAgo, loadFlows, loadTemplates, prettyNumber, canMessage, utc, state, modal, emptyState } from '../core.js';
import { can, currentUser, authUpload } from '../auth.js';
import { tagInput } from '../ui/forms.js';
import { popupMenu } from '../ui/data-table.js';
import { openConnect } from '../connect.js';
import { flowInfo, sendFlowMessage } from './send-flow.js';
import { threadHtml, hydrate } from '../chat/messages.js';

const ui = { active: null, filter: 'all', tab: 'text', search: '', notes: false };
const TABS = [['all', 'All'], ['mine', 'Mine'], ['unassigned', 'Unassigned'], ['unread', 'Unread'], ['closed', 'Closed']];
let counts = null;      // /v1/conversations/counts
let assignees = [];     // people a chat can be assigned to
let quickReplies = null;
let notes = { id: null, items: [] };
let root;
let convs = [];        // from /v1/conversations
let thread = { id: null, messages: [], older: [], more: false };
let lastHtml = '';     // last messages HTML, to skip re-drawing when nothing changed
let tplAsked = false;  // templates are loaded once to draw template bubbles
let poll;
let loaded = false;    // first load finished
let loadError = null;
let draft = null;      // a new chat you started that has no messages yet
let mountSeq = 0;      // bumps on every mount/unmount, so a slow load stops if you left the page
const onSent = () => refresh();
const onPage = () => !!root?.querySelector(':scope > .chats');
const onStatus = () => { if (onPage() && !ui.active) noThread(); };

const COLORS = ['#7c5cbf', '#2f6fde', '#1f9d55', '#c27c0e', '#0f8b8d', '#d23b3b'];
const colorFor = (s) => COLORS[[...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const avatar = (c, size = 18) => (/^[+\d]/.test(c.name) ? icon('phone', `width="${size}" height="${size}"`) : esc(initials(c.name)));
const initials = (n) => String(n || '?').replace(/^\+/, '').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const prettyPhone = (p) => (String(p).length === 12 && String(p).startsWith('91') ? `+${p.slice(0, 2)} ${p.slice(2, 7)} ${p.slice(7)}` : `+${p}`);

// ---- Data -------------------------------------------------------------------

/** Conversations saved in the database (plus a new chat you just started). */
function conversations() {
  const real = convs.map((c) => ({
    id: c.id,
    name: c.contact?.name || prettyPhone(c.contact?.phone || ''),
    phone: c.contact?.phone || '',
    color: colorFor(c.contact?.phone),
    unread: c.unread || 0,
    last: c.lastMessage,
    lastAt: c.lastMessageAt,
    windowOpen: c.windowOpen,
    windowSecondsLeft: c.windowSecondsLeft,
    from: c.phone,
    canSend: canMessage(c.contact?.phone),
    bot: c.bot,
    status: c.status || 'open',
    assignee: c.assignee,
    labels: c.labels || [],
    notesCount: c.notesCount || 0,
  }));
  if (draft && real.some((c) => c.phone === draft.phone)) draft = null;
  return draft ? [draft, ...real] : real;
}

async function loadConversations() {
  const q = new URLSearchParams({ 'per-page': '200', view: ui.filter === 'unread' ? 'all' : ui.filter });
  if (ui.filter === 'unread') q.set('unread', '1');
  try {
    const [d, n] = await Promise.all([api(`/api/conversations?${q}`), api('/api/conversations/counts').catch(() => counts)]);
    convs = d.items || [];
    // Keep the chat you have open in the list even when it no longer matches the tab (e.g. you just closed it)
    if (ui.active && !ui.active.startsWith('new-') && !convs.some((c) => c.id === ui.active)) {
      const keep = await api(`/api/conversations/${ui.active}`).catch(() => null);
      if (keep) convs.unshift(keep);
    }
    counts = n;
    loadError = null;
  } catch (e) { loadError = e; }
  loaded = true;
  updateNavBadge();
  renderTabs();
}

function renderTabs() {
  const box = root?.querySelector('.conv-tabs');
  if (!box) return;
  box.innerHTML = TABS.map(([k, l]) => {
    const n = counts?.[k];
    return `<button data-f="${k}" class="${ui.filter === k ? 'active' : ''}">${l}${n ? ` <span class="tab-n">${n > 999 ? '999+' : n}</span>` : ''}</button>`;
  }).join('');
}

async function loadThread(id) {
  if (!id || id.startsWith('new-')) { thread = { id, messages: [], older: [], more: false }; return; }
  // Keep older pages you loaded with "Load earlier messages" while the poll refreshes the latest 100
  const older = thread.id === id ? thread.older : [];
  try {
    const d = await api(`/api/conversations/${id}/messages?limit=100`);
    const ids = new Set(d.data.map((m) => m.id));
    const keep = older.filter((m) => !ids.has(m.id));
    thread = { id, messages: [...keep, ...d.data], older: keep, more: keep.length ? thread.more : d.more };
  } catch (e) {
    thread = { id, messages: [], older: [], more: false, error: e.message };
  }
}

async function loadEarlier(btn) {
  const first = thread.messages[0];
  if (!first) return;
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span>';
  const msgs = root.querySelector('.msgs');
  const fromBottom = msgs.scrollHeight - msgs.scrollTop;
  const forId = thread.id;
  try {
    const d = await api(`/api/conversations/${forId}/messages?before=${encodeURIComponent(first.id)}&limit=100`);
    if (thread.id !== forId || !msgs.isConnected) return; // switched chats while loading
    thread.older = [...d.data, ...thread.older];
    thread.messages = [...d.data, ...thread.messages];
    thread.more = d.more;
    renderMessages();
    msgs.scrollTop = msgs.scrollHeight - fromBottom; // stay where you were
  } catch (e) { toast(e.message, 'bad'); btn.disabled = false; btn.textContent = 'Load earlier messages'; }
}

function updateNavBadge() {
  const badge = document.getElementById('nav-unread');
  if (!badge) return;
  const total = counts ? counts.unread : convs.reduce((s, c) => s + (c.unread || 0), 0);
  badge.textContent = total || '';
  badge.classList.toggle('hidden', !total);
}

// ---- Render -----------------------------------------------------------------

function renderList() {
  const box = root.querySelector('.convs');
  if (!loaded) { box.innerHTML = [1, 2, 3].map(() => '<div class="conv"><div class="avatar skeleton" style="background:var(--panel-2)"></div><div class="meta"><div class="skeleton" style="width:60%"></div><div class="skeleton" style="width:85%;margin-top:8px"></div></div></div>').join(''); return; }
  const q = ui.search.toLowerCase();
  const digits = q.replace(/\D/g, '');
  const all = conversations();
  const list = all.filter((c) => !q || c.name.toLowerCase().includes(q) || (digits && c.phone.includes(digits)) || c.labels?.some((l) => l.toLowerCase().includes(q)));
  if (!list.length) {
    const EMPTY = { unread: ['check', 'All caught up', 'No unread messages.'], mine: ['inbox', 'Nothing assigned to you', 'Chats assigned to you show up here.'],
      unassigned: ['check', 'Every chat has an owner', 'New chats nobody has picked up show up here.'], closed: ['inbox', 'No closed chats', 'Chats you close move here. A new message reopens them.'],
      all: ['chat', 'No chats yet', 'Conversations show up here once you send or receive a message.'] };
    const [ic, t, tx] = q ? ['search', 'No matches', 'Try another name, number or label.'] : EMPTY[ui.filter] || EMPTY.all;
    box.innerHTML = emptyState({ compact: true, icon: ic, title: t, text: tx });
    return;
  }
  box.innerHTML = list.map((c) => `<div class="conv ${c.id === ui.active ? 'active' : ''}" data-id="${esc(c.id)}">
      <div class="avatar" style="background:${c.color}">${avatar(c)}</div>
      <div class="meta">
        <div class="top"><span class="name">${esc(c.name)}</span>
          <span class="time">${c.lastAt ? timeAgo(utc(c.lastAt)) : ''}</span></div>
        <div class="last"><span>${esc(c.last || (c.draft ? 'New chat · send a message to start' : ''))}</span>${c.unread ? `<span class="unread">${c.unread}</span>` : ''}</div>
        ${c.status !== 'open' || c.assignee || c.labels?.length ? `<div class="conv-tags">
          ${c.status === 'pending' ? '<span class="pill warn">Pending</span>' : c.status === 'closed' ? '<span class="pill plain">Closed</span>' : ''}
          ${c.labels.slice(0, 2).map((l) => `<span class="pill plain">${esc(l)}</span>`).join('')}${c.labels.length > 2 ? `<span class="faint small">+${c.labels.length - 2}</span>` : ''}
          ${c.assignee ? `<span class="assignee" title="Assigned to ${esc(c.assignee.name)}">${esc(initials(c.assignee.name))}</span>` : ''}</div>` : ''}
      </div></div>`).join('');
}

function windowPill(c) {
  if (c.draft) return '';
  if (c.windowOpen) {
    const h = Math.floor(c.windowSecondsLeft / 3600);
    const m = Math.floor((c.windowSecondsLeft % 3600) / 60);
    return `<span class="pill ok win-pill" title="You can send any message until the window closes">24h window open · ${h}h ${m}m left</span>`;
  }
  return '<span class="pill info win-pill" title="Free-form messages (text, flow) need the customer to have messaged you in the last 24 hours">24h window closed · send a template, or ask them to message you</span>';
}

// Bot state for this chat, with a button to pause it or hand the chat back
const WAITING = { reply: 'a reply', button: 'a button tap', capture: 'an answer', flow: 'the form', location: 'a location', address: 'an address', ai: 'the next question' };
function botControl(c) {
  if (c.draft) return '<span class="bot-ctl"></span>';
  const b = c.bot;
  const btn = (action, label, title) => (can('chats.edit') ? `<button class="btn sm" data-bot="${action}" title="${esc(title)}">${label}</button>` : '');
  let pill = '';
  let action = btn('pause', '⏸ Pause bot', 'Stop the bot in this chat so you can reply yourself');
  if (b?.state === 'handoff') {
    pill = `<span class="pill info" title="The bot handed this chat to a person">👤 With ${esc(b.team || 'your team')}</span>`;
    action = btn('resume', '🤖 Hand back to bot', 'Let the bot answer this chat again');
  } else if (b?.state === 'paused') {
    pill = '<span class="pill" title="The bot will not answer in this chat">Bot paused</span>';
    action = btn('resume', '▶ Resume bot', 'Let the bot answer this chat again');
  } else if (b) {
    const what = b.state === 'waiting' ? ` · waiting for ${WAITING[b.waitingFor] || 'a reply'}` : b.state === 'delayed' ? ' · continues shortly' : '';
    pill = `<span class="pill ok" title="${esc(b.bot?.title || 'Bot')}${b.error ? ` · last problem: ${esc(b.error)}` : ''}">🤖 ${esc(b.bot?.title || 'Bot')}${what}</span>`;
  }
  return `<span class="bot-ctl row" style="gap:6px">${pill}${action}</span>`;
}

function bindBot(t, c) {
  t.querySelector('.bot-ctl [data-bot]')?.addEventListener('click', async (e) => {
    const action = e.currentTarget.dataset.bot;
    e.currentTarget.disabled = true;
    try {
      const r = await api(`/api/conversations/${c.id}/bot`, { method: 'POST', body: { action } });
      const conv = convs.find((x) => x.id === c.id);
      if (conv) conv.bot = r.bot;
      toast(action === 'pause' ? 'Bot paused in this chat' : 'The bot is answering this chat again', 'ok');
      refreshBotControl();
    } catch (ex) { toast(ex.message, 'bad'); e.currentTarget.disabled = false; }
  });
}

function refreshBotControl() {
  const c = conversations().find((x) => x.id === ui.active);
  const el = root?.querySelector('.thread-h .bot-ctl');
  if (!c || !el) return;
  el.outerHTML = botControl(c);
  bindBot(root.querySelector('.thread'), c);
}

function sysNote(c) {
  if (!c.canSend) return '<div class="sys-note">🔒 Test mode: this number is not allowed to receive messages.</div>';
  if (c.draft) return '<div class="sys-note">New chat. A text or flow only arrives if this person messaged you in the last 24 hours, so a template is the safe first message.</div>';
  return '';
}

function msgsHtml(c) {
  if (!tplAsked && thread.messages.some((m) => m.type === 'template')) {
    tplAsked = true; // draw template header/buttons once the list is in
    loadTemplates().then(() => { if (onPage()) renderMessages(); }).catch(() => {});
  }
  return `${sysNote(c)}${thread.error ? `<div class="sys-note bad">${esc(thread.error)}</div>` : ''}${threadHtml(thread.messages, { contact: c.name, templates: state.templates, more: thread.more })}`;
}

/** Media, quotes, "load earlier" and the jump-to-bottom button after the messages are drawn. */
function bindMessages() {
  const msgs = root?.querySelector('.msgs');
  if (!msgs) return;
  hydrate(msgs);
  msgs.querySelector('[data-earlier]')?.addEventListener('click', (e) => loadEarlier(e.currentTarget));
}

function bindScroller(t) {
  const msgs = t.querySelector('.msgs');
  const btn = t.querySelector('.to-bottom');
  if (!msgs || !btn) return;
  const check = () => btn.classList.toggle('show', msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight > 240);
  msgs.addEventListener('scroll', check, { passive: true });
  btn.addEventListener('click', () => msgs.scrollTo({ top: msgs.scrollHeight, behavior: 'smooth' }));
}

// Phones show one pane at a time: the chat list, or the open chat (with a back button)
function showThread(on) {
  root?.querySelector('.chats')?.classList.toggle('show-thread', on);
}

function noThread() {
  const t = root.querySelector('.thread');
  const st = state.status;
  const noAccount = st && !st.account;
  // On phones the list is useless when chats can't load or no WhatsApp is connected: show the message instead
  showThread(!!loadError || !!noAccount);
  if (loadError) {
    t.innerHTML = emptyState({ icon: 'alert', title: 'Could not load chats', text: esc(loadError.message), actions: [{ label: 'Try again', icon: 'refresh', primary: true, attrs: 'data-retry' }] });
  } else if (noAccount) {
    t.innerHTML = emptyState({
      icon: 'wa', title: 'Connect WhatsApp to start chatting',
      text: 'Link your WhatsApp Business account. Messages you send and replies from customers will appear here.',
      actions: [can('accounts.create') && { label: 'Connect WhatsApp', icon: 'wa', primary: true, attrs: 'data-connect' }],
    });
  } else if (!conversations().length) {
    t.innerHTML = emptyState({
      icon: 'chat', title: 'No conversations yet',
      text: 'Start a chat by sending a message. When a customer writes to your number, it shows up here too.',
      steps: ['Pick <b>New chat</b> and enter a phone number', 'Send an approved template to open the chat', 'Replies arrive here when webhooks are on'],
      actions: [can('chats.create') && { label: 'New chat', icon: 'plus', primary: true, attrs: 'data-new' }],
    });
  } else {
    t.innerHTML = emptyState({ icon: 'chat', title: 'Pick a conversation', text: 'Choose a chat on the left to read and reply.' });
  }
  t.querySelector('[data-connect]')?.addEventListener('click', () => openConnect());
  t.querySelector('[data-new]')?.addEventListener('click', newChat);
  t.querySelector('[data-retry]')?.addEventListener('click', () => refresh(true));
}

function renderThread() {
  const all = conversations();
  const c = all.find((x) => x.id === ui.active) || all[0];
  if (!c) { ui.active = null; noThread(); return; }
  ui.active = c.id;
  const t = root.querySelector('.thread');
  // Assign, close, labels and notes re-draw the chat: keep what you were typing in this chat
  const typed = t.dataset.conv === c.id ? t.querySelector('.composer [name=text]')?.value : '';
  t.dataset.conv = c.id;
  t.innerHTML = `
    <div class="thread-h">
      <button class="btn ghost icon-btn thread-back" data-back title="Back to chats" aria-label="Back to chats">${icon('left')}</button>
      <div class="avatar" style="background:${c.color};width:38px;height:38px">${avatar(c, 17)}</div>
      <div class="grow"><div class="name">${esc(c.name)}</div>
        <div class="muted small">${esc(prettyPhone(c.phone))}${c.from?.display ? ` · via ${esc(c.from.display)}` : ''}</div></div>
      ${inboxTools(c)}
    </div>
    <div class="thread-sub">${labelsHtml(c)}<span class="grow"></span>${botControl(c)}${windowPill(c)}</div>
    <div class="msgs-wrap"><div class="msgs">${(lastHtml = msgsHtml(c))}</div>
      <button class="to-bottom" title="Jump to latest" aria-label="Jump to latest">${icon('down')}</button></div>
    ${composer(c)}
    ${ui.notes && !c.draft ? notesPanel() : ''}`;
  const msgs = t.querySelector('.msgs');
  msgs.scrollTop = msgs.scrollHeight;
  bindMessages();
  bindScroller(t);
  // Images change the height as they load: stay at the bottom
  msgs.querySelectorAll('img').forEach((img) => img.addEventListener('load', () => { if (msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 400) msgs.scrollTop = msgs.scrollHeight; }, { once: true }));
  t.querySelector('[data-back]').addEventListener('click', () => showThread(false));
  if (typed) { const ta = t.querySelector('.composer [name=text]'); if (ta) ta.value = typed; }
  bindComposer(c);
  bindBot(t, c);
  bindInbox(t, c);
}

// ---- Team inbox: assign, status, labels, notes --------------------------------

function inboxTools(c) {
  if (c.draft) return '';
  const edit = can('chats.edit');
  const me = currentUser();
  const who = c.assignee ? (c.assignee.id === me?.id ? 'You' : c.assignee.name) : 'Unassigned';
  return `<div class="inbox-tools row">
    <button class="btn sm assign-btn" data-assign ${edit ? '' : 'disabled'} title="Who handles this chat">${icon('users')}<span>${esc(who)}</span>${edit ? icon('down') : ''}</button>
    ${edit ? (c.status === 'closed'
    ? `<button class="btn sm" data-status="open" title="Move this chat back to the inbox">${icon('refresh')} Reopen</button>`
    : `<button class="btn sm" data-status="closed" title="Done with this chat. A new message from the customer reopens it.">${icon('check')} Close</button>
         <button class="btn sm icon-btn" data-status-more title="More">${icon('more')}</button>`) : ''}
    <button class="btn sm icon-btn ${ui.notes ? 'active' : ''}" data-notes title="Internal notes (customers don't see them)">${icon('note')}${c.notesCount ? `<span class="round-badge">${c.notesCount}</span>` : ''}</button>
  </div>`;
}

function labelsHtml(c) {
  if (c.draft) return '';
  const pills = c.labels.map((l) => `<span class="pill plain">${esc(l)}</span>`).join('');
  const status = c.status === 'pending' ? '<span class="pill warn" title="Waiting on something before it can be closed">Pending</span>' : c.status === 'closed' ? '<span class="pill plain">Closed</span>' : '';
  return `<span class="row labels-row" style="gap:6px;flex-wrap:wrap">${status}${pills}${can('chats.edit') ? `<button class="link-btn" data-labels>${icon('tag')} ${c.labels.length ? 'Edit labels' : 'Add label'}</button>` : ''}</span>`;
}

async function updateConv(c, body, msg) {
  try {
    const r = await api(`/api/conversations/${c.id}`, { method: 'PATCH', body });
    const i = convs.findIndex((x) => x.id === c.id);
    if (i >= 0) convs[i] = { ...convs[i], ...r };
    if (msg) toast(msg, 'ok');
    renderThread();
    refresh();
  } catch (e) { toast(e.message, 'bad'); }
}

function bindInbox(t, c) {
  if (c.draft) return;
  t.querySelector('[data-assign]')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    if (!assignees.length) { try { assignees = (await api('/api/conversations/assignees')).data; } catch (ex) { toast(ex.message, 'bad'); return; } }
    const me = currentUser();
    popupMenu(btn, [
      c.assignee?.id !== me?.id && { label: 'Assign to me', icon: 'check', onClick: () => updateConv(c, { assignee: 'me' }, 'Assigned to you') },
      ...assignees.filter((u) => u.id !== me?.id && u.id !== c.assignee?.id).map((u) => ({ label: `${u.name}${u.role ? ` · ${u.role}` : ''}`, icon: 'users', onClick: () => updateConv(c, { assignee: u.id }, `Assigned to ${u.name}`) })),
      c.assignee && { divider: true },
      c.assignee && { label: 'Unassign', icon: 'x', onClick: () => updateConv(c, { assignee: null }, 'Unassigned') },
    ]);
  });
  t.querySelectorAll('[data-status]').forEach((b) => b.addEventListener('click', () => {
    const st = b.dataset.status;
    updateConv(c, { status: st }, st === 'closed' ? 'Chat closed' : 'Chat reopened');
  }));
  t.querySelector('[data-status-more]')?.addEventListener('click', (e) => popupMenu(e.currentTarget, [
    c.status !== 'pending' && { label: 'Mark as pending', icon: 'clock', onClick: () => updateConv(c, { status: 'pending' }, 'Marked as pending') },
    c.status === 'pending' && { label: 'Mark as open', icon: 'inbox', onClick: () => updateConv(c, { status: 'open' }, 'Marked as open') },
  ]));
  t.querySelector('[data-labels]')?.addEventListener('click', () => {
    modal({
      title: 'Labels',
      body: '<div class="field"><span>Labels for this chat</span><div data-l></div><small>For example: sales, support, follow-up. Filter chats by label in the search box.</small></div>',
      footer: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="l-save">Save</button>',
      onMount: (m, close) => {
        const ti = tagInput(m.querySelector('[data-l]'), c.labels, (counts?.labels || []).map((l) => l.name));
        m.querySelector('#l-save').addEventListener('click', () => { close(); updateConv(c, { labels: ti.get() }, 'Labels saved'); });
        setTimeout(() => m.querySelector('[data-l] input').focus(), 0);
      },
    });
  });
  t.querySelector('[data-notes]')?.addEventListener('click', () => { ui.notes = !ui.notes; renderThread(); });
  if (ui.notes) bindNotes(t, c);
}

function notesPanel() {
  return `<aside class="notes-panel">
    <div class="np-h"><b>${icon('note')} Notes</b><span class="small muted">Only your team sees these</span><span class="grow"></span><button class="btn sm ghost icon-btn" data-np-close title="Close">${icon('x')}</button></div>
    <div class="np-list"><div class="empty-state compact"><span class="spinner"></span></div></div>
    ${can('chats.edit') ? `<div class="np-add"><textarea class="input" rows="2" maxlength="5000" placeholder="Write a note for your team…"></textarea><button class="btn sm primary" data-np-add>Add note</button></div>` : ''}
  </aside>`;
}

async function bindNotes(t, c) {
  const panel = t.querySelector('.notes-panel');
  panel.querySelector('[data-np-close]').addEventListener('click', () => { ui.notes = false; renderThread(); });
  const me = currentUser();
  // The API needs chats.edit to add or delete notes
  const mayDelete = (n) => can('chats.edit') && (n.user?.id === me?.id || ['workspace_owner', 'platform_owner'].includes(me?.role?.slug));
  const draw = () => {
    const list = panel.querySelector('.np-list');
    list.innerHTML = notes.items.length ? notes.items.map((n) => `<div class="np-note">
      <div class="row small"><b>${esc(n.user?.name || '')}</b><span class="faint">${esc(timeAgo(utc(n.time)))}</span><span class="grow"></span>
        ${mayDelete(n) ? `<button class="link-btn danger" data-del="${esc(n.id)}" title="Delete note">${icon('trash')}</button>` : ''}</div>
      <div class="np-body">${esc(n.body)}</div></div>`).join('')
      : '<div class="small muted" style="padding:14px">No notes yet. Notes help your team pick up where someone left off.</div>';
    list.scrollTop = list.scrollHeight;
  };
  if (notes.id === c.id) draw();
  try {
    notes = { id: c.id, items: (await api(`/api/conversations/${c.id}/notes`)).data };
  } catch (e) { notes = { id: c.id, items: [] }; toast(e.message, 'bad'); }
  if (!panel.isConnected) return;
  draw();
  panel.addEventListener('click', async (e) => {
    const d = e.target.closest('[data-del]');
    if (!d) return;
    try {
      await api(`/api/conversations/${c.id}/notes/${d.dataset.del}`, { method: 'DELETE' });
      notes.items = notes.items.filter((n) => n.id !== d.dataset.del);
      bumpNotes(c, -1);
      draw();
    } catch (ex) { toast(ex.message, 'bad'); }
  });
  const ta = panel.querySelector('.np-add textarea');
  const add = async () => {
    const body = ta.value.trim();
    if (!body) return;
    const btn = panel.querySelector('[data-np-add]');
    btn.disabled = true;
    try {
      const n = await api(`/api/conversations/${c.id}/notes`, { method: 'POST', body: { body } });
      notes.items.push(n);
      ta.value = '';
      bumpNotes(c, 1);
      draw();
    } catch (ex) { toast(ex.errors?.body?.[0] || ex.message, 'bad'); }
    btn.disabled = false;
  };
  panel.querySelector('[data-np-add]')?.addEventListener('click', add);
  ta?.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); add(); } });
}

function bumpNotes(c, by) {
  const x = convs.find((v) => v.id === c.id);
  if (x) x.notesCount = Math.max(0, (x.notesCount || 0) + by);
  const b = root?.querySelector('[data-notes]');
  if (b) b.innerHTML = `${icon('note')}${x?.notesCount ? `<span class="round-badge">${x.notesCount}</span>` : ''}`;
}

function newChat() {
  modal({
    title: 'New chat',
    body: `<label class="field"><span>Phone number</span><input class="input" name="phone" type="tel" inputmode="tel" placeholder="With country code, e.g. 91 98765 43210" autocomplete="off"></label>
      <label class="field"><span>Name (optional)</span><input class="input" name="name" autocomplete="off"></label>
      <p class="small muted" style="margin:4px 0 0">The chat is saved once your first message is sent.</p>`,
    footer: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="nc-go">Start chat</button>',
    onMount: (m, close) => {
      const ph = m.querySelector('[name=phone]');
      ph.focus();
      const go = () => {
        const phone = ph.value.replace(/\D/g, '');
        if (phone.length < 8 || phone.length > 15) { toast('Enter the full number with country code', 'bad'); return; }
        const existing = convs.find((x) => x.contact?.phone === phone);
        close();
        showThread(true);
        if (existing) { open(existing.id); return; }
        const name = m.querySelector('[name=name]').value.trim();
        draft = { id: `new-${phone}`, draft: true, name: name || prettyPhone(phone), phone, color: colorFor(phone), unread: 0, last: '', lastAt: null, canSend: canMessage(phone), labels: [], status: 'open' };
        ui.tab = 'template';
        open(draft.id);
      };
      m.querySelector('#nc-go').addEventListener('click', go);
      m.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    },
  });
}

/** Re-render only the messages (keeps what you're typing). */
function renderMessages() {
  const c = conversations().find((x) => x.id === ui.active);
  const msgs = root?.querySelector('.msgs');
  if (!c || !msgs) return;
  const atBottom = msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 60;
  const top = msgs.scrollTop;
  const html = msgsHtml(c);
  if (html !== lastHtml) { // skip when nothing changed, so players and lists stay as they are
    msgs.innerHTML = html;
    lastHtml = html;
    bindMessages();
    msgs.scrollTop = atBottom ? msgs.scrollHeight : top;
  }
  const pill = root.querySelector('.thread-h .win-pill');
  if (pill) pill.outerHTML = windowPill(c);
  const ctl = root.querySelector('.thread-h .bot-ctl');
  if (ctl && !ctl.querySelector('[data-bot]:disabled')) refreshBotControl();
}

function composer(c) {
  const tabs = [['text', 'chat', 'Text'], ['template', 'template', 'Template'], ['flow', 'flow', 'Flow']]
    .map(([k, ic, l]) => `<button data-tab="${k}" class="${ui.tab === k ? 'active' : ''}">${icon(ic)} ${l}</button>`).join('');
  const disabled = !c.canSend || !can('chats.create') ? 'disabled' : '';
  let body = '';
  if (ui.tab === 'text') {
    body = `<div class="qr-pop hidden"></div><div class="composer-row">
      <button class="btn icon-btn attach-btn" data-attach title="Attach a photo, video, audio or document" ${disabled}>${icon('paperclip')}</button>
      <input type="file" hidden data-file accept="image/jpeg,image/png,image/webp,video/mp4,video/3gpp,audio/aac,audio/mp4,audio/mpeg,audio/amr,audio/ogg,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain">
      <textarea class="input grow" rows="1" name="text" placeholder="Type a message · / for quick replies" ${disabled} style="min-height:42px;max-height:140px"></textarea>
      <button class="send-btn" data-send ${disabled}>${icon('send')}</button></div>`;
  } else if (ui.tab === 'template') {
    body = `<div class="composer-row"><select class="input grow" name="template" ${disabled}><option value="">${disabled ? 'Not available' : 'Loading approved templates…'}</option></select>
      <button class="send-btn" data-send ${disabled}>${icon('send')}</button></div><div class="tpl-vars row" style="margin-top:8px;flex-wrap:wrap"></div><div class="tpl-preview small muted" style="margin-top:6px"></div>`;
  } else {
    body = `<div class="composer-row">
      <select class="input" name="flow" style="max-width:260px" ${disabled}><option value="">${disabled ? 'Not available' : 'Loading flows…'}</option></select>
      <input class="input grow" name="body" placeholder="Message text" value="Please fill in this short form." ${disabled}>
      <input class="input" name="cta" placeholder="Button" value="Open form" maxlength="30" style="max-width:140px" ${disabled}>
      <button class="send-btn" data-send ${disabled}>${icon('send')}</button></div>`;
  }
  let note;
  if (!c.canSend) note = `${icon('lock')} Test mode: this number can't receive messages.`;
  else if (!can('chats.create')) note = `${icon('lock')} Your role can view chats but not send messages.`;
  else if (ui.tab === 'template') note = `${icon('info')} Templates can be sent any time. Only APPROVED templates are listed.`;
  else note = `${icon('clock')} Free-form messages deliver only within 24 hours of the customer's last message.`;
  return `<div class="composer"><div class="composer-tabs">${tabs}</div>${body}<div class="composer-note">${note}</div></div>`;
}

async function afterSend(c) {
  await loadConversations();
  // A new chat becomes a saved conversation after the first send
  if (c.draft) {
    const real = convs.find((x) => x.contact?.phone === c.phone);
    if (real) { ui.active = real.id; draft = null; }
  }
  await loadThread(ui.active);
  renderList();
  if (c.draft) renderThread(); else renderMessages();
}

async function bindComposer(c) {
  const el = root.querySelector('.composer');
  el.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { ui.tab = b.dataset.tab; renderThread(); }));
  if (!c.canSend || !can('chats.create')) return;
  const sendBtn = el.querySelector('[data-send]');
  const busy = (on) => { sendBtn.disabled = on; sendBtn.innerHTML = on ? '<span class="spinner"></span>' : icon('send'); };
  const from = c.from?.id; // send from the number this chat is on
  const fail = (e) => toast(e.hint || (e.errors && Object.values(e.errors)[0]?.[0]) || e.message, 'bad');

  if (ui.tab === 'text') {
    const ta = el.querySelector('[name=text]');
    ta.focus();
    let sending = false; // Enter pressed twice must not send the message twice
    const send = async () => {
      const text = ta.value.trim();
      if (!text || sending) return;
      sending = true;
      busy(true);
      try { await api('/api/send/text', { method: 'POST', body: { to: c.phone, text, from } }); ta.value = ''; }
      catch (e) { fail(e); }
      sending = false;
      busy(false);
      afterSend(c);
    };
    const qr = quickReplyPicker(el, ta);
    ta.addEventListener('keydown', (e) => {
      if (qr.handle(e)) return;
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
    });
    sendBtn.addEventListener('click', send);
    // Attach a file: the text box becomes its caption
    const file = el.querySelector('[data-file]');
    el.querySelector('[data-attach]').addEventListener('click', () => file.click());
    file.addEventListener('change', async () => {
      const f = file.files[0];
      file.value = '';
      if (!f) return;
      if (f.size > 100 * 1024 * 1024) { toast('That file is too big for WhatsApp (100 MB max).', 'bad'); return; }
      const fd = new FormData();
      fd.append('file', f);
      fd.append('to', c.phone);
      if (from) fd.append('from', from);
      const caption = ta.value.trim();
      if (caption) fd.append('caption', caption);
      busy(true);
      const att = el.querySelector('[data-attach]');
      att.disabled = true;
      try {
        await authUpload('/send/media', fd);
        ta.value = '';
        toast(`Sent ${f.name}`, 'ok');
      } catch (e) { fail(e); }
      att.disabled = false;
      busy(false);
      afterSend(c);
    });
  }

  if (ui.tab === 'template') {
    const sel = el.querySelector('[name=template]');
    let templates = [];
    try {
      templates = (await loadTemplates()).filter((t) => t.status === 'APPROVED');
      sel.innerHTML = templates.length
        ? templates.map((t, i) => `<option value="${i}">${esc(t.name)} · ${esc(t.language)} · ${esc(t.category)}</option>`).join('')
        : '<option value="">No approved templates</option>';
    } catch (e) { sel.innerHTML = `<option value="">${esc(e.code === 190 ? 'Token expired: reconnect the account to load templates' : e.message)}</option>`; }
    const varsEl = el.querySelector('.tpl-vars');
    const prev = el.querySelector('.tpl-preview');
    const update = () => {
      const t = templates[sel.value];
      if (!t) { varsEl.innerHTML = ''; prev.textContent = ''; return; }
      const bodyText = t.components?.find((x) => x.type === 'BODY')?.text || '';
      const n = new Set(bodyText.match(/\{\{\d+\}\}/g) || []).size;
      varsEl.innerHTML = Array.from({ length: n }, (_, i) => `<input class="input" style="max-width:180px" data-var placeholder="{{${i + 1}}}">`).join('');
      const flowBtn = t.components?.find((x) => x.type === 'BUTTONS')?.buttons?.some((b) => b.type === 'FLOW');
      prev.textContent = bodyText + (flowBtn ? '  [Flow button]' : '');
    };
    sel.addEventListener('change', update);
    update();
    sendBtn.addEventListener('click', async () => {
      const t = templates[sel.value];
      if (!t) return;
      const btns = t.components?.find((x) => x.type === 'BUTTONS')?.buttons || [];
      const flowIdx = btns.findIndex((b) => b.type === 'FLOW');
      busy(true);
      try {
        await api('/api/send/template', { method: 'POST', body: {
          to: c.phone, from, name: t.name, language: t.language,
          params: [...varsEl.querySelectorAll('[data-var]')].map((i) => i.value),
          flowButtonIndex: flowIdx >= 0 ? flowIdx : undefined,
        } });
        toast('Template sent', 'ok');
      } catch (e) { fail(e); }
      busy(false);
      afterSend(c);
    });
  }

  if (ui.tab === 'flow') {
    const sel = el.querySelector('[name=flow]');
    let flows = [];
    try {
      flows = (await loadFlows()).filter((f) => ['DRAFT', 'PUBLISHED'].includes(f.status));
      sel.innerHTML = flows.length ? flows.map((f) => `<option value="${esc(f.id)}">${esc(f.name)} (${esc(f.status)})</option>`).join('') : '<option value="">No flows yet — create one in Flows</option>';
    } catch (e) { sel.innerHTML = `<option value="">${esc(e.code === 190 ? 'Token expired: reconnect the account to load flows' : e.message)}</option>`; }
    sendBtn.addEventListener('click', async () => {
      const f = flows.find((x) => x.id === sel.value);
      if (!f) return toast('Pick a flow', 'bad');
      busy(true);
      try {
        const info = await flowInfo(f.id);
        if (!info.entryScreen) throw new Error('Could not read the entry screen of this flow');
        await sendFlowMessage({ to: c.phone, from, flowId: f.id, flowName: f.name, status: f.status, screen: info.entryScreen,
          body: el.querySelector('[name=body]').value, cta: el.querySelector('[name=cta]').value, footer: 'Qunosis Connect' });
        toast('Flow sent', 'ok');
      } catch (e) { fail(e); }
      busy(false);
      afterSend(c);
    });
  }
}

// Type "/" to pick a saved reply
function quickReplyPicker(el, ta) {
  const pop = el.querySelector('.qr-pop');
  let items = [];
  let idx = 0;
  const close = () => { pop.classList.add('hidden'); items = []; };
  const pick = (r) => { ta.value = r.body; close(); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); };
  const draw = () => {
    pop.innerHTML = items.length ? items.map((r, i) => `<button class="qr-item ${i === idx ? 'active' : ''}" data-i="${i}"><b>/${esc(r.shortcut)}</b><span>${esc(r.title || '')}</span><small>${esc(r.body.slice(0, 120))}</small></button>`).join('')
      : `<div class="small muted" style="padding:10px 12px">No quick replies match. ${can('chats.edit') ? '<a href="#/quick-replies">Add one</a>' : ''}</div>`;
    pop.classList.remove('hidden');
  };
  const update = async () => {
    const m = ta.value.match(/^\/(\S*)$/);
    if (!m) { close(); return; }
    if (!quickReplies) { try { quickReplies = (await api('/api/quick-replies')).data; } catch { quickReplies = []; } }
    const q = m[1].toLowerCase();
    items = quickReplies.filter((r) => r.shortcut.toLowerCase().startsWith(q) || (r.title || '').toLowerCase().includes(q)).slice(0, 8);
    idx = 0;
    draw();
  };
  ta.addEventListener('input', update);
  ta.addEventListener('blur', () => setTimeout(close, 150));
  pop.addEventListener('mousedown', (e) => { const b = e.target.closest('[data-i]'); if (b) { e.preventDefault(); pick(items[Number(b.dataset.i)]); } });
  return {
    handle(e) {
      if (pop.classList.contains('hidden') || !items.length) { if (e.key === 'Escape') close(); return false; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); idx = (idx + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length; draw(); return true; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(items[idx]); return true; }
      if (e.key === 'Escape') { e.preventDefault(); close(); return true; }
      return false;
    },
  };
}

// ---- Refresh / open ---------------------------------------------------------

async function refresh(full = false) {
  const had = convs.length;
  await loadConversations();
  if (!onPage()) return;
  const active = conversations().find((x) => x.id === ui.active);
  if (active && !active.draft) await loadThread(ui.active);
  renderList();
  if (full || !active || (!had && convs.length)) renderThread(); else renderMessages();
  if (active?.unread) markRead(active);
}

async function open(id) {
  ui.active = id;
  const c = conversations().find((x) => x.id === id);
  renderList();
  await loadThread(id);
  if (!onPage()) return;
  renderThread();
  if (c?.unread) markRead(c);
}

async function markRead(c) {
  try {
    await api(`/api/conversations/${c.id}/read`, { method: 'POST' });
    const x = convs.find((v) => v.id === c.id);
    if (x) x.unread = 0;
    updateNavBadge();
    renderList();
  } catch { /* not important */ }
}

export async function mount(el, { params = [] } = {}) {
  const me = ++mountSeq;
  const left = () => me !== mountSeq || !onPage();
  root = el;
  // #/chats/<conversation id> opens that chat; #/chats/phone:<number> opens (or starts) a chat with that number
  const wantPhone = params[0]?.startsWith('phone:') ? params[0].slice(6).replace(/\D/g, '') : null;
  if (params[0] && !wantPhone) ui.active = decodeURIComponent(params[0]);
  quickReplies = null;
  assignees = [];
  el.style.overflow = 'hidden';
  el.innerHTML = `<div class="chats">
    <div class="conv-list">
      <div class="conv-search">
        <div class="row" style="gap:8px"><div class="row input grow" style="padding:0 10px">${icon('search', 'width="15" height="15" style="color:var(--faint)"')}
          <input name="q" placeholder="Search name or number" style="border:0;outline:none;padding:8px 0;flex:1;background:transparent"></div>
          ${can('chats.create') ? `<button class="btn icon-only" data-new title="New chat" aria-label="New chat">${icon('plus')}</button>` : ''}</div>
        <div class="conv-tabs"></div>
      </div>
      <div class="convs"></div>
    </div>
    <div class="thread"></div>
  </div>`;
  el.querySelector('[name=q]').addEventListener('input', (e) => { ui.search = e.target.value; renderList(); });
  renderTabs();
  el.querySelector('.conv-tabs').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-f]');
    if (!b || b.dataset.f === ui.filter) return;
    ui.filter = b.dataset.f;
    ui.active = null;
    renderTabs();
    loaded = false;
    renderList();
    await loadConversations();
    renderList();
    const list = conversations();
    if (!list.some((x) => x.id === ui.active)) { if (list[0]) open(list[0].id); else { ui.active = null; noThread(); } }
  });
  el.querySelector('.conv-search [data-new]')?.addEventListener('click', newChat);
  el.querySelector('.convs').addEventListener('click', (e) => {
    const c = e.target.closest('.conv');
    if (!c) return;
    showThread(true);
    open(c.dataset.id);
  });
  loaded = false;
  if (!TABS.some(([k]) => k === ui.filter)) ui.filter = 'all';
  renderList();
  root.querySelector('.thread').innerHTML = '<div class="empty-state"><span class="spinner"></span></div>';
  await loadConversations();
  if (left()) return;
  if (wantPhone) {
    let hit = convs.find((x) => x.contact?.phone === wantPhone);
    if (!hit) hit = (await api(`/api/conversations?q=${wantPhone}&per-page=5`).catch(() => ({ items: [] }))).items.find((x) => x.contact?.phone === wantPhone);
    if (left()) return;
    if (hit) {
      if (!convs.some((x) => x.id === hit.id)) convs.unshift(hit);
      ui.active = hit.id;
    } else if (wantPhone.length >= 8) {
      draft = { id: `new-${wantPhone}`, draft: true, name: prettyPhone(wantPhone), phone: wantPhone, color: colorFor(wantPhone), unread: 0, last: '', lastAt: null, canSend: canMessage(wantPhone), labels: [], status: 'open' };
      ui.tab = 'template';
      ui.active = draft.id;
    }
    history.replaceState(null, '', '#/chats');
  }
  // A link to one chat opens it straight away on phones too
  if (params[0]) showThread(true);
  const first = conversations()[0];
  await open(ui.active && conversations().some((c) => c.id === ui.active) ? ui.active : first?.id);
  if (left()) return; // left Chats while loading: don't start the poll
  document.addEventListener('message-sent', onSent);
  document.addEventListener('status-changed', onStatus);
  // New messages and delivery ticks arrive by webhook: check every 10 s
  clearInterval(poll);
  poll = setInterval(() => { if (!document.hidden) refresh(); }, 10_000);
}

export function unmount() {
  mountSeq++;
  clearInterval(poll);
  poll = null;
  document.removeEventListener('message-sent', onSent);
  document.removeEventListener('status-changed', onStatus);
  if (root) root.style.overflow = '';
}
