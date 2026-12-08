// Fills company name, contact email and version on the legal pages from the API (GET /v1/legal).
import { API_BASE as API } from '../config.js';

const set = (sel, v) => document.querySelectorAll(sel).forEach((el) => { el.textContent = v; });
fetch(`${API}/legal`).then((r) => r.json()).then(({ data }) => {
  if (!data) return;
  set('[data-company]', data.company);
  set('[data-version]', data.version);
  document.querySelectorAll('[data-email]').forEach((a) => { a.textContent = data.email; a.href = `mailto:${data.email}`; });
}).catch(() => {});

// Data deletion status lookup
const form = document.getElementById('lookup');
if (form) {
  const out = document.getElementById('status');
  const check = async (code) => {
    out.textContent = 'Checking…';
    try {
      const r = await fetch(`${API}/meta/data-deletion/${encodeURIComponent(code)}`);
      const j = await r.json();
      if (!r.ok) { out.textContent = j?.error?.message || 'Not found.'; return; }
      const d = j.data;
      out.textContent = `Request ${d.code}: ${d.status === 'completed' ? 'completed' : 'received, in progress'} (received ${d.receivedAt} UTC${d.completedAt ? `, completed ${d.completedAt} UTC` : ''}). ${d.note || ''}`;
    } catch { out.textContent = "Couldn't check right now. Try again later."; }
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); const c = form.code.value.trim(); if (c) check(c); });
  const q = new URLSearchParams(location.search).get('code');
  if (q) { form.code.value = q; check(q); }
}
