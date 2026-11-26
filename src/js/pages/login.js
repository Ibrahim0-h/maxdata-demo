import '../../styles/pages/login.css';

import manifest from '../../data/manifest.json';
import { DEMO_ACCOUNT, getSession, safeNext, signIn } from '../shared/auth';
import { byId, qs, setText } from '../shared/dom';
import { formatNumber } from '../shared/format';
import { initThemePicker } from '../shared/theme';

const params = new URLSearchParams(window.location.search);
const next = safeNext(params.get('next'));

const form = byId('loginForm');
const card = qs('.lg-card');
const emailInput = byId('loginEmail');
const passwordInput = byId('loginPassword');
const rememberInput = byId('rememberMe');
const submitButton = byId('loginSubmit');
const submitLabel = qs('.lg-submit__label', submitButton);
const errorBox = byId('loginError');
const errorText = byId('loginErrorText');
const note = byId('loginNote');
const capsHint = byId('passwordCaps');
const togglePassword = byId('togglePassword');
const revealIcon = qs('use', togglePassword);
const forgotButton = byId('forgotPassword');
const fillDemoButton = byId('fillDemo');
let busy = false;

/* Already signed in: go straight to the requested workspace page. */
if (getSession()) {
  window.location.replace(next);
} else {
  init();
}

function init() {
  initThemePicker();
  const { bundles } = manifest;
  setText(byId('demoFileCount'), formatNumber(bundles.reduce((total, bundle) => total + bundle.counts.files, 0)));
  setText(byId('demoAssetCount'), formatNumber(bundles.reduce((total, bundle) => total + bundle.counts.assets, 0)));
  setText(byId('demoBundleCount'), formatNumber(bundles.length));

  form.addEventListener('submit', handleSubmit);
  togglePassword.addEventListener('click', toggleReveal);
  fillDemoButton.addEventListener('click', fillDemo);
  forgotButton.addEventListener('click', showResetHelp);

  emailInput.addEventListener('input', clearError);
  passwordInput.addEventListener('input', clearError);
  passwordInput.addEventListener('keydown', updateCapsLock);
  passwordInput.addEventListener('keyup', updateCapsLock);
  passwordInput.addEventListener('blur', () => {
    capsHint.hidden = true;
  });

  if (window.matchMedia('(min-width: 900px)').matches) emailInput.focus();
}

/* --------------------------------------------------------------------------
   Form actions
   -------------------------------------------------------------------------- */
function handleSubmit(event) {
  event.preventDefault();
  if (busy) return;

  hideNote();
  const email = emailInput.value.trim();
  const password = passwordInput.value;

  // demo: any email and password sign in
  if (!email) {
    showError('Enter your work email address.', emailInput);
    return;
  }
  if (!password) {
    showError('Enter your password.', passwordInput);
    return;
  }

  lockForm('Signing in…');
  window.setTimeout(() => {
    signIn({ email, remember: rememberInput.checked });
    window.location.assign(next);
  }, 650);
}

function toggleReveal() {
  const show = passwordInput.type === 'password';
  passwordInput.type = show ? 'text' : 'password';
  togglePassword.setAttribute('aria-pressed', String(show));
  togglePassword.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  if (revealIcon) revealIcon.setAttribute('href', show ? '#i-eye-off' : '#i-eye');
  passwordInput.focus({ preventScroll: true });
}

function fillDemo() {
  if (busy) return;
  emailInput.value = DEMO_ACCOUNT.email;
  passwordInput.value = DEMO_ACCOUNT.password;
  clearError();
  hideNote();
  passwordInput.focus();
}

function showResetHelp() {
  if (busy) return;
  clearError();
  note.textContent = 'Password resets are handled by your Maximo administrator. Contact the project help desk to regain access.';
  note.hidden = false;
}

/* --------------------------------------------------------------------------
   State helpers
   -------------------------------------------------------------------------- */
function showError(message, field) {
  errorText.textContent = message;
  errorBox.hidden = false;
  [emailInput, passwordInput].forEach((input) => input.removeAttribute('aria-invalid'));
  field.setAttribute('aria-invalid', 'true');
  field.focus();
}

function clearError() {
  errorBox.hidden = true;
  emailInput.removeAttribute('aria-invalid');
  passwordInput.removeAttribute('aria-invalid');
}

function hideNote() {
  note.hidden = true;
  note.textContent = '';
}

function lockForm(label) {
  busy = true;
  card.setAttribute('aria-busy', 'true');
  form.querySelectorAll('input, button').forEach((control) => {
    control.disabled = true;
  });
  submitButton.classList.add('is-busy');
  submitLabel.textContent = label;
}

function updateCapsLock(event) {
  const on = typeof event.getModifierState === 'function' && event.getModifierState('CapsLock');
  capsHint.hidden = !on;
}
