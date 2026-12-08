// Shared by the platform Email pages (Emails, Email templates, Email gateways).
import { esc, icon } from '../core.js';

// {{ name }}: letters, numbers, _ and . (same rule as the API)
const VAR = /\{\{\s*([A-Za-z_][A-Za-z0-9_.]{0,59})\s*\}\}/g;

/** Variable names used in these texts, in order of first use. */
export function variablesIn(...texts) {
  const out = [];
  texts.forEach((t) => { for (const m of String(t || '').matchAll(VAR)) if (!out.includes(m[1])) out.push(m[1]); });
  return out;
}

/** Fill {{name}} like the server does: values are escaped inside HTML; unknown names become empty. */
export function fillVars(text, vars = {}, html = true) {
  return String(text || '').replace(VAR, (_, name) => {
    const v = vars[name] ?? '';
    return html ? esc(v) : String(v);
  });
}

/**
 * Sandboxed preview of an email's HTML. sandbox="" blocks scripts, forms and
 * access to this app, so a template can't run code here.
 */
export function previewFrame(cls = '') {
  return `<iframe class="email-frame ${cls}" sandbox="" referrerpolicy="no-referrer" title="Email preview"></iframe>`;
}
export function setPreview(frame, html) {
  if (!frame) return;
  // Links in the preview open nothing (sandboxed); show a hand cursor anyway
  frame.srcdoc = String(html || '') || '<p style="font:14px Arial;color:#888;padding:20px">Nothing to show yet.</p>';
}

export const STATUS = {
  queued: ['Waiting', 'info'], sending: ['Sending', 'warn'], sent: ['Sent', 'ok'], failed: ['Failed', 'bad'], cancelled: ['Cancelled', ''],
};
export const statusPill = (s) => {
  const [label, kind] = STATUS[s] || [s, ''];
  return `<span class="pill ${kind}">${esc(label)}</span>`;
};
export const SOURCES = { manual: 'Written here', notification: 'Notification', test: 'Test' };

/** Banner when the background email sender isn't running (no server details shown). */
export const workerBanner = `<div class="banner warn">${icon('clock')}<div><b>Emails are waiting to be sent</b>The background email sender isn't running right now, so queued emails stay in the queue until it is back. Gateway tests are sent straight away.</div></div>`;
export const noGatewayBanner = `<div class="banner warn">${icon('server')}<div><b>No email gateway yet</b>Emails can't go out until you add one. <a href="#/email-gateways">Add an email gateway</a></div></div>`;

export const ENCRYPTION = [['tls', 'STARTTLS (port 587)'], ['ssl', 'SSL/TLS (port 465)'], ['none', 'None (not recommended)']];
