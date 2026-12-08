// Bot Studio: list of bots (shared Tabulator listing).
import { esc, toast, modal, errorBox } from '../core.js';
import { listPage, actionButtons, fmtDate } from '../ui/data-table.js';
import { loadBots, listBots, deleteBot, duplicateBot, newBot, createBot, botAccounts, STATUSES, STATUS_LABEL, STATUS_PILL } from './store.js';

export { fmtDate };
let list = null;
let seq = 0;

export async function mountList(el) {
  const me = ++seq;
  el.innerHTML = '<div class="page"><div class="empty"><span class="spinner"></span> Loading bots…</div></div>';
  try { await loadBots(true); } catch (e) {
    if (me === seq) el.innerHTML = `<div class="page">${errorBox(e, 'Could not load bots')}</div>`;
    return;
  }
  if (me !== seq) return;
  list = listPage(el, {
    title: 'Bot Studio',
    icon: 'bot',
    onNew: openNewBot,
    getData: listBots,
    searchText: (b) => `${b.title} ${b.description} ${b.account}`,
    empty: { title: 'No bots yet', text: 'Build a bot that answers customers automatically with menus, questions and replies.' },
    filters: [
      { key: 'status', label: 'Status', options: STATUSES.map((s) => [s, STATUS_LABEL[s]]), get: (b) => b.status },
      { key: 'ai', label: 'AI fallback', options: [['true', 'Yes'], ['false', 'No']], get: (b) => !!b.aiFallback },
    ],
    columns: [
      { title: 'Account', field: 'account', minWidth: 130, widthGrow: 1 },
      { title: 'Title', field: 'title', minWidth: 160, widthGrow: 2, formatter: (c) => `<a href="#/bot/edit/${esc(c.getRow().getData().id)}" class="bs-title">${esc(c.getValue())}</a>` },
      { title: 'Description', field: 'description', minWidth: 180, widthGrow: 3, headerSort: false, tooltip: true, formatter: (c) => `<span class="muted">${esc(c.getValue() || '—')}</span>` },
      { title: 'Status', field: 'status', width: 130, sorter: (a, b) => STATUSES.indexOf(a) - STATUSES.indexOf(b), formatter: (c) => `<span class="pill ${STATUS_PILL[c.getValue()]}">${STATUS_LABEL[c.getValue()]}</span>` },
      { title: 'AI Fallback', field: 'aiFallback', width: 145, formatter: (c) => (c.getValue() ? 'Yes' : 'No') },
      { title: 'Updated', field: 'updatedAt', width: 190, sorter: (a, b) => Date.parse(a) - Date.parse(b), formatter: (c) => fmtDate(c.getValue()) },
      { actions: () => actionButtons([
        { act: 'copy', icon: 'copy', title: 'Duplicate', kind: 'info' },
        { act: 'edit', icon: 'edit', title: 'Edit', kind: 'ok' },
        { act: 'delete', icon: 'trash', title: 'Delete', kind: 'bad' },
      ]) },
    ],
    onAction: (act, bot) => {
      if (act === 'edit') location.hash = `#/bot/edit/${bot.id}`;
      if (act === 'copy') duplicateBot(bot.id).then(() => { toast(`Duplicated "${bot.title}"`, 'ok'); list?.refresh(); }, (e) => toast(e.message, 'bad'));
      if (act === 'delete') confirmDelete(bot);
    },
  });
}

export function unmountList() { seq++; list?.destroy(); list = null; }

function confirmDelete(bot) {
  modal({
    title: 'Delete bot?',
    body: `<p style="margin:0">Delete <b>${esc(bot.title)}</b> and its whole flow? This can't be undone.</p>
      <p class="muted small">Tip: set the status to <b>Archived</b> instead if you might need it later.</p>`,
    footer: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="bs-del">Delete bot</button>',
    onMount: (el, close) => el.querySelector('#bs-del').addEventListener('click', async (ev) => {
      ev.currentTarget.disabled = true;
      try { await deleteBot(bot.id); close(); toast('Bot deleted'); list?.refresh(); } catch (e) { toast(e.message, 'bad'); ev.currentTarget.disabled = false; }
    }),
  });
}

export function accountOptions(accounts, selected) {
  if (!accounts.length) return '<option value="">No WhatsApp account yet. Connect one first</option>';
  return accounts.map((a) => `<option value="${esc(a.id)}" ${a.id === selected ? 'selected' : ''}>${esc(a.name)}${a.primary ? ' (primary)' : ''}</option>`).join('');
}

async function openNewBot() {
  let accounts = [];
  try { accounts = await botAccounts(); } catch { /* shown as "no account" */ }
  const def = (accounts.find((a) => a.primary) || accounts[0])?.id || '';
  modal({
    title: 'New bot',
    body: `
      <label class="field"><span>Title</span><input class="input" name="title" maxlength="60" placeholder="e.g. Welcome bot"></label>
      <label class="field"><span>Description <span class="faint">(optional)</span></span><textarea class="input" name="description" maxlength="200" placeholder="What does this bot do?"></textarea></label>
      <div class="grid2">
        <label class="field"><span>Account</span><select class="input" name="account">${accountOptions(accounts, def)}</select></label>
        <div class="field"><span>AI fallback</span>
          <label class="row" style="height:38px"><span class="switch"><input type="checkbox" name="ai"><span></span></span><span class="small muted">AI replies when no trigger matches</span></label></div>
      </div>`,
    footer: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="bs-create">Create and open editor</button>',
    onMount: (el, close) => {
      const btn = el.querySelector('#bs-create');
      const go = async () => {
        const title = el.querySelector('[name=title]').value.trim();
        if (!title) { el.querySelector('[name=title]').focus(); return toast('Give the bot a title', 'bad'); }
        btn.disabled = true;
        try {
          const bot = await createBot(newBot({
            title, description: el.querySelector('[name=description]').value.trim(),
            accountId: el.querySelector('[name=account]').value, aiFallback: el.querySelector('[name=ai]').checked,
          }));
          close();
          location.hash = `#/bot/edit/${bot.id}`;
        } catch (e) { toast(e.message, 'bad'); btn.disabled = false; }
      };
      el.querySelector('#bs-create').addEventListener('click', go);
      el.querySelector('[name=title]').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      setTimeout(() => el.querySelector('[name=title]').focus(), 0);
    },
  });
}
