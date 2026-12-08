// Settings → Company: your workspace's profile (GET/PATCH /v1/workspace).
// The same form is the first onboarding step.
import { api, page, esc, icon, toast, errorBox, utc } from '../core.js';
import { can } from '../auth.js';
import { showErrors, field } from '../ui/forms.js';
import { fmtDate } from '../ui/data-table.js';

const COUNTRIES = 'IN,AE,SA,QA,KW,OM,BH,US,GB,CA,AU,NZ,SG,MY,ID,PH,TH,VN,HK,JP,KR,CN,PK,BD,LK,NP,ZA,NG,KE,EG,MA,DE,FR,ES,IT,NL,BE,CH,AT,SE,NO,DK,FI,IE,PT,PL,TR,IL,BR,MX,AR,CL,CO,PE'.split(',');
const countryName = (() => { try { const d = new Intl.DisplayNames([navigator.language || 'en'], { type: 'region' }); return (c) => d.of(c) || c; } catch { return (c) => c; } })();
const ZONES = (() => { try { return Intl.supportedValuesOf('timeZone'); } catch { return ['Asia/Kolkata', 'Asia/Dubai', 'Europe/London', 'America/New_York', 'UTC']; } })();

/** Profile form HTML. ws = /v1/workspace response. */
export function profileForm(ws, { terms = false } = {}) {
  const opt = (list, cur, lbl = (x) => x) => list.map((x) => `<option value="${esc(x)}" ${x === cur ? 'selected' : ''}>${esc(lbl(x))}</option>`).join('');
  const countries = [...COUNTRIES].sort((a, b) => countryName(a).localeCompare(countryName(b)));
  return `
    <div class="grid2">
      ${field('name', 'Company name <i class="req">*</i>', `<input class="input" name="name" maxlength="120" value="${esc(ws.name || '')}">`)}
      ${field('website', 'Website', `<input class="input" name="website" maxlength="255" value="${esc(ws.website || '')}" placeholder="example.com">`)}
      ${field('industry', 'Industry', `<select class="input" name="industry"><option value="">Pick one</option>${opt(ws.options?.industries || [], ws.industry)}</select>`)}
      ${field('companySize', 'Company size', `<select class="input" name="companySize"><option value="">Pick one</option>${opt(ws.options?.sizes || [], ws.companySize, (s) => `${s} people`)}</select>`)}
      ${field('country', 'Country', `<select class="input" name="country"><option value="">Pick one</option>${opt(countries, ws.country, countryName)}</select>`)}
      ${field('timezone', 'Time zone', `<select class="input" name="timezone">${opt(ZONES.includes(ws.timezone) ? ZONES : [ws.timezone, ...ZONES], ws.timezone || 'Asia/Kolkata', (z) => z.replace(/_/g, ' '))}</select>`, 'Used for the dashboard and reports.')}
      ${field('phone', 'Business phone', `<input class="input" name="phone" inputmode="tel" maxlength="20" value="${ws.phone ? `+${esc(ws.phone)}` : ''}" placeholder="+91 98765 43210">`)}
      ${field('address', 'Address', `<input class="input" name="address" maxlength="500" value="${esc(ws.address || '')}">`)}
    </div>
    ${terms ? `<label class="chk terms-chk" data-f="acceptTerms"><input type="checkbox" name="acceptTerms" ${ws.termsVersion === ws.legal?.version ? 'checked disabled' : ''}>
      <span>I agree to the <a href="/terms" target="_blank" rel="noopener">Terms of Service</a> and <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>, and I will only message people who agreed to hear from us on WhatsApp.</span><small class="f-err"></small></label>` : ''}
    <div class="f-err-general banner bad hidden" style="margin-top:12px"></div>`;
}

/** Save the form. Returns the updated workspace or null. */
export async function saveProfile(el, { terms = false } = {}) {
  const v = (n) => el.querySelector(`[name=${n}]`)?.value.trim() ?? '';
  const body = { name: v('name'), website: v('website'), industry: v('industry'), companySize: v('companySize'), country: v('country'), timezone: v('timezone'), phone: v('phone'), address: v('address') };
  if (body.name.length < 2) { showErrors(el, { name: ['Enter your company name.'] }); return null; }
  const tc = el.querySelector('[name=acceptTerms]');
  if (terms && tc && !tc.checked) { showErrors(el, { acceptTerms: ['Please accept the terms to continue.'] }); return null; }
  if (tc?.checked && !tc.disabled) body.acceptTerms = true;
  showErrors(el);
  try {
    return await api('/api/workspace', { method: 'PATCH', body });
  } catch (e) {
    const map = { company_size: 'companySize' };
    const errs = {};
    Object.entries(e.errors || {}).forEach(([k, m]) => { errs[map[k] || k] = m; });
    showErrors(el, errs, e.errors ? '' : e.message);
    return null;
  }
}

let alive = false;

export async function mount(el) {
  alive = true;
  el.innerHTML = page({ body: '<div class="card"><div class="card-b"><div class="skeleton" style="width:40%"></div></div></div>' });
  let ws;
  try { ws = await api('/api/workspace'); } catch (e) { el.querySelector('.page-body').innerHTML = errorBox(e, 'Could not load your company'); return; }
  if (!alive) return;
  const edit = can('workspace.edit');
  const c = ws.counts || {};
  el.innerHTML = page({
    body: `
      ${!ws.onboarded && edit ? `<div class="banner info">${icon('zap')}<div><b>Finish setting up</b>A few steps are left. <a href="#/onboarding">Open Get started</a></div></div>` : ''}
      <div class="stats">
        <div class="stat"><div class="k">Team members</div><div class="v">${c.users ?? 0}</div><div class="small"><a href="#/users">Manage team</a></div></div>
        <div class="stat"><div class="k">WhatsApp accounts</div><div class="v">${c.accounts ?? 0}</div><div class="small"><a href="#/accounts">Open accounts</a></div></div>
        <div class="stat"><div class="k">Contacts</div><div class="v">${(c.contacts ?? 0).toLocaleString()}</div><div class="small"><a href="#/contacts">Open contacts</a></div></div>
        <div class="stat"><div class="k">Chats</div><div class="v">${(c.conversations ?? 0).toLocaleString()}</div><div class="small"><a href="#/chats">Open inbox</a></div></div>
      </div>
      <div class="card">
        <div class="card-h"><h3>Company profile</h3></div>
        <div class="card-b" data-form>${profileForm(ws)}</div>
        ${edit ? '<div class="card-b row" style="justify-content:flex-end;border-top:1px solid var(--line-2)"><button class="btn primary" data-save>Save changes</button></div>' : ''}
      </div>
      <div class="card" style="margin-top:16px">
        <div class="card-h"><h3>Workspace</h3></div>
        <div class="kv-grid">
          <div><div class="k">Owner</div><div class="v">${esc(ws.owner?.name || '—')}</div><div class="small muted">${esc(ws.owner?.email || '')}</div></div>
          <div><div class="k">Status</div><div class="v"><span class="pill ${ws.status === 'active' ? 'ok' : 'bad'}">${ws.status === 'active' ? 'Active' : 'Suspended'}</span></div></div>
          <div><div class="k">Created</div><div class="v">${esc(fmtDate(utc(ws.createdAt)))}</div></div>
          <div><div class="k">Terms accepted</div><div class="v">${ws.termsAcceptedAt ? esc(fmtDate(utc(ws.termsAcceptedAt))) : '<span class="faint">Not yet</span>'}</div>${ws.termsVersion ? `<div class="small muted">Version ${esc(ws.termsVersion)}</div>` : ''}</div>
        </div>
      </div>
      <p class="small muted" style="margin-top:14px"><a href="/terms" target="_blank" rel="noopener">Terms of Service</a> · <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a> · <a href="/data-deletion" target="_blank" rel="noopener">Data deletion</a></p>`,
  });
  if (!edit) el.querySelectorAll('[data-form] input, [data-form] select').forEach((x) => { x.disabled = true; });
  el.querySelector('[data-save]')?.addEventListener('click', async (e) => {
    e.target.disabled = true;
    const r = await saveProfile(el.querySelector('[data-form]'));
    e.target.disabled = false;
    if (r) { toast('Company profile saved', 'ok'); document.getElementById('page-title'); }
  });
}

export function unmount() { alive = false; }
