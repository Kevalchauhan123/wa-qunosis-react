// Get started: the three onboarding steps for a new workspace Owner.
//   1. Company profile (+ accept the terms)
//   2. Connect WhatsApp (Meta Embedded Signup — our Tech Provider flow)
//   3. Add your team
import { api, page, esc, icon, toast, errorBox } from '../core.js';
import { openConnect } from '../connect.js';
import { profileForm, saveProfile } from './company.js';

let alive = false;
let ws = null;
let open = null;
const onConnected = () => { if (alive) reload(); };
let rootEl = null;

const STEPS = [
  { key: 'profile', title: 'Tell us about your company', text: 'Your company details and time zone. Takes a minute.' },
  { key: 'whatsapp', title: 'Connect WhatsApp', text: 'Link your WhatsApp Business account through Meta. You log in to Facebook, pick or create a business and verify your number.' },
  { key: 'team', title: 'Add your team', text: 'Create logins for the people who will chat with customers. You can do this later.' },
];

export async function mount(el) {
  alive = true;
  rootEl = el;
  document.addEventListener('wa-connected', onConnected);
  await reload();
}

export function unmount() { alive = false; document.removeEventListener('wa-connected', onConnected); }

async function reload() {
  const el = rootEl;
  try { ws = await api('/api/workspace'); } catch (e) { el.innerHTML = page({ body: errorBox(e) }); return; }
  if (!alive) return;
  // WhatsApp step is also done when an account is already connected
  if (!ws.steps.whatsapp && ws.counts?.accounts) {
    try { ws = await api('/api/workspace/onboarding', { method: 'POST', body: { step: 'whatsapp' } }); } catch { /* shown as not done */ }
  }
  open = open && !ws.steps[open] ? open : (ws.onboarded ? null : STEPS.find((s) => !ws.steps[s.key])?.key || null);
  draw(el);
}

function draw(el) {
  const done = STEPS.filter((s) => ws.steps[s.key]).length;
  el.innerHTML = page({
    title: `Welcome to Qunosis${ws.name ? `, ${esc(ws.name)}` : ''}`,
    sub: ws.onboarded ? 'You are all set.' : `${done} of 3 steps done`,
    body: `
      <div class="onb-progress"><span style="width:${(done / 3) * 100}%"></span></div>
      ${ws.onboarded ? `<div class="banner ok">${icon('check')}<div><b>Setup finished</b>Your workspace is ready. <a href="#/chats">Open the inbox</a> or <a href="#/dashboard">see the dashboard</a>.</div></div>` : ''}
      <div class="onb-steps">${STEPS.map((s, i) => step(s, i)).join('')}</div>`,
  });
  STEPS.forEach((s) => {
    const card = el.querySelector(`[data-step="${s.key}"]`);
    card.querySelector('.onb-h').addEventListener('click', () => { open = open === s.key ? null : s.key; draw(el); });
  });
  bindStep(el);
}

function step(s, i) {
  const isDone = ws.steps[s.key];
  const isOpen = open === s.key;
  let body = '';
  if (isOpen && s.key === 'profile') {
    body = `<div data-form>${profileForm(ws, { terms: true })}</div>
      <div class="row" style="justify-content:flex-end;margin-top:6px"><button class="btn primary" data-save-profile>Save and continue</button></div>`;
  }
  if (isOpen && s.key === 'whatsapp') {
    body = `<ol class="onb-list">
        <li>Have your <b>Facebook login</b> ready (an admin of your Meta Business, or create one in the popup).</li>
        <li>Use a phone number that is <b>not</b> already on the WhatsApp or WhatsApp Business app, or delete it from the app first.</li>
        <li>Keep the phone nearby: Meta sends a code by SMS or call to verify the number.</li>
      </ol>
      <div class="row" style="gap:8px;justify-content:flex-end"><button class="btn ghost" data-skip="whatsapp">I'll do this later</button><button class="btn primary" data-connect>${icon('wa')} Connect WhatsApp</button></div>`;
  }
  if (isOpen && s.key === 'team') {
    body = `<p class="small muted" style="margin-top:0">Every person gets their own login and a role: <b>Manager</b> (everything except billing and the workspace), <b>Agent</b> (chats and contacts) or <b>Viewer</b> (read only). You set their password; they change it at first sign-in.</p>
      <div class="row" style="gap:8px;justify-content:flex-end"><button class="btn ghost" data-skip="team">Skip for now</button><a class="btn primary" href="#/users" data-team>${icon('userPlus')} Add team members</a></div>`;
  }
  return `<div class="card onb-step ${isDone ? 'done' : ''} ${isOpen ? 'open' : ''}" data-step="${s.key}">
    <button class="onb-h" type="button"><span class="onb-n">${isDone ? icon('check') : i + 1}</span>
      <span class="grow"><b>${esc(s.title)}</b><span class="small muted">${esc(s.text)}</span></span>
      ${isDone ? '<span class="pill ok">Done</span>' : ''}${icon(isOpen ? 'up' : 'down')}</button>
    ${body ? `<div class="onb-b">${body}</div>` : ''}
  </div>`;
}

function bindStep(el) {
  el.querySelector('[data-save-profile]')?.addEventListener('click', async (e) => {
    e.target.disabled = true;
    const r = await saveProfile(el.querySelector('[data-form]'), { terms: true });
    e.target.disabled = false;
    if (!r) return;
    ws = r;
    toast('Company profile saved', 'ok');
    open = null;
    finish(el);
  });
  el.querySelector('[data-connect]')?.addEventListener('click', () => openConnect());
  el.querySelectorAll('[data-skip]').forEach((b) => b.addEventListener('click', () => mark(el, b.dataset.skip)));
  el.querySelector('[data-team]')?.addEventListener('click', () => { api('/api/workspace/onboarding', { method: 'POST', body: { step: 'team' } }).then(() => document.dispatchEvent(new CustomEvent('session-changed'))).catch(() => {}); });
}

async function mark(el, key) {
  try {
    ws = await api('/api/workspace/onboarding', { method: 'POST', body: { step: key } });
    open = null;
    finish(el);
  } catch (e) { toast(e.message, 'bad'); }
}

function finish(el) {
  open = STEPS.find((s) => !ws.steps[s.key])?.key || null;
  draw(el);
  if (ws.onboarded) {
    toast('Setup finished. Welcome aboard!', 'ok');
    document.dispatchEvent(new CustomEvent('session-changed'));
  }
}
