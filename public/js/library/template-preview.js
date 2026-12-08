// WhatsApp-style bubble for a message template (used by the template builder,
// the bot canvas and the bot test chat).
import { esc, icon } from '../core.js';
import { effective, BUTTON_TYPES } from './templates-store.js';

// WhatsApp formatting: *bold* _italic_ ~strike~ ```mono```
export function waFormat(s) {
  return esc(s)
    .replace(/```([\s\S]+?)```/g, '<code>$1</code>')
    .replace(/\*([^*\n]+)\*/g, '<b>$1</b>')
    .replace(/_([^_\n]+)_/g, '<i>$1</i>')
    .replace(/~([^~\n]+)~/g, '<s>$1</s>');
}
const fillVars = (s, ex = {}) => String(s || '').replace(/\{\{\s*(\d+)\s*\}\}/g, (m, n) => (ex[n] ? ex[n] : m));

export function templateBubble(t0, { replyAttr = false, time = '' } = {}) {
  const t = effective(t0);
  const h = t.header || { type: 'none' };
  let header = '';
  if (h.type === 'text' && h.text) header = `<div class="tb-h">${waFormat(fillVars(h.text, { 1: h.example }))}</div>`;
  if (['image', 'video', 'document', 'location'].includes(h.type)) {
    const ic = { image: 'image', video: 'play', document: 'file', location: 'pin' }[h.type];
    header = `<div class="tb-media ${h.type}">${icon(ic, 'width="30" height="30"')}<span>${esc(h.type)}</span></div>`;
  }
  const btns = t.buttons || [];
  const show = btns.length > 3 ? btns.slice(0, 2) : btns;
  const btnHtml = show.map((b) => {
    const ic = b.type === 'quick_reply' ? 'left' : BUTTON_TYPES[b.type]?.icon || 'chat';
    const attr = replyAttr && b.type === 'quick_reply' ? ` data-reply="${esc(b.text)}"` : '';
    return `<button class="tb-btn"${attr}>${b.type === 'quick_reply' ? '<span class="tb-qr">↩</span>' : icon(ic, 'width="15" height="15"')}${esc(b.text || 'Button')}</button>`;
  }).join('') + (btns.length > 3 ? `<button class="tb-btn">${icon('list', 'width="15" height="15"')}See all options</button>` : '');
  return `<div class="tb">
    <div class="tb-card">
      ${header}
      <div class="tb-body">${waFormat(fillVars(t.body, t.examples)) || '<span class="faint">Message body</span>'}</div>
      ${t.footer ? `<div class="tb-foot">${esc(t.footer)}</div>` : ''}
      <div class="tb-time">${esc(time || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}</div>
    </div>
    ${btnHtml ? `<div class="tb-btns">${btnHtml}</div>` : ''}
  </div>`;
}
