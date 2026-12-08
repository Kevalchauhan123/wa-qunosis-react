// Small form helpers shared by the newer pages.
import { esc } from '../core.js';

/** Put API validation errors next to fields marked data-f="name"; others go in .f-err-general */
export function showErrors(el, errors = {}, general = '') {
  const used = new Set();
  el.querySelectorAll('[data-f]').forEach((f) => {
    const msg = (errors[f.dataset.f] || []).join(' ');
    if (msg) used.add(f.dataset.f);
    const box = f.querySelector('.f-err');
    if (box) box.textContent = msg;
    f.classList.toggle('has-err', !!msg);
  });
  const rest = Object.entries(errors).filter(([k]) => !used.has(k)).flatMap(([, v]) => v);
  const g = el.querySelector('.f-err-general');
  if (!g) return;
  const text = [general, ...rest].filter(Boolean).join(' ');
  g.textContent = text;
  g.classList.toggle('hidden', !text);
}

export const field = (name, label, input, hint = '') => `<label class="field" data-f="${name}"><span>${label}</span>${input}${hint ? `<small>${hint}</small>` : ''}<small class="f-err"></small></label>`;

/**
 * Tag input: type and press Enter or comma. Returns { get(), set(list) }.
 * suggestions: names offered in a datalist.
 */
export function tagInput(host, initial = [], suggestions = []) {
  let tags = [...initial];
  const id = `tl-${Math.random().toString(36).slice(2, 8)}`;
  host.classList.add('chips');
  const draw = () => {
    host.innerHTML = `${tags.map((t, i) => `<span class="chip">${esc(t)}<button type="button" data-i="${i}" aria-label="Remove ${esc(t)}">×</button></span>`).join('')}
      <input list="${id}" placeholder="${tags.length ? '' : 'Add a tag and press Enter'}" maxlength="40">
      <datalist id="${id}">${suggestions.filter((s) => !tags.includes(s)).map((s) => `<option value="${esc(s)}">`).join('')}</datalist>`;
    const inp = host.querySelector('input');
    inp.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ',') && inp.value.trim()) { e.preventDefault(); add(inp.value); }
      if (e.key === 'Backspace' && !inp.value && tags.length) { tags.pop(); draw(); host.querySelector('input').focus(); }
    });
    inp.addEventListener('change', () => { if (suggestions.includes(inp.value.trim())) add(inp.value); });
    inp.addEventListener('blur', () => { if (inp.value.trim()) add(inp.value, false); });
  };
  const add = (v, focus = true) => {
    const t = v.replace(/,/g, ' ').trim().slice(0, 40);
    if (t && !tags.some((x) => x.toLowerCase() === t.toLowerCase())) tags.push(t);
    draw();
    if (focus) host.querySelector('input').focus();
  };
  host.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-i]');
    if (b) { tags.splice(Number(b.dataset.i), 1); draw(); } else if (e.target === host) host.querySelector('input').focus();
  });
  draw();
  return { get: () => { const v = host.querySelector('input').value.trim(); if (v) add(v, false); return [...tags]; }, set: (l) => { tags = [...l]; draw(); } };
}

/** Minimal CSV parser (RFC 4180: quotes, escaped quotes, commas/newlines inside quotes). */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  const s = text.replace(/^﻿/, '');
  const delim = (s.split('\n')[0].match(/;/g) || []).length > (s.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i += 1; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i += 1;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

export function toCsv(rows) {
  const cell = (v) => {
    const s = v == null ? '' : String(v);
    // Stop spreadsheet apps from running values as formulas
    const safe = /^[=+\-@\t\r]/.test(s) && !/^[+-]?\d[\d\s]*$/.test(s) ? `'${s}` : s;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return rows.map((r) => r.map(cell).join(',')).join('\r\n');
}

export function download(name, text, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob(['﻿', text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
