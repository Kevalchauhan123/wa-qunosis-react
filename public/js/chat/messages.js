// Chat thread renderer: turns API messages into WhatsApp-style bubbles.
// Handles every message type (text, media, location, contacts, interactive,
// templates, flows, reactions, replies, system notes) plus the small details:
// grouping and tails, reply quotes, forwarded labels, reactions, ticks with
// times, sender labels, WhatsApp text formatting, big emoji, failed sends.
import { esc, icon, utc, prettyNumber, toast } from '../core.js';
import { authBlob } from '../auth.js';

const GROUP_MS = 3 * 60 * 1000;
// Links from message data (media, buttons, ads) are only used when they are web links:
// a saved "javascript:" link must never become something you can click.
const webUrl = (u) => (typeof u === 'string' && /^https?:\/\//i.test(u.trim()) ? u.trim() : null);
const MEDIA = ['image', 'video', 'audio', 'document', 'sticker'];

// ---- Small helpers ----------------------------------------------------------

const timeOf = (m) => new Date(utc(m.time));
const hhmm = (d) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const full = (s) => (s ? new Date(utc(s)).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

export function dayLabel(d) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const that = new Date(d); that.setHours(0, 0, 0, 0);
  const diff = Math.round((today - that) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff > 1 && diff < 7) return that.toLocaleDateString('en-GB', { weekday: 'long' });
  return that.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

/** WhatsApp formatting: *bold* _italic_ ~strike~ `code` ```block``` > quote, plus links. Input is plain text. */
export function formatText(raw) {
  let s = esc(raw ?? '');
  const blocks = [];
  s = s.replace(/```([\s\S]+?)```/g, (_, c) => { blocks.push(c); return `\u0000${blocks.length - 1}\u0000`; });
  s = s.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  const edge = '(^|[\\s([{"\'>])';
  const end = '(?=$|[\\s.,!?:;)\\]}"\'<])';
  s = s.replace(new RegExp(`${edge}\\*(?!\\s)([^*\\n]+?)\\*${end}`, 'g'), '$1<b>$2</b>');
  s = s.replace(new RegExp(`${edge}_(?!\\s)([^_\\n]+?)_${end}`, 'g'), '$1<i>$2</i>');
  s = s.replace(new RegExp(`${edge}~(?!\\s)([^~\\n]+?)~${end}`, 'g'), '$1<s>$2</s>');
  s = s.replace(/(^|\n)&gt; ?([^\n]*)/g, '$1<span class="wq">$2</span>');
  s = s.replace(/\bhttps?:\/\/[^\s<]+[^\s<.,!?:;)\]'"]/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code class="wblock">${blocks[i]}</code>`);
}

const emojiOnly = (t) => {
  const s = String(t || '').trim();
  if (!s || s.length > 24 || !/^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|‍|️|⃣|\s)+$/u.test(s)) return 0;
  const n = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].filter((x) => x.segment.trim()).length;
  return n <= 3 ? n : 0;
};

function ticksHtml(status) {
  if (status === 'failed') return `<span class="tk fail" title="Not delivered">${icon('alert')}</span>`;
  if (status === 'accepted' || !status) return `<span class="tk pend" title="Sending">${icon('clock')}</span>`;
  const double = status === 'delivered' || status === 'read';
  return `<svg class="tk ${status === 'read' ? 'read' : ''}" viewBox="0 0 18 11" width="17" height="11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${double
    ? '<path d="M1 6l3 3 6-7"/><path d="M7 9l1 0 6-7"/>' : '<path d="M3 6l3 3 6-7"/>'}</svg>`;
}

function metaHtml(m, { overlay = false } = {}) {
  const d = timeOf(m);
  const times = [`Sent ${full(m.time)}`, m.deliveredAt && `Delivered ${full(m.deliveredAt)}`, m.readAt && `Read ${full(m.readAt)}`, m.failedAt && `Failed ${full(m.failedAt)}`].filter(Boolean).join('\n');
  return `<span class="bmeta${overlay ? ' over' : ''}" title="${esc(m.direction === 'out' ? times : `Received ${full(m.time)}`)}">${hhmm(d)}${m.direction === 'out' ? ticksHtml(m.status) : ''}</span>`;
}

const fileExt = (name, mime) => {
  const e = String(name || '').split('.').pop();
  if (e && e !== name && e.length <= 5) return e.toUpperCase();
  return (String(mime || '').split('/').pop() || 'FILE').slice(0, 4).toUpperCase();
};

/** One-line summary of a message, for reply quotes. */
export function summary(m) {
  const p = m.payload || {};
  const it = p.interactive || {};
  switch (m.type) {
    case 'text': return m.body || p.text?.body || '';
    case 'image': return `📷 ${p.image?.caption || 'Photo'}`;
    case 'video': return `🎬 ${p.video?.caption || 'Video'}`;
    case 'audio': return p.audio?.voice ? '🎤 Voice message' : '🎵 Audio';
    case 'document': return `📄 ${p.document?.filename || p.document?.caption || 'Document'}`;
    case 'sticker': return '🌟 Sticker';
    case 'location': return `📍 ${p.location?.name || 'Location'}`;
    case 'contacts': return `👤 ${(p.contacts || []).map((c) => c.name?.formatted_name).filter(Boolean).join(', ') || 'Contact'}`;
    case 'template': return m.body || `Template: ${m.templateName || p.template?.name || ''}`;
    case 'flow_reply': return '📋 Form submitted';
    case 'button': return p.button?.text || m.body || 'Button';
    case 'interactive':
      if (it.type === 'button_reply') return it.button_reply?.title || m.body;
      if (it.type === 'list_reply') return it.list_reply?.title || m.body;
      if (it.type === 'flow') return `📋 ${it.body?.text || 'Form'}`;
      return it.body?.text || m.body || 'Message';
    default: return m.body || m.type;
  }
}

// ---- Pieces of a bubble -----------------------------------------------------

function mediaPart(m) {
  const p = m.payload || {};
  const part = p[m.type] || {};
  const src = webUrl(part.link) ? esc(webUrl(part.link)) : null; // sent by us with a public link
  const caption = part.caption ? `<div class="txt cap">${formatText(part.caption)}</div>` : '';
  const id = esc(m.id);
  switch (m.type) {
    case 'image':
      return `<div class="b-media img"><img alt="Photo" ${src ? `src="${src}"` : `data-media-img="${id}"`} loading="lazy" data-zoom>
        ${src ? '' : '<span class="b-load"><span class="spinner"></span></span>'}${caption ? '' : metaHtml(m, { overlay: true })}</div>${caption}`;
    case 'sticker':
      return `<div class="b-sticker"><img alt="Sticker" ${src ? `src="${src}"` : `data-media-img="${id}"`} loading="lazy">${metaHtml(m, { overlay: true })}</div>`;
    case 'video':
      return `<div class="b-media vid">${src
        ? `<video src="${src}" controls preload="metadata" playsinline></video>`
        : `<button class="b-play" data-media-video="${id}" title="Play video">${icon('play')}</button><span class="b-vlabel">${icon('video')} Video</span>`}
        ${caption ? '' : metaHtml(m, { overlay: true })}</div>${caption}`;
    case 'audio':
      return `<div class="b-audio${part.voice ? ' voice' : ''}"><span class="b-aic">${icon(part.voice ? 'mic' : 'play')}</span>
        ${src ? `<audio src="${src}" controls preload="metadata"></audio>` : `<audio controls preload="none" data-media-audio="${id}"></audio>`}</div>`;
    case 'document': {
      const name = part.filename || part.caption || 'Document';
      return `<div class="b-doc"><span class="b-ext">${esc(fileExt(name, part.mime_type))}</span>
        <div class="b-dname"><b>${esc(name)}</b><small>${esc(part.mime_type || 'Document')}</small></div>
        ${src ? `<a class="b-dl" href="${src}" target="_blank" rel="noopener" title="Open">${icon('download')}</a>`
          : `<button class="b-dl" data-media-doc="${id}" data-name="${esc(name)}" title="Download">${icon('download')}</button>`}</div>
        ${part.caption && part.filename ? `<div class="txt cap">${formatText(part.caption)}</div>` : ''}`;
    }
    default: return '';
  }
}

function locationPart(l) {
  const lat = Number(l.latitude);
  const lng = Number(l.longitude);
  const ok = Number.isFinite(lat) && Number.isFinite(lng);
  const maps = ok ? `https://www.google.com/maps/search/?api=1&query=${lat},${lng}` : (l.url || '#');
  return `<a class="b-loc" href="${esc(maps)}" target="_blank" rel="noopener noreferrer">
    <span class="b-map"><span class="b-pin">${icon('pin')}</span></span>
    <span class="b-locinfo">${l.name ? `<b>${esc(l.name)}</b>` : '<b>Location</b>'}${l.address ? `<small>${esc(l.address)}</small>` : ''}
      ${ok ? `<small class="faint">${lat.toFixed(5)}, ${lng.toFixed(5)}</small>` : ''}</span></a>`;
}

function contactsPart(list) {
  return (list || []).map((c) => {
    const name = c.name?.formatted_name || [c.name?.first_name, c.name?.last_name].filter(Boolean).join(' ') || 'Contact';
    const ini = name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
    const phones = (c.phones || []).map((ph) => `<a href="tel:${esc(String(ph.phone || '').replace(/[^\d+]/g, ''))}">${esc(ph.phone)}</a>${ph.type ? ` <span class="faint">${esc(String(ph.type).toLowerCase())}</span>` : ''}`);
    const emails = (c.emails || []).map((e) => `<a href="mailto:${esc(e.email)}">${esc(e.email)}</a>`);
    return `<div class="b-contact"><span class="b-cav">${esc(ini || '?')}</span>
      <div class="b-cinfo"><b>${esc(name)}</b>${c.org?.company ? `<small>${esc(c.org.company)}</small>` : ''}
        ${[...phones, ...emails].map((x) => `<small>${x}</small>`).join('')}</div></div>`;
  }).join('');
}

const btnRow = (label, ic = 'reply', href = null) => (webUrl(href)
  ? `<a class="b-btn" href="${esc(webUrl(href))}" target="_blank" rel="noopener noreferrer">${icon(ic)}${esc(label)}</a>`
  : `<span class="b-btn">${icon(ic)}${esc(label)}</span>`);

function headerPart(h) {
  if (!h) return '';
  if (h.type === 'text' && h.text) return `<div class="hdr">${formatText(h.text)}</div>`;
  const media = h[h.type] && webUrl(h[h.type].link) ? { ...h[h.type], link: webUrl(h[h.type].link) } : null;
  if (h.type === 'image' && media?.link) return `<div class="b-media img hdrimg"><img src="${esc(media.link)}" alt="" loading="lazy" data-zoom></div>`;
  if (h.type === 'video' && media?.link) return `<div class="b-media vid hdrimg"><video src="${esc(media.link)}" controls preload="metadata"></video></div>`;
  if (h.type === 'document' && media?.link) return `<div class="b-doc"><span class="b-ext">${esc(fileExt(media.filename, ''))}</span><div class="b-dname"><b>${esc(media.filename || 'Document')}</b></div><a class="b-dl" href="${esc(media.link)}" target="_blank" rel="noopener">${icon('download')}</a></div>`;
  return '';
}

/** Our interactive messages (buttons, list, link button, flow, location/address request). */
function interactiveOut(m) {
  const it = m.payload?.interactive || {};
  const a = it.action || {};
  const chip = it.type === 'flow' ? `<div class="b-chip">${icon('clipboard')} ${m.payload?.flowName ? `Flow: ${esc(m.payload.flowName)}` : 'Form'}</div>` : '';
  const body = `${chip}${headerPart(it.header)}<div class="txt">${formatText(it.body?.text || m.body || '')}</div>${it.footer?.text ? `<div class="ftr">${esc(it.footer.text)}</div>` : ''}`;
  let btns = '';
  switch (it.type) {
    case 'button': btns = (a.buttons || []).map((b) => btnRow(b.reply?.title || b.title || 'Button')).join(''); break;
    case 'list': {
      const rows = (a.sections || []).map((s) => `${s.title ? `<div class="b-lsec">${esc(s.title)}</div>` : ''}${(s.rows || []).map((r) => `<div class="b-lrow"><b>${esc(r.title)}</b>${r.description ? `<small>${esc(r.description)}</small>` : ''}</div>`).join('')}`).join('');
      btns = `<button class="b-btn" data-list-toggle>${icon('list')}${esc(a.button || 'Options')}</button><div class="b-list hidden">${rows}</div>`;
      break;
    }
    case 'cta_url': btns = btnRow(a.parameters?.display_text || 'Open link', 'external', a.parameters?.url); break;
    case 'flow': {
      const pr = a.parameters || {};
      btns = btnRow(pr.flow_cta || 'Open form', 'clipboard');
      break;
    }
    case 'location_request_message': btns = btnRow('Send location', 'pin'); break;
    case 'address_message': btns = btnRow('Provide address', 'pin'); break;
    default: break;
  }
  return { body, btns };
}

/** Template: header/footer/buttons from the saved template, with the values we sent. */
function templatePart(m, templates) {
  const t = m.payload?.template || {};
  const def = (templates || []).find((x) => x.name === (m.templateName || t.name) && (!t.language?.code || x.language === t.language.code))
    || (templates || []).find((x) => x.name === (m.templateName || t.name));
  const comps = def?.components || [];
  const sent = t.components || [];
  const vals = (type) => (sent.find((c) => c.type === type)?.parameters || []).map((x) => x.text ?? '');
  const fill = (text, v) => String(text || '').replace(/\{\{\s*(\d+)\s*\}\}/g, (_, i) => v[Number(i) - 1] ?? `{{${i}}}`);
  const H = comps.find((c) => c.type === 'HEADER');
  const B = comps.find((c) => c.type === 'BODY');
  const F = comps.find((c) => c.type === 'FOOTER');
  const BT = comps.find((c) => c.type === 'BUTTONS');
  let header = '';
  if (H?.format === 'TEXT') header = `<div class="hdr">${formatText(fill(H.text, vals('header')))}</div>`;
  else if (H && ['IMAGE', 'VIDEO', 'DOCUMENT', 'LOCATION'].includes(H.format)) {
    const p = sent.find((c) => c.type === 'header')?.parameters?.[0] || {};
    const link = p.image?.link || p.video?.link || p.document?.link;
    header = H.format === 'IMAGE' && link ? `<div class="b-media img hdrimg"><img src="${esc(link)}" alt="" loading="lazy" data-zoom></div>`
      : `<div class="b-hph">${icon(H.format === 'VIDEO' ? 'video' : H.format === 'DOCUMENT' ? 'file' : H.format === 'LOCATION' ? 'pin' : 'image')}<span>${esc(H.format.toLowerCase())}</span></div>`;
  }
  const bodyText = m.body || fill(B?.text, vals('body')) || `Template: ${m.templateName || t.name || ''}`;
  const ICONS = { QUICK_REPLY: 'reply', URL: 'external', PHONE_NUMBER: 'phone', FLOW: 'clipboard', COPY_CODE: 'copy', OTP: 'copy' };
  const btns = (BT?.buttons || []).map((b) => btnRow(b.text || b.type, ICONS[b.type] || 'reply', b.type === 'URL' ? b.url?.replace(/\{\{\d+\}\}/, '') : null)).join('');
  return {
    body: `<div class="b-chip">${icon('template')} ${esc(m.templateName || t.name || 'Template')}</div>${header}<div class="txt">${formatText(bodyText)}</div>${F?.text ? `<div class="ftr">${esc(F.text)}</div>` : ''}`,
    btns,
  };
}

// "screen_0_First_name_0" -> "First name"; "0_Female" -> "Female"
const fLabel = (k) => String(k).replace(/^screen_\d+_/i, '').replace(/_\d+$/, '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const fValue = (v) => (Array.isArray(v) ? v.map(fValue).join(', ') : String(v ?? '').replace(/^\d+_(.+)$/, (_, x) => x.replace(/_/g, ' ')));

function flowReplyPart(m) {
  const r = m.payload?.flow_response || {};
  const rows = Object.entries(r).filter(([k]) => k !== 'flow_token');
  return `<div class="b-form"><div class="b-formh">${icon('clipboard')}<b>Form submitted</b></div>
    <dl>${rows.map(([k, v]) => `<dt>${esc(fLabel(k))}</dt><dd>${esc(fValue(v)) || '<span class="faint">—</span>'}</dd>`).join('') || '<dd class="faint">No answers</dd>'}</dl></div>`;
}

function quotePart(m, byWamid, names) {
  const ctx = m.payload?.context;
  const ref = ctx?.id && byWamid.get(ctx.id);
  if (!ref) return '';
  const who = ref.direction === 'out' ? (ref.bot ? `🤖 ${ref.bot}` : 'You') : names.contact;
  return `<button class="b-quote ${ref.direction}" data-goto="${esc(ref.id)}"><b>${esc(who)}</b><span>${esc(summary(ref).replace(/[*_~`]/g, '').slice(0, 160))}</span></button>`;
}

function forwardedPart(m) {
  const c = m.payload?.context;
  if (!c?.forwarded && !c?.frequently_forwarded) return '';
  return `<div class="b-fwd">${icon('forward')}${c.frequently_forwarded ? 'Forwarded many times' : 'Forwarded'}</div>`;
}

function referralPart(m) {
  const r = m.payload?.referral;
  if (!r) return '';
  return `<a class="b-ref" ${webUrl(r.source_url) ? `href="${esc(webUrl(r.source_url))}" target="_blank" rel="noopener noreferrer"` : ''}>
    <small>From ${esc(r.source_type || 'ad')}</small><b>${esc(r.headline || 'Ad')}</b>${r.body ? `<span>${esc(r.body)}</span>` : ''}</a>`;
}

// ---- Whole thread -----------------------------------------------------------

/**
 * @param {object[]} messages API messages, oldest first
 * @param {{contact:string, templates?:object[], more?:boolean}} ctx
 */
export function threadHtml(messages, ctx) {
  const names = { contact: ctx.contact || 'Customer' };
  const byWamid = new Map(messages.filter((m) => m.wamid).map((m) => [m.wamid, m]));

  // Reactions attach to the message they react to (latest one per side wins; empty emoji = removed)
  const reactions = new Map();
  const orphanReactions = [];
  messages.filter((m) => m.type === 'reaction').forEach((m) => {
    const r = m.payload?.reaction || {};
    const target = r.message_id && byWamid.get(r.message_id);
    if (!target) { if (r.emoji) orphanReactions.push(m); return; }
    const cur = reactions.get(target.id) || {};
    cur[m.direction] = r.emoji || null;
    reactions.set(target.id, cur);
  });

  const out = [];
  if (ctx.more) out.push('<button class="load-earlier" data-earlier>Load earlier messages</button>');
  let lastDay = '';
  let prev = null;
  messages.forEach((m) => {
    if (m.type === 'reaction' && !orphanReactions.includes(m)) return;
    const d = timeOf(m);
    const day = d.toDateString();
    if (day !== lastDay) { out.push(`<div class="day"><span>${esc(dayLabel(d))}</span></div>`); lastDay = day; prev = null; }

    // System notices sit in the middle
    if (m.type === 'system' || m.type === 'reaction') {
      const text = m.type === 'reaction' ? `${m.direction === 'out' ? 'You' : names.contact} reacted ${m.payload?.reaction?.emoji || ''} to a message` : (m.payload?.system?.body || m.body || 'System message');
      out.push(`<div class="sys-note">${esc(text)}</div>`);
      prev = null;
      return;
    }

    const who = m.direction === 'out' ? (m.bot ? `bot:${m.bot}` : m.campaign ? `cmp:${m.campaign.id}` : `user:${m.sentBy?.name || ''}`) : 'in';
    const grouped = prev && prev.direction === m.direction && prev.who === who && d - prev.at < GROUP_MS;
    prev = { direction: m.direction, who, at: d };
    out.push(bubbleHtml(m, { grouped, byWamid, names, templates: ctx.templates, reaction: reactions.get(m.id) }));
  });
  return out.join('');
}

function bubbleHtml(m, { grouped, byWamid, names, templates, reaction }) {
  const p = m.payload || {};
  const it = p.interactive || {};
  const cls = ['bubble', m.direction, grouped ? 'cont' : 'first'];
  let label = '';
  if (!grouped && m.direction === 'out') {
    if (m.bot) label = `<div class="b-who bot">🤖 ${esc(m.bot)}</div>`;
    else if (m.campaign) label = `<div class="b-who cmp"><a href="#/campaigns/${esc(m.campaign.id)}">📣 ${esc(m.campaign.name)}</a></div>`;
    else if (m.sentBy?.name) label = `<div class="b-who">${esc(m.sentBy.name)}</div>`;
  }
  let inner = '';
  let btns = '';
  let tail = true; // time/ticks at the end of the text

  if (MEDIA.includes(m.type)) {
    inner = mediaPart(m);
    if (m.type === 'sticker') { cls.push('naked'); tail = false; }
    if (['image', 'video'].includes(m.type)) { cls.push('has-media'); tail = !!p[m.type]?.caption; }
  } else if (m.type === 'text') {
    const text = m.body ?? p.text?.body ?? '';
    const big = emojiOnly(text);
    if (big) { cls.push('naked', `emoji${big}`); inner = `<div class="txt">${esc(text)}</div>`; } else inner = `<div class="txt">${formatText(text)}</div>`;
  } else if (m.type === 'location') {
    inner = locationPart(p.location || {});
  } else if (m.type === 'contacts') {
    inner = contactsPart(p.contacts);
  } else if (m.type === 'template') {
    ({ body: inner, btns } = templatePart(m, templates));
  } else if (m.type === 'interactive' && m.direction === 'out') {
    ({ body: inner, btns } = interactiveOut(m));
  } else if (m.type === 'interactive') {
    const r = it.button_reply || it.list_reply || {};
    inner = `<div class="b-chip">${icon(it.type === 'list_reply' ? 'list' : 'reply')} ${it.type === 'list_reply' ? 'Chose from list' : 'Tapped a button'}</div>
      <div class="txt">${esc(r.title || m.body || '')}</div>${r.description ? `<div class="ftr">${esc(r.description)}</div>` : ''}`;
  } else if (m.type === 'button') {
    inner = `<div class="b-chip">${icon('reply')} Tapped a button</div><div class="txt">${esc(p.button?.text || m.body || '')}</div>`;
  } else if (m.type === 'flow_reply') {
    inner = flowReplyPart(m);
    cls.push('wide');
  } else if (m.type === 'order') {
    const items = p.order?.product_items || [];
    inner = `<div class="b-chip">🛒 Order</div><div class="txt">${items.length} item${items.length === 1 ? '' : 's'}${p.order?.text ? `<br>${formatText(p.order.text)}` : ''}</div>`;
  } else {
    const err = p.errors?.[0];
    inner = `<div class="b-unsup">${icon('alert')}<span>${esc(err?.title || err?.message || (m.type === 'unsupported' ? 'This message type isn\'t supported by WhatsApp Cloud API (for example a poll, or a deleted message).' : `Message type "${m.type}"`))}</span></div>`;
  }

  const failed = m.status === 'failed' ? `<div class="b-err" title="${esc(m.errorCode ? `Error ${m.errorCode}` : '')}">${icon('alert')}${esc(m.error || 'Not delivered')}</div>` : '';
  if (failed) cls.push('failed');
  const react = reaction && (reaction.in || reaction.out)
    ? `<div class="b-react" title="${esc([reaction.in && `${names.contact} ${reaction.in}`, reaction.out && `You ${reaction.out}`].filter(Boolean).join(' · '))}">${esc([reaction.in, reaction.out].filter(Boolean).join(''))}</div>` : '';
  if (react) cls.push('reacted');

  return `<div class="b-wrap ${m.direction}${grouped ? ' cont' : ''}" id="msg-${esc(m.id)}">${label}<div class="${cls.join(' ')}">
    ${forwardedPart(m)}${quotePart(m, byWamid, names)}${referralPart(m)}${inner}${failed}${tail ? metaHtml(m) : ''}
    ${btns ? `<div class="b-btns">${btns}</div>` : ''}${react}</div></div>`;
}

// ---- After render: media, quotes, lists, zoom -------------------------------

const urls = new Map(); // message id -> Promise<object URL>
function mediaUrl(id) {
  if (!urls.has(id)) {
    const pr = authBlob(`/messages/${id}/media`).then((b) => URL.createObjectURL(b));
    pr.catch(() => urls.delete(id));
    urls.set(id, pr);
  }
  return urls.get(id);
}

export function hydrate(box) {
  box.querySelectorAll('img[data-media-img]').forEach((img) => {
    mediaUrl(img.dataset.mediaImg).then((u) => { img.src = u; img.parentElement.querySelector('.b-load')?.remove(); })
      .catch((e) => { img.closest('.b-media, .b-sticker')?.classList.add('broken'); img.replaceWith(Object.assign(document.createElement('div'), { className: 'b-missing', textContent: e.message })); });
  });
  box.querySelectorAll('audio[data-media-audio]').forEach((a) => {
    const load = () => mediaUrl(a.dataset.mediaAudio).then((u) => { a.src = u; a.play().catch(() => {}); }).catch((e) => toast(e.message, 'bad'));
    a.addEventListener('play', function once() { if (!a.src) { a.pause(); load(); } a.removeEventListener('play', once); });
  });
  box.querySelectorAll('[data-media-video]').forEach((b) => b.addEventListener('click', async () => {
    b.innerHTML = '<span class="spinner"></span>';
    try {
      const u = await mediaUrl(b.dataset.mediaVideo);
      const v = Object.assign(document.createElement('video'), { src: u, controls: true, autoplay: true, playsInline: true });
      b.parentElement.querySelector('.b-vlabel')?.remove();
      b.replaceWith(v);
    } catch (e) { b.innerHTML = icon('play'); toast(e.message, 'bad'); }
  }));
  box.querySelectorAll('[data-media-doc]').forEach((b) => b.addEventListener('click', async () => {
    const was = b.innerHTML;
    b.innerHTML = '<span class="spinner"></span>';
    try {
      const u = await mediaUrl(b.dataset.mediaDoc);
      Object.assign(document.createElement('a'), { href: u, download: b.dataset.name || 'file' }).click();
    } catch (e) { toast(e.message, 'bad'); }
    b.innerHTML = was;
  }));
  box.querySelectorAll('[data-list-toggle]').forEach((b) => b.addEventListener('click', () => b.nextElementSibling?.classList.toggle('hidden')));
  box.querySelectorAll('[data-goto]').forEach((q) => q.addEventListener('click', () => {
    const el = box.querySelector(`#msg-${CSS.escape(q.dataset.goto)}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
  }));
  box.querySelectorAll('img[data-zoom]').forEach((img) => img.addEventListener('click', () => img.src && lightbox(img.src)));
}

function lightbox(src) {
  const el = document.createElement('div');
  el.className = 'lightbox';
  el.innerHTML = `<img src="${esc(src)}" alt=""><div class="lb-bar"><a class="lb-btn" href="${esc(src)}" download="photo" title="Download">${icon('download')}</a><button class="lb-btn" title="Close">${icon('x')}</button></div>`;
  const close = () => { el.remove(); document.removeEventListener('keydown', key); };
  const key = (e) => { if (e.key === 'Escape') close(); };
  el.addEventListener('click', (e) => { if (!e.target.closest('a')) close(); });
  document.addEventListener('keydown', key);
  document.body.append(el);
}
