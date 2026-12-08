// Login page: signs in against the Yii2 API (POST /v1/auth/login).
import { icon } from './core.js';
import { login, getSession } from './auth.js';

const $ = (id) => document.getElementById(id);
const show = (id) => ['login', 'forgot', 'sent'].forEach((x) => $(x).classList.toggle('hidden', x !== id));
const err = (id, msg) => { $(id).textContent = msg || ''; $(id).classList.toggle('hidden', !msg); };

// Where to go after signing in (only same-site paths)
const params = new URLSearchParams(location.search);
const nextUrl = (() => {
  const n = params.get('next') || '/';
  return n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/login') ? n : '/';
})();

// Already signed in? Go straight to the app.
if (getSession()) location.replace(nextUrl);

const REASONS = { expired: 'Your session has expired. Please sign in again.', signedout: 'You have been signed out.' };
if (REASONS[params.get('reason')]) {
  const n = $('login-err');
  n.textContent = REASONS[params.get('reason')];
  n.classList.remove('hidden');
  n.classList.add('info');
}

// Theme toggle
const syncTheme = () => { $('theme').innerHTML = icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon'); };
$('theme').addEventListener('click', () => {
  const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
  localStorage.setItem('qunosis.theme', t);
  syncTheme();
});
syncTheme();

// Show / hide password
const pw = document.querySelector('[name=password]');
const syncEye = () => {
  const visible = pw.type === 'text';
  $('pw-eye').innerHTML = icon(visible ? 'eyeOff' : 'eye');
  $('pw-eye').title = visible ? 'Hide password' : 'Show password';
  $('pw-eye').setAttribute('aria-label', $('pw-eye').title);
};
$('pw-eye').addEventListener('click', () => { pw.type = pw.type === 'password' ? 'text' : 'password'; syncEye(); pw.focus(); });
syncEye();

// Sign in
$('login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const user = e.target.username.value.trim();
  $('login-err').classList.remove('info');
  if (!user) { err('login-err', 'Enter your username or email.'); e.target.username.focus(); return; }
  if (!pw.value) { err('login-err', 'Enter your password.'); pw.focus(); return; }
  err('login-err');
  const b = $('login-btn');
  b.disabled = true;
  b.innerHTML = '<span class="spin"></span> Signing in…';
  try {
    await login(user, pw.value);
    pw.value = '';
    location.replace(nextUrl);
  } catch (ex) {
    // 401 wrong details · 403 locked/disabled · 429 too many tries · 0 server down
    err('login-err', ex.status === 422 ? 'Enter your username and password.' : ex.message);
    if (ex.status === 401) { pw.value = ''; pw.focus(); }
    b.disabled = false;
    b.textContent = 'Sign in';
  }
});

// Forgot password
$('to-forgot').addEventListener('click', (e) => {
  e.preventDefault();
  err('login-err');
  $('forgot').who.value = $('login').username.value.trim();
  show('forgot');
  $('forgot').who.focus();
});
$('to-login').addEventListener('click', (e) => { e.preventDefault(); show('login'); });
$('sent-back').addEventListener('click', () => show('login'));
$('forgot').addEventListener('submit', (e) => {
  e.preventDefault();
  const who = e.target.who.value.trim();
  if (!who) { err('forgot-err', 'Enter your username or email.'); return; }
  err('forgot-err');
  const b = $('forgot-btn');
  b.disabled = true;
  b.innerHTML = '<span class="spin"></span> Sending…';
  setTimeout(() => {
    b.disabled = false;
    b.textContent = 'Send reset link';
    $('sent-who').textContent = who;
    show('sent');
  }, 700);
});
