// "Send flow" modal and "Create template with Flow button" modal, shared by Flows and Chats.
import { api, esc, modal, toast, icon, errorBox, loadFlows, statusPill, prettyNumber } from '../core.js';

const flowInfoCache = new Map();
export async function flowInfo(id) {
  if (!flowInfoCache.has(id)) flowInfoCache.set(id, await api(`/api/flows/${id}`));
  return flowInfoCache.get(id);
}
export const forgetFlowInfo = (id) => flowInfoCache.delete(id);

export function windowNote() {
  return `<div class="banner info">${icon('clock')}<div><b>Open the 24-hour window first</b>
    Flow messages are free-form, so WhatsApp only delivers them within 24 hours of the customer's last message.
    Ask the customer to send any WhatsApp message (e.g. "hi") to your business number, then send the flow.</div></div>`;
}

export async function sendFlowMessage({ to, from, flowId, flowName, status, screen, header, body, footer, cta }) {
  return api('/api/send/flow', {
    method: 'POST',
    // from: the phone number to send from (a chat sends from the number it is on)
    body: { to, from, flowId, flowName, screen, header, body, footer, cta, mode: status === 'PUBLISHED' ? 'published' : 'draft' },
  });
}

export function resultBlock(r) {
  // API answer: { message: { wamid, status, ... } }
  const m = r.messages?.[0] || (r.message && { id: r.message.wamid, message_status: r.message.status });
  return `<div class="result" style="margin-top:12px">
    <div class="row" style="margin-bottom:8px">${icon('check', 'width="16" height="16" style="color:var(--ok)"')}<b>Accepted by WhatsApp</b></div>
    <dl>
      <dt>Message ID</dt><dd class="mono">${esc(m?.id || '—')}</dd>
      <dt>Status</dt><dd>${esc(m?.message_status || 'accepted')}</dd>
      ${r.contacts?.[0]?.wa_id ? `<dt>To</dt><dd>${esc(prettyNumber(r.contacts[0].wa_id))}</dd>` : ''}
    </dl>
    <div class="small muted" style="margin-top:8px">"Accepted" means Meta queued it. Delivered/read updates need a webhook. Check the phone to confirm it arrived.</div>
  </div>`;
}

export async function openSendFlow(preselect = {}) {
  let flows = [];
  let loadErr = null;
  try { flows = (await loadFlows()).filter((f) => !['DEPRECATED', 'BLOCKED'].includes(f.status)); } catch (e) { loadErr = e; }
  // Suggest saved contacts (from conversations in the database)
  let contacts = [];
  try { contacts = ((await api('/api/conversations?per-page=100')).items || []).map((c) => c.contact).filter((c) => c?.phone); } catch { /* optional */ }

  const opts = flows.map((f) => `<option value="${esc(f.id)}" ${f.id === preselect.flowId ? 'selected' : ''}>${esc(f.name)} (${esc(f.status)})</option>`).join('');
  modal({
    title: 'Send flow',
    wide: false,
    body: `
      ${loadErr ? errorBox(loadErr, 'Could not load flows') : ''}
      ${windowNote()}
      <label class="field"><span>To</span><input class="input" name="to" type="tel" inputmode="tel" list="sf-contacts" placeholder="Phone with country code, e.g. 9198…" autocomplete="off">
        <datalist id="sf-contacts">${contacts.map((c) => `<option value="${esc(c.phone)}">${esc(c.name || prettyNumber(c.phone))}</option>`).join('')}</datalist></label>
      <div class="field"><span>Flow</span><select class="input" name="flow">${opts || '<option value="">No flows yet — create one first</option>'}</select>
        <small id="flow-meta"></small></div>
      <div class="grid2">
        <label class="field"><span>Header (optional)</span><input class="input" name="header" maxlength="60" value="${esc(preselect.header || '')}"></label>
        <label class="field"><span>Button text</span><input class="input" name="cta" maxlength="30" value="${esc(preselect.cta || 'Open form')}"></label>
      </div>
      <label class="field"><span>Message</span><textarea class="input" name="body" maxlength="1024">${esc(preselect.body || 'Please fill in this short form.')}</textarea></label>
      <label class="field"><span>Footer (optional)</span><input class="input" name="footer" maxlength="60" value="${esc(preselect.footer ?? 'Qunosis Connect')}"></label>
      <div id="send-result"></div>`,
    footer: `<button class="btn" data-close>Close</button><button class="btn primary" id="do-send">${icon('send')} Send flow</button>`,
    onMount: (el) => {
      const sel = el.querySelector('[name=flow]');
      let info = null;
      const update = async () => {
        info = null;
        const meta = el.querySelector('#flow-meta');
        const f = flows.find((x) => x.id === sel.value);
        if (!f) { meta.textContent = ''; return; }
        meta.innerHTML = `${statusPill(f.status)} ${f.status === 'DRAFT' ? 'Sent in <b>draft mode</b> (fine for testing).' : ''} <span class="spinner" style="width:11px;height:11px"></span>`;
        try {
          info = await flowInfo(f.id);
          meta.innerHTML = `${statusPill(f.status)} Entry screen <code>${esc(info.entryScreen || '?')}</code>${f.status === 'DRAFT' ? ' · sent in <b>draft mode</b> (fine for testing)' : ''}`;
        } catch (e) { meta.innerHTML = `<span style="color:var(--bad)">${esc(e.message)}</span>`; }
      };
      sel.addEventListener('change', update);
      update();
      el.querySelector('#do-send').addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        const f = flows.find((x) => x.id === sel.value);
        if (!f) return toast('Pick a flow', 'bad');
        if (el.querySelector('[name=to]').value.replace(/\D/g, '').length < 8) return toast('Enter the phone number with country code', 'bad');
        const screen = info?.entryScreen || preselect.screen;
        if (!screen) return toast('Could not find the entry screen of this flow. Re-upload its Flow JSON.', 'bad');
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner"></span> Sending…';
        const out = el.querySelector('#send-result');
        try {
          const r = await sendFlowMessage({
            to: el.querySelector('[name=to]').value.replace(/\D/g, ''),
            flowId: f.id, flowName: f.name, status: f.status, screen,
            header: el.querySelector('[name=header]').value, body: el.querySelector('[name=body]').value,
            footer: el.querySelector('[name=footer]').value, cta: el.querySelector('[name=cta]').value,
          });
          out.innerHTML = resultBlock(r);
          toast('Flow sent', 'ok');
          document.dispatchEvent(new CustomEvent('message-sent'));
        } catch (e) {
          out.innerHTML = errorBox(e, 'Send failed');
        } finally {
          btn.disabled = false;
          btn.innerHTML = `${icon('send')} Send again`;
        }
      });
    },
  });
}

// Template with a FLOW button (for sending outside the 24h window once approved)
export async function openFlowTemplate(flow) {
  const base = String(flow.name || 'flow').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  modal({
    title: 'Create template with Flow button',
    body: `
      <div class="banner info">${icon('info')}<div>Templates can be sent any time (outside the 24-hour window) once Meta approves them, usually within minutes to a few hours.</div></div>
      <div class="grid2">
        <label class="field"><span>Template name</span><input class="input" name="name" value="${esc(base)}_form"></label>
        <label class="field"><span>Category</span><select class="input" name="category"><option>MARKETING</option><option>UTILITY</option></select></label>
      </div>
      <label class="field"><span>Body</span><textarea class="input" name="bodyText">Hi! Please fill in this short form so we can help you faster.</textarea></label>
      <div class="grid2">
        <label class="field"><span>Button text (max 25)</span><input class="input" name="buttonText" maxlength="25" value="Open form"></label>
        <label class="field"><span>Language</span><input class="input" name="language" value="en_US"></label>
      </div>
      <div class="small muted">Flow: <b>${esc(flow.name)}</b> (${esc(flow.id)})${flow.status !== 'PUBLISHED' ? ' · Note: Meta may require the flow to be published before approving the template.' : ''}</div>
      <div id="tpl-result" style="margin-top:12px"></div>`,
    footer: '<button class="btn" data-close>Close</button><button class="btn primary" id="tpl-create">Submit for review</button>',
    onMount: (el) => {
      el.querySelector('#tpl-create').addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        btn.disabled = true;
        const v = (n) => el.querySelector(`[name=${n}]`).value;
        const out = el.querySelector('#tpl-result');
        try {
          let screen;
          try { screen = (await flowInfo(flow.id)).entryScreen; } catch { /* optional */ }
          const r = await api('/api/templates/flow', { method: 'POST', body: {
            name: v('name'), category: v('category'), bodyText: v('bodyText'), buttonText: v('buttonText'), language: v('language'), flowId: flow.id, screen,
          } });
          out.innerHTML = `<div class="banner ok">${icon('check')}<div><b>Submitted: ${esc(r.name)}</b>Status: ${esc(r.status || 'PENDING')}. Once APPROVED, send it from Chats → Template.</div></div>`;
        } catch (e) { out.innerHTML = errorBox(e, 'Template not created'); }
        btn.disabled = false;
      });
    },
  });
}
