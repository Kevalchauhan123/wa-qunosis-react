// Sign-in session for the Yii2 API (/v1). Used by the login page and the app.
//
// Tokens: a short-lived access token (1 h) and a refresh token that rotates on
// every use. Both are kept in localStorage so a reload stays signed in; the API
// revokes everything if an old refresh token is ever reused.

const KEY = 'qunosis.session';

// API address: API_BASE_URL (frontend/.env → /env.js), see config.js
import { API_BASE } from './config.js';

export { API_BASE };

export class ApiError extends Error {
  constructor(status, message, errors, extra = {}) {
    super(message);
    // Meta errors add code, hint, details, validation_errors…; flow checks add localErrors
    Object.assign(this, extra);
    this.status = status;
    this.errors = errors;
    this.error = message; // older code reads e.error
  }
}

export function getSession() {
  try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; }
}
function saveSession(d) {
  const s = {
    accessToken: d.access_token,
    refreshToken: d.refresh_token,
    expiresAt: Date.now() + (d.expires_in - 30) * 1000, // refresh 30 s early
    user: d.user,
  };
  localStorage.setItem(KEY, JSON.stringify(s));
  return s;
}
export function clearSession() {
  localStorage.removeItem(KEY);
}
export const currentUser = () => getSession()?.user || null;

/** Does the signed-in user have this permission? ('*' = Platform Owner) */
export function can(perm) {
  const p = currentUser()?.permissions || [];
  return p.includes('*') || p.includes(perm);
}

async function raw(path, { method = 'GET', body, token } = {}) {
  let r;
  try {
    r = await fetch(API_BASE + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "Can't reach the server. Check that the API is running and try again.");
  }
  if (r.status === 204) return null;
  const j = await r.json().catch(() => null);
  if (!r.ok || j?.success === false) {
    const e = j?.error || {};
    const { status, message, errors, ...extra } = e; // eslint-disable-line no-unused-vars
    throw new ApiError(r.status, message || `Request failed (${r.status})`, errors, extra);
  }
  return j?.data ?? j;
}

export async function login(username, password) {
  const d = await raw('/auth/login', { method: 'POST', body: { login: username, password } });
  return saveSession(d).user;
}

// The session ran out (or was signed out elsewhere) while the app is open: go to the login
// page instead of leaving every page failing with "Not signed in".
function sessionEnded() {
  if (!location.pathname.startsWith('/login')) goToLogin('expired');
}

// One refresh at a time, even if many requests hit 401 together
let refreshing = null;
async function refresh() {
  const s = getSession();
  if (!s?.refreshToken) throw new ApiError(401, 'Not signed in');
  refreshing ||= raw('/auth/refresh', { method: 'POST', body: { refresh_token: s.refreshToken } })
    .then(saveSession)
    .catch((e) => { if (e.status === 401 || e.status === 422) { clearSession(); sessionEnded(); } throw e; })
    .finally(() => { refreshing = null; });
  return refreshing;
}

/** Call the API as the signed-in user. Refreshes the token when needed. */
export async function authFetch(path, opts = {}) {
  let s = getSession();
  if (!s) throw new ApiError(401, 'Not signed in');
  if (Date.now() > s.expiresAt) s = await refresh();
  try {
    return await raw(path, { ...opts, token: s.accessToken });
  } catch (e) {
    if (e.status !== 401) throw e;
    s = await refresh();
    return raw(path, { ...opts, token: s.accessToken });
  }
}

/** Download a file from the API as the signed-in user (for media in chats). Returns a Blob. */
export async function authBlob(path) {
  let s = getSession();
  if (!s) throw new ApiError(401, 'Not signed in');
  if (Date.now() > s.expiresAt) s = await refresh();
  const get = (token) => fetch(API_BASE + path, { headers: { Authorization: `Bearer ${token}` } });
  let r = await get(s.accessToken).catch(() => null);
  if (r?.status === 401) { s = await refresh(); r = await get(s.accessToken).catch(() => null); }
  if (!r) throw new ApiError(0, "Can't reach the server.");
  if (!r.ok) {
    const j = await r.json().catch(() => null);
    throw new ApiError(r.status, j?.error?.message || `Could not load the file (${r.status})`);
  }
  return r.blob();
}

/** Check the session with the API and update the stored user. Returns the user or null. */
export async function verifySession() {
  if (!getSession()) return null;
  try {
    const me = await authFetch('/auth/me');
    const s = getSession();
    if (s) localStorage.setItem(KEY, JSON.stringify({ ...s, user: me }));
    return me;
  } catch (e) {
    if (e.status === 401) { clearSession(); return null; }
    throw e; // server down etc.: keep the session
  }
}

export async function logout({ everywhere = false } = {}) {
  const s = getSession();
  try {
    if (s) await authFetch('/auth/logout', { method: 'POST', body: everywhere ? { all: true } : { refresh_token: s.refreshToken } });
  } catch { /* sign out locally anyway */ }
  clearSession();
}

export function goToLogin(reason) {
  const next = location.pathname + location.search + location.hash;
  const q = new URLSearchParams();
  if (next && next !== '/' && !next.startsWith('/login')) q.set('next', next);
  if (reason) q.set('reason', reason);
  location.replace(`/login${q.toString() ? `?${q}` : ''}`);
}

/** Change your own password. The API signs out other sessions and returns fresh tokens. */
export async function changePassword(current, next) {
  const d = await authFetch('/auth/change-password', { method: 'POST', body: { current_password: current, new_password: next } });
  if (d?.access_token) saveSession(d);
  return d?.user || currentUser();
}

/** Upload a file (multipart form) as the signed-in user. */
export async function authUpload(path, form) {
  let s = getSession();
  if (!s) throw new ApiError(401, 'Not signed in');
  if (Date.now() > s.expiresAt) s = await refresh();
  const send = (token) => fetch(API_BASE + path, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  let r = await send(s.accessToken).catch(() => null);
  if (r?.status === 401) { s = await refresh(); r = await send(s.accessToken).catch(() => null); }
  if (!r) throw new ApiError(0, "Can't reach the server.");
  const j = await r.json().catch(() => null);
  if (!r.ok || j?.success === false) {
    const e = j?.error || {};
    const { status, message, errors, ...extra } = e; // eslint-disable-line no-unused-vars
    throw new ApiError(r.status, message || `Upload failed (${r.status})`, errors, extra);
  }
  return j?.data ?? j;
}
