// Connect a WhatsApp Business Account: Facebook Embedded Signup (OAuth) or
// manual details. The token goes to our server only and is never shown again.
import { api, icon, toast, modal } from './core.js';

let sdkPromise = null;
function loadFacebookSdk(appId, version) {
  if (window.FB) return Promise.resolve();
  sdkPromise ||= new Promise((resolve, reject) => {
    window.fbAsyncInit = () => {
      window.FB.init({ appId, autoLogAppEvents: true, xfbml: false, version });
      resolve();
    };
    const s = document.createElement('script');
    s.src = 'https://connect.facebook.net/en_US/sdk.js';
    s.async = true;
    s.crossOrigin = 'anonymous';
    s.onerror = () => { sdkPromise = null; reject(new Error('Could not load Facebook. Check your internet connection or ad blocker.')); };
    document.head.append(s);
  });
  return sdkPromise;
}

const fromFacebook = (origin) => {
  try { const h = new URL(origin).hostname; return h === 'facebook.com' || h.endsWith('.facebook.com'); } catch { return false; }
};

function done(conn) {
  toast(`Connected ${conn.wabaName || conn.label || `WABA ${conn.wabaId}`}${conn.displayPhone ? ` · ${conn.displayPhone}` : ''}`, 'ok');
  document.dispatchEvent(new CustomEvent('wa-connected', { detail: conn }));
  if (location.hash.startsWith('#/accounts') || location.hash.startsWith('#/phones')) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = '#/accounts';
}

// opts: { wabaId, label, reconnect } prefill the manual form (used by "Update token")
export async function openConnect(startTab = 'oauth', opts = {}) {
  let cfg = { oauthReady: false };
  try { cfg = await api('/api/connect/config'); } catch { /* show as not set up */ }

  modal({
    title: opts.reconnect ? 'Update access token' : 'Connect WhatsApp',
    body: `
      <div class="seg cx-tabs" role="tablist">
        <button data-tab="oauth">${icon('fb')} Continue with Facebook</button>
        <button data-tab="manual">${icon('edit')} Enter details manually</button>
      </div>

      <div data-pane="oauth">
        <ol class="cx-steps">
          <li><b>Log in with Facebook</b><span>Use the account that manages your business on Meta.</span></li>
          <li><b>Pick or create your WhatsApp Business Account</b><span>Choose the business, then the WhatsApp account and phone number.</span></li>
          <li><b>Done</b><span>The account and its numbers show up on the WhatsApp accounts and Phone numbers pages.</span></li>
        </ol>
        ${cfg.oauthReady ? '' : `<div class="banner warn">${icon('alert')}<div><b>Connecting with Facebook isn't available yet</b>
          Use <a href="#" data-goto="manual">Enter details manually</a> for now, or contact Qunosis support.</div></div>`}
        <button class="btn fb-btn" id="cx-fb" ${cfg.oauthReady ? '' : 'disabled'}>${icon('fb')} Continue with Facebook</button>
        <p class="small muted cx-note" id="cx-fb-status">A Facebook window opens. Keep it open until you see “You're all set”.</p>
      </div>

      <div data-pane="manual" class="hidden">
        <div class="grid2">
          <label class="field"><span>WhatsApp Business Account ID <i class="req">*</i></span><input class="input mono" name="wabaId" inputmode="numeric" placeholder="e.g. 104996122399160" autocomplete="off"></label>
          <label class="field"><span>Phone number ID</span><input class="input mono" name="phoneNumberId" inputmode="numeric" placeholder="e.g. 113269274970227" autocomplete="off"><small>Optional. We pick the first number if empty.</small></label>
        </div>
        <label class="field"><span>Access token <i class="req">*</i></span>
          <input class="input mono" name="token" type="password" placeholder="Paste a permanent System User token" autocomplete="new-password" spellcheck="false">
          <small>Needs <code>whatsapp_business_management</code> and <code>whatsapp_business_messaging</code>. Saved encrypted on the server, never shown again.</small></label>
        <label class="field"><span>Display name</span><input class="input" name="label" maxlength="80" placeholder="Optional, e.g. Qunosis Support"></label>
        <details class="cx-help"><summary>Where do I find these?</summary>
          <p>In <b>Meta Business Settings → Accounts → WhatsApp accounts</b> you'll see the account ID. In <b>developers.facebook.com → your app → WhatsApp → API Setup</b> you'll find the phone number ID.
          For the token, create a System User in <b>Business Settings → Users → System users</b>, assign the WhatsApp account, then <b>Generate token</b>.</p></details>
      </div>`,
    footer: '<button class="btn" data-close>Cancel</button><button class="btn primary hidden" id="cx-save">Verify and connect</button>',
    onMount: (el, close) => {
      const tab = (t) => {
        el.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === t));
        el.querySelectorAll('[data-pane]').forEach((p) => p.classList.toggle('hidden', p.dataset.pane !== t));
        el.querySelector('#cx-save').classList.toggle('hidden', t !== 'manual');
        if (t === 'manual') setTimeout(() => el.querySelector('[name=wabaId]').focus(), 0);
      };
      el.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => tab(b.dataset.tab)));
      el.querySelector('[data-goto]')?.addEventListener('click', (e) => { e.preventDefault(); tab('manual'); });
      tab(startTab);
      if (opts.wabaId) el.querySelector('[name=wabaId]').value = opts.wabaId;
      if (opts.label) el.querySelector('[name=label]').value = opts.label;
      if (opts.reconnect) setTimeout(() => el.querySelector('[name=token]').focus(), 0);

      // ---- Manual ----
      const save = el.querySelector('#cx-save');
      save.addEventListener('click', async () => {
        const v = (n) => el.querySelector(`[name=${n}]`).value.trim();
        const body = { wabaId: v('wabaId'), phoneNumberId: v('phoneNumberId'), token: v('token'), label: v('label') };
        if (!/^\d{5,25}$/.test(body.wabaId)) return toast('Enter the WhatsApp Business Account ID (numbers only)', 'bad');
        if (body.phoneNumberId && !/^\d{5,25}$/.test(body.phoneNumberId)) return toast('Phone number ID should be numbers only', 'bad');
        if (body.token.length < 20) return toast('Paste the access token', 'bad');
        save.disabled = true;
        save.textContent = 'Verifying…';
        try {
          const { connection } = await api('/api/connect/manual', { method: 'POST', body });
          el.querySelector('[name=token]').value = '';
          close();
          done(connection);
        } catch (e) {
          const field = e.errors && Object.values(e.errors)[0]?.[0];
          toast(field || e.hint || e.message, 'bad');
        } finally {
          save.disabled = false;
          save.textContent = 'Verify and connect';
        }
      });

      // ---- Facebook Embedded Signup ----
      const fbBtn = el.querySelector('#cx-fb');
      const status = el.querySelector('#cx-fb-status');
      fbBtn.addEventListener('click', async () => {
        fbBtn.disabled = true;
        status.textContent = 'Opening Facebook…';
        let session = {};
        const onMsg = (e) => {
          if (!fromFacebook(e.origin)) return;
          let d = e.data;
          try { if (typeof d === 'string') d = JSON.parse(d); } catch { return; }
          if (d?.type !== 'WA_EMBEDDED_SIGNUP') return;
          if (d.event === 'FINISH' || d.event === 'FINISH_ONLY_WABA') session = { wabaId: d.data?.waba_id, phoneNumberId: d.data?.phone_number_id };
          else if (d.event === 'CANCEL') session = { cancelled: true };
          else if (d.event === 'ERROR') session = { error: d.data?.error_message };
        };
        window.addEventListener('message', onMsg);
        const finish = () => { window.removeEventListener('message', onMsg); fbBtn.disabled = false; };
        try {
          await loadFacebookSdk(cfg.appId, cfg.graphVersion);
        } catch (e) {
          finish();
          status.textContent = e.message;
          return;
        }
        // Facebook ties the code to the address its popup returns to (its own "xd_arbiter" page,
        // not this site). Note that address so the server can send back exactly the same one.
        let dialogRedirect = '';
        const realOpen = window.open;
        const openSpy = function openSpy(url, ...rest) {
          try {
            const u = new URL(String(url), location.href);
            if (/facebook\.com$/.test(u.hostname) && u.pathname.endsWith('/dialog/oauth')) dialogRedirect = u.searchParams.get('redirect_uri') || '';
          } catch { /* not a URL we care about */ }
          return realOpen.call(window, url, ...rest);
        };
        window.open = openSpy;
        setTimeout(() => { if (window.open === openSpy) window.open = realOpen; }, 3000);
        window.FB.login((resp) => {
          (async () => {
            const code = resp?.authResponse?.code;
            if (!code) {
              finish();
              status.textContent = session.error ? `Facebook: ${session.error}` : 'Cancelled. Nothing was connected.';
              return;
            }
            status.textContent = 'Connecting your account…';
            // The popup's FINISH message can land just after the login callback
            for (let i = 0; i < 15 && !session.wabaId; i += 1) await new Promise((r) => setTimeout(r, 100)); // eslint-disable-line no-await-in-loop
            try {
              const { connection } = await api('/api/connect/oauth', { method: 'POST', body: { code, wabaId: session.wabaId, phoneNumberId: session.phoneNumberId, redirectUri: dialogRedirect || null, pageUri: `${location.origin}${location.pathname}` } });
              finish();
              close();
              done(connection);
            } catch (e) {
              finish();
              status.textContent = e.hint || e.error || e.message;
              toast('Could not connect the account', 'bad');
            }
          })();
        }, {
          config_id: cfg.configId,
          response_type: 'code',
          override_default_response_type: true,
          extras: { setup: {}, featureType: '', sessionInfoVersion: '3' },
        });
      });
    },
  });
}

// Small helper for pages: a source pill for an account
export const sourcePill = (a) => ({
  oauth: `<span class="pill info">${icon('fb', 'width="11" height="11"')} Connected with Facebook</span>`,
  manual: `<span class="pill plain">${icon('edit', 'width="11" height="11"')} Added manually</span>`,
}[a.source] || '');

