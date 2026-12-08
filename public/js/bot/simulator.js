// Test chat for Bot Studio: walks the bot graph in the browser (no messages
// are sent). Highlights the active node on the canvas.
import { esc, icon } from '../core.js';
import { isTrigger, outputsOf, templateReplies, listBots } from './store.js';
import { getAnyTemplate as getTemplate, effective, varsIn } from '../library/templates-store.js';
import { getFlow } from '../library/flows-store.js';
import { templateBubble, waFormat } from '../library/template-preview.js';

const VALID = {
  text: (v) => v.trim().length > 0,
  number: (v) => /^-?\d+(\.\d+)?$/.test(v.trim()),
  email: (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()),
  phone: (v) => /^\+?\d{10,15}$/.test(v.replace(/[\s-]/g, '')),
  date: (v) => !Number.isNaN(Date.parse(v.trim())),
};

export function createSimulator(box, { getBot: getEditorBot, onClose, onActive }) {
  let otherBot = null; // set when a Go to step jumps into another bot
  const getBot = () => otherBot || getEditorBot();
  const sim = { activeNode: null, destroy, graphChanged };
  let waiting = null; // { node, kind, turns }
  let vars = { phone: '919876543210' };

  box.innerHTML = `
    <div class="side-h">
      <span class="bn-ic">${icon('play')}</span>
      <div class="grow"><b>Test bot</b><div class="small muted">Runs in your browser. Nothing is sent to WhatsApp.</div></div>
      <button class="btn ghost icon-btn" id="sim-reset" title="Restart">${icon('refresh')}</button>
      <button class="btn ghost icon-btn" id="sim-close" title="Close">${icon('x')}</button>
    </div>
    <div class="sim-quick" id="sim-quick"></div>
    <div class="sim-msgs" id="sim-msgs"></div>
    <form class="sim-input" id="sim-form">
      <input class="input" id="sim-text" placeholder="Type a message as the customer…" autocomplete="off">
      <button class="send-btn" title="Send">${icon('send')}</button>
    </form>`;
  const msgs = box.querySelector('#sim-msgs');
  const input = box.querySelector('#sim-text');

  box.querySelector('#sim-close').addEventListener('click', onClose);
  box.querySelector('#sim-reset').addEventListener('click', reset);
  box.querySelector('#sim-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (!v) return;
    input.value = '';
    userSays(v);
  });
  msgs.addEventListener('click', (e) => {
    const b = e.target.closest('[data-reply]');
    if (b && !b.disabled) userSays(b.dataset.reply);
  });
  box.querySelector('#sim-quick').addEventListener('click', (e) => {
    const t = e.target.closest('[data-trigger]')?.dataset.trigger;
    if (!t) return;
    const n = getBot().nodes.find((x) => x.type === t);
    note(t === 't_campaign' ? 'Customer replied to a campaign' : 'Agent handed the chat back to the bot');
    if (n) follow(n, 'out');
  });

  function reset() {
    otherBot = null;
    waiting = null;
    vars = { phone: '919876543210' };
    setActive(null);
    msgs.innerHTML = '';
    renderQuick();
    note('Send a message to start, e.g. "hi"');
  }
  function renderQuick() {
    const bot = getBot();
    const q = [];
    if (bot.nodes.some((n) => n.type === 't_campaign')) q.push(`<button class="btn sm" data-trigger="t_campaign">${icon('megaphone')} Simulate campaign reply</button>`);
    if (bot.nodes.some((n) => n.type === 't_handoff')) q.push(`<button class="btn sm" data-trigger="t_handoff">${icon('headphones')} Simulate handoff return</button>`);
    box.querySelector('#sim-quick').innerHTML = q.join('');
    box.querySelector('#sim-quick').classList.toggle('hidden', !q.length);
  }
  function graphChanged() { renderQuick(); }
  let delayTimer = null;
  let dead = false;
  // Closing the test panel (or the editor) stops a pending Delay step
  function destroy() { dead = true; clearTimeout(delayTimer); setActive(null); }
  function setActive(id) { sim.activeNode = otherBot ? null : id; onActive?.(); }

  const fill = (s) => String(s || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => (k in vars ? vars[k] : `{{${k}}}`));
  function add(html, cls) {
    msgs.insertAdjacentHTML('beforeend', `<div class="bubble ${cls}">${html}</div>`);
    msgs.scrollTop = msgs.scrollHeight;
  }
  const bot = (html, extra = '') => add(`${html}${extra}`, 'in');
  const note = (t) => { msgs.insertAdjacentHTML('beforeend', `<div class="sys-note">${esc(t)}</div>`); msgs.scrollTop = msgs.scrollHeight; };
  const disableOld = () => msgs.querySelectorAll('[data-reply]').forEach((b) => { b.disabled = true; });

  function userSays(text) {
    disableOld();
    add(`<span class="txt">${esc(text)}</span>`, 'out');
    const b = getBot();
    if (waiting) {
      const w = waiting;
      const n = b.nodes.find((x) => x.id === w.node);
      if (!n) { waiting = null; return userSays(text); }
      if (w.kind === 'menu') {
        const opts = n.type === 'template' ? templateReplies(n).map((r) => ({ id: r.id, title: r.label })) : (n.data.buttons || []);
        const btn = opts.find((x) => x.title.trim().toLowerCase() === text.trim().toLowerCase());
        waiting = null;
        return follow(n, btn ? btn.id : 'fallback', !btn);
      }
      if (w.kind === 'address') {
        vars[n.data.variable || 'address'] = text.trim();
        note(`Saved {{${n.data.variable || 'address'}}}`);
        waiting = null;
        return follow(n, 'out');
      }
      if (w.kind === 'capture') {
        if (!(VALID[n.data.validation] || VALID.text)(text)) { bot(`<span class="txt">${waFormat(fill(n.data.error))}</span>`); return; }
        vars[n.data.variable || 'answer'] = text.trim();
        note(`Saved {{${n.data.variable}}} = "${text.trim()}"`);
        waiting = null;
        return follow(n, 'out');
      }
      if (w.kind === 'location') { waiting = null; note('Location received'); return follow(n, 'out'); }
      if (w.kind === 'ai') {
        w.turns += 1;
        bot(`<span class="txt">🤖 (AI reply, demo) Thanks for asking about "${esc(text)}". With the backend connected, AI answers here using your instructions.</span>`);
        if (w.turns >= Number(n.data.maxTurns || 3)) { waiting = null; follow(n, 'out'); }
        return;
      }
    }
    // Find a trigger
    const kw = b.nodes.find((n) => n.type === 't_keyword' && (n.data.keywords || []).some((k) => text.toLowerCase().includes(k.toLowerCase())));
    const any = b.nodes.find((n) => n.type === 't_any');
    const t = kw || any;
    if (t) { note(`Trigger: ${kw ? `keyword "${(kw.data.keywords || []).find((k) => text.toLowerCase().includes(k.toLowerCase()))}"` : 'any message'}`); return follow(t, 'out'); }
    if (b.aiFallback) { bot('<span class="txt">🤖 (AI fallback, demo) No trigger matched, so AI would reply here.</span>'); return; }
    note('No trigger matched and AI fallback is off, so the bot stays quiet.');
  }

  function follow(n, port, isFallback = false) {
    const b = getBot();
    const e = b.edges.find((x) => x.from === n.id && x.fromPort === port);
    if (!e) {
      if (isFallback && ['menu', 'media_buttons', 'template'].includes(n.type)) {
        note('No option matched and Fallback is not connected. Showing the menu again.');
        return run(n.id);
      }
      setActive(null);
      return note(isTrigger(n) ? 'This trigger is not connected to any node.' : 'End of conversation. No further bot messages.');
    }
    run(e.to);
  }

  function run(id, guard = 0) {
    const b = getBot();
    const n = b.nodes.find((x) => x.id === id);
    if (!n || guard > 40) return note('Stopped: too many steps in a row (loop?).');
    setActive(n.id);
    const d = n.data;
    const next = () => {
      const e = b.edges.find((x) => x.from === n.id && x.fromPort === 'out');
      if (!e) { setActive(null); return note('End of conversation. No further bot messages.'); }
      run(e.to, guard + 1);
    };
    switch (n.type) {
      case 'message': bot(`<span class="txt">${waFormat(fill(d.text))}</span>`); return next();
      case 'menu':
        bot(`<span class="txt">${waFormat(fill(d.text))}</span>`, `<div class="sim-btns">${(d.buttons || []).map((x) => `<button data-reply="${esc(x.title)}">${d.style === 'list' ? '☰ ' : ''}${esc(x.title)}</button>`).join('')}</div>`);
        waiting = { node: n.id, kind: 'menu' };
        return;
      case 'flow':
        bot(`<span class="txt">${waFormat(fill(d.text))}</span><span class="tagline">Flow: ${esc((d.localId && getFlow(d.localId)?.name) || d.flowName || 'not selected')}</span>`, `<div class="wa-btn">${icon('external')} ${esc(d.cta || 'Open form')}</div>`);
        return next();
      case 'media':
        bot(`<div class="sim-media">${icon(d.mediaType === 'image' ? 'image' : 'file', 'width="28" height="28"')}<span>${esc(d.mediaType)}</span></div>${d.caption ? `<span class="txt">${waFormat(fill(d.caption))}</span>` : ''}`);
        return next();
      case 'location':
        if (d.mode === 'request') {
          bot(`<span class="txt">${waFormat(fill(d.text))}</span>`, `<div class="sim-btns"><button data-reply="📍 Location shared">📍 Send location</button></div>`);
          waiting = { node: n.id, kind: 'location' };
          return;
        }
        bot(`<div class="sim-media">${icon('pin', 'width="28" height="28"')}<span><b>${esc(d.name)}</b><br>${esc(d.address || `${d.lat}, ${d.lng}`)}</span></div>`);
        return next();
      case 'capture':
        bot(`<span class="txt">${waFormat(fill(d.question))}</span>`);
        waiting = { node: n.id, kind: 'capture' };
        return;
      case 'ai':
        note('AI node: ask anything (demo replies)');
        waiting = { node: n.id, kind: 'ai', turns: 0 };
        return;
      case 'api': {
        note(`API ${d.method} ${d.url} → 200 OK (simulated)`);
        vars[d.saveAs || 'api_result'] = '{…}';
        const e = b.edges.find((x) => x.from === n.id && x.fromPort === 'success');
        if (!e) { setActive(null); return note('End of conversation. No further bot messages.'); }
        return run(e.to, guard + 1);
      }
      case 'media_buttons':
        bot(`<div class="sim-media">${icon(d.mediaType === 'image' ? 'image' : d.mediaType === 'video' ? 'play' : 'file', 'width="28" height="28"')}<span>${esc(d.mediaType)}</span></div><span class="txt">${waFormat(fill(d.text))}</span>${d.footer ? `<span class="tagline">${esc(d.footer)}</span>` : ''}`,
          `<div class="sim-btns">${(d.buttons || []).map((x) => `<button data-reply="${esc(x.title)}">${esc(x.title)}</button>`).join('')}</div>`);
        waiting = { node: n.id, kind: 'menu' };
        return;
      case 'cta_url':
        bot(`${d.header ? `<b>${waFormat(fill(d.header))}</b><br>` : ''}<span class="txt">${waFormat(fill(d.text))}</span>${d.footer ? `<span class="tagline">${esc(d.footer)}</span>` : ''}`,
          `<a class="wa-btn" href="${esc(d.url)}" target="_blank" rel="noopener">${icon('external')} ${esc(d.button || 'Open')}</a>`);
        return next();
      case 'template': {
        const t = d.templateId && getTemplate(d.templateId);
        if (!t) { note('Template node has no template selected.'); return next(); }
        const e = effective(t);
        const ex = Object.fromEntries(varsIn(e.body).map((k) => [k, fill(d.params?.[k] || e.examples?.[k] || '')]));
        msgs.insertAdjacentHTML('beforeend', `<div class="sim-tpl">${templateBubble({ ...e, examples: ex }, { replyAttr: true })}</div>`);
        msgs.scrollTop = msgs.scrollHeight;
        if (templateReplies(n).length) { waiting = { node: n.id, kind: 'menu' }; return; }
        return next();
      }
      case 'address':
        bot(`<span class="txt">${waFormat(fill(d.text))}</span>`, '<div class="sim-btns"><button data-reply="12, MG Road, Ahmedabad 380009">🏠 Provide address</button></div>');
        waiting = { node: n.id, kind: 'address' };
        return;
      case 'contact':
        bot(`<div class="sim-media">${icon('phone', 'width="28" height="28"')}<span><b>${esc(d.name)}</b><br>${esc(d.phone)}${d.org ? `<br>${esc(d.org)}` : ''}</span></div>`, '<div class="wa-btn">Save contact</div>');
        return next();
      case 'sticker':
        bot('<div class="sim-sticker">🌟</div>');
        return next();
      case 'reaction': {
        const last = [...msgs.querySelectorAll('.bubble.out')].pop();
        if (last) last.insertAdjacentHTML('beforeend', `<span class="sim-react">${esc(d.emoji || '👍')}</span>`);
        return next();
      }
      case 'condition': {
        const v = vars[d.variable];
        const num = (x) => Number(String(x).replace(/[^\d.-]/g, ''));
        const val = fill(d.value);
        const ok = {
          equals: () => String(v ?? '').toLowerCase() === val.toLowerCase(),
          not_equals: () => String(v ?? '').toLowerCase() !== val.toLowerCase(),
          contains: () => String(v ?? '').toLowerCase().includes(val.toLowerCase()),
          gt: () => num(v) > num(val),
          lt: () => num(v) < num(val),
          exists: () => v != null && String(v) !== '',
          not_exists: () => v == null || String(v) === '',
        }[d.op]?.() ?? false;
        note(`Condition {{${d.variable}}} → ${ok ? 'True' : 'False'}`);
        const e = b.edges.find((x) => x.from === n.id && x.fromPort === (ok ? 'true' : 'false'));
        if (!e) { setActive(null); return note('End of conversation. No further bot messages.'); }
        return run(e.to, guard + 1);
      }
      case 'delay': {
        const typing = document.createElement('div');
        typing.className = 'sim-typing';
        typing.innerHTML = `<span></span><span></span><span></span><small>waiting ${esc(d.amount)} ${esc(d.unit)} (1 s in test)</small>`;
        msgs.append(typing);
        msgs.scrollTop = msgs.scrollHeight;
        delayTimer = setTimeout(() => { if (dead || !typing.isConnected) return; typing.remove(); next(); }, 1000);
        return;
      }
      case 'set_var':
        if (d.variable) vars[d.variable] = fill(d.value);
        note(`${d.variable ? `Set {{${d.variable}}} = "${fill(d.value)}"` : ''}${d.variable && d.tag ? ' · ' : ''}${d.tag ? `Tagged #${d.tag}` : ''}`);
        return next();
      case 'goto': {
        const target = !d.botId || d.botId === getEditorBot().id ? getEditorBot() : listBots().find((x) => x.id === d.botId);
        if (!target) { setActive(null); return note('Go to: target bot not found.'); }
        otherBot = target.id === getEditorBot().id ? null : target;
        if (otherBot) note(`Jumped to bot "${target.title}"`);
        let to = d.nodeId;
        if (!to) {
          const trg = target.nodes.find((x) => x.type === 't_any') || target.nodes.find(isTrigger);
          to = trg && target.edges.find((x) => x.from === trg.id)?.to;
        }
        if (!to) { setActive(null); return note('Go to: no step to jump to.'); }
        return run(to, guard + 1);
      }
      case 'handoff':
        bot(`<span class="txt">${waFormat(fill(d.text))}</span>`);
        note(`Handed off to ${d.team}. The bot stops here.`);
        setActive(null);
        return;
      default:
        if (outputsOf(n).length) return next();
    }
  }

  reset();
  setTimeout(() => input.focus(), 0);
  return sim;
}
