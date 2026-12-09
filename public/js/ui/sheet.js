// Read the first sheet of an Excel (.xlsx) or CSV file in the browser: rows of strings.
// .xlsx is a zip of XML files; it is unzipped with the browser's own DecompressionStream,
// so no library is needed. Old .xls (Excel 97-2003) is not supported: save it as .xlsx or CSV.
import { parseCsv } from './forms.js';

export const SHEET_ACCEPT = '.xlsx,.csv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv';
const MAX_BYTES = 20 * 1024 * 1024;

export async function readSheet(file) {
  if (file.size > MAX_BYTES) throw new Error('The file is too big (20 MB max).');
  const name = file.name.toLowerCase();
  if (name.endsWith('.xls')) throw new Error('Old Excel files (.xls) can\'t be read. In Excel: File → Save As → Excel Workbook (.xlsx) or CSV.');
  const buf = new Uint8Array(await file.arrayBuffer());
  const isZip = buf[0] === 0x50 && buf[1] === 0x4b; // "PK"
  if (isZip) return readXlsx(buf);
  if (name.endsWith('.xlsx')) throw new Error('This doesn\'t look like a real .xlsx file. Save it again from Excel, or as CSV.');
  return parseCsv(new TextDecoder('utf-8').decode(buf));
}

// ---- zip --------------------------------------------------------------------
function zipEntries(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i -= 1) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('The Excel file is damaged (no zip directory).');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = {};
  const dec = new TextDecoder();
  for (let n = 0; n < count; n += 1) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const fname = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    out[fname] = { method, data: buf.subarray(start, start + size) };
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

async function unzipText(entry) {
  if (!entry) return null;
  if (entry.method === 0) return new TextDecoder().decode(entry.data);
  if (entry.method !== 8) throw new Error('The Excel file uses a compression this browser can\'t read. Save it as CSV.');
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser can\'t read Excel files. Update it, or upload a CSV.');
  const stream = new Blob([entry.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).text();
}

// ---- xlsx -------------------------------------------------------------------
const xml = (s) => new DOMParser().parseFromString(s, 'application/xml');
const byTag = (node, tag) => [...node.getElementsByTagNameNS('*', tag)];

async function readXlsx(buf) {
  const files = zipEntries(buf);
  // First sheet in the workbook's order (not always sheet1.xml)
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const wb = await unzipText(files['xl/workbook.xml']);
  const rels = await unzipText(files['xl/_rels/workbook.xml.rels']);
  if (wb && rels) {
    const first = byTag(xml(wb), 'sheet')[0];
    const rid = first?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') || first?.getAttribute('r:id');
    const target = byTag(xml(rels), 'Relationship').find((r) => r.getAttribute('Id') === rid)?.getAttribute('Target');
    if (target) sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
  }
  if (!files[sheetPath]) sheetPath = Object.keys(files).find((f) => /^xl\/worksheets\/[^/]+\.xml$/.test(f)) || sheetPath;
  const sheetXml = await unzipText(files[sheetPath]);
  if (!sheetXml) throw new Error('No sheet found in the Excel file.');

  const ssXml = await unzipText(files['xl/sharedStrings.xml']);
  const shared = ssXml ? byTag(xml(ssXml), 'si').map((si) => byTag(si, 't').map((t) => t.textContent).join('')) : [];

  const rows = [];
  for (const r of byTag(xml(sheetXml), 'row')) {
    const row = [];
    let next = 0;
    for (const c of byTag(r, 'c')) {
      const ref = c.getAttribute('r');
      const col = ref ? colIndex(ref) : next;
      next = col + 1;
      const t = c.getAttribute('t');
      const v = byTag(c, 'v')[0]?.textContent ?? '';
      let val;
      if (t === 's') val = shared[Number(v)] ?? '';
      else if (t === 'inlineStr') val = byTag(c, 't').map((x) => x.textContent).join('');
      else if (t === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
      else val = t === 'str' || t === 'e' ? v : number(v);
      row[col] = val;
    }
    for (let i = 0; i < row.length; i += 1) if (row[i] === undefined) row[i] = '';
    if (row.some((x) => String(x).trim() !== '')) rows.push(row.map(String));
  }
  return rows;
}

const colIndex = (ref) => {
  const letters = ref.replace(/\d+$/, '').toUpperCase();
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

// Excel keeps big numbers like 919876543210 as numbers, sometimes as 9.1987654321E+11: write them out in full
function number(v) {
  if (/^-?\d+(\.\d+)?E[+-]?\d+$/i.test(v)) {
    const n = Number(v);
    if (Number.isFinite(n) && Math.abs(n) < 1e21) return Number.isInteger(n) ? BigInt(Math.round(n)).toString() : String(n);
  }
  return v.endsWith('.0') ? v.slice(0, -2) : v;
}

// ---- helpers for phone lists ------------------------------------------------
const PHONE_HEAD = /(phone|mobile|whats ?app|wa ?id|number|contact no|cell|msisdn|मोबाइल|फ़ोन)/i;
const NAME_HEAD = /^(name|full ?name|customer|customer name|contact name|first ?name|नाम)$/i;
export const digits = (s) => String(s ?? '').replace(/\D/g, '');
export const looksLikePhone = (s) => { const d = digits(s); return d.length >= 8 && d.length <= 15; };

/** Find the header row and the phone / name columns. */
export function detectColumns(rows) {
  const first = rows[0] || [];
  const hasHeader = first.some((h) => PHONE_HEAD.test(h) || NAME_HEAD.test(h.trim())) || !first.some(looksLikePhone);
  const body = hasHeader ? rows.slice(1) : rows;
  const width = Math.max(0, ...rows.map((r) => r.length));
  const headers = Array.from({ length: width }, (_, i) => (hasHeader ? (first[i] || '').trim() : '') || `Column ${String.fromCharCode(65 + (i % 26))}`);
  const sample = body.slice(0, 200);
  const score = (i) => sample.filter((r) => looksLikePhone(r[i])).length;
  let phone = headers.findIndex((h, i) => hasHeader && PHONE_HEAD.test(h) && score(i) > 0);
  if (phone < 0) phone = headers.map((_, i) => i).sort((a, b) => score(b) - score(a))[0] ?? 0;
  const name = headers.findIndex((h, i) => i !== phone && hasHeader && NAME_HEAD.test(h));
  return { hasHeader, headers, body, phone, name };
}
