/**
 * Demo authentication for the MaxData prototype.
 *
 * There is no backend session endpoint yet, so the signed-in user is kept in
 * storage: localStorage when “Keep me signed in” is checked, sessionStorage
 * otherwise. Both workbench pages call `requireAuth()` before loading data and
 * redirect to the login screen when no session exists.
 */

const SESSION_KEY = 'maxdata.session';
const LOGIN_PAGE = 'login.html';
const NEXT_PAGES = ['document-intake.html', 'extraction-review.html'];

/** Credentials accepted by the demo login form. */
export const DEMO_ACCOUNT = {
  email: 'jane.doe@maxdata.app',
  password: 'maxdata',
  name: 'Jane Doe',
  initials: 'JD',
  role: 'Project Manager',
  workspace: 'Riverside Medical Campus',
};

function readSession(storage) {
  try {
    const raw = storage.getItem(SESSION_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw);
    return value && typeof value.email === 'string' ? value : null;
  } catch (error) {
    return null;
  }
}

/** The active demo session, whichever storage holds it. */
export function getSession() {
  return readSession(window.localStorage) || readSession(window.sessionStorage);
}

export function isAuthenticated() {
  return Boolean(getSession());
}

/**
 * Persist a session for the demo user. `remember` selects localStorage, so the
 * session survives a browser restart.
 */
export function signIn({ email = DEMO_ACCOUNT.email, remember = false, method = 'password' } = {}) {
  const session = {
    email,
    name: DEMO_ACCOUNT.name,
    initials: DEMO_ACCOUNT.initials,
    role: DEMO_ACCOUNT.role,
    workspace: DEMO_ACCOUNT.workspace,
    method,
    signedInAt: new Date().toISOString(),
  };
  const target = remember ? window.localStorage : window.sessionStorage;
  const other = remember ? window.sessionStorage : window.localStorage;

  try {
    target.setItem(SESSION_KEY, JSON.stringify(session));
    other.removeItem(SESSION_KEY);
  } catch (error) {
    /* storage can be unavailable in private mode; the caller still proceeds */
  }

  return session;
}

export function signOut() {
  try {
    window.localStorage.removeItem(SESSION_KEY);
    window.sessionStorage.removeItem(SESSION_KEY);
  } catch (error) {
    /* nothing to clear */
  }
}

/** Only allow our two workbench pages as a post-login destination. */
export function safeNext(raw) {
  const value = String(raw || '').split(/[?#]/)[0];
  return NEXT_PAGES.includes(value) ? value : 'document-intake.html';
}

/**
 * Guard a workbench page. Returns false after starting the redirect, so the
 * caller can stop before fetching data.
 */
export function requireAuth() {
  if (isAuthenticated()) return true;

  let page = window.location.pathname.split('/').pop();
  if (!NEXT_PAGES.includes(page)) page = 'document-intake.html';
  window.location.replace(`${LOGIN_PAGE}?next=${encodeURIComponent(page)}`);
  return false;
}

/** Bind every [data-signout] control to clear the session and return to login. */
export function initSignOut(root = document) {
  root.querySelectorAll('[data-signout]').forEach((control) => {
    control.addEventListener('click', (event) => {
      event.preventDefault();
      signOut();
      window.location.assign(LOGIN_PAGE);
    });
  });
}

/** Check submitted credentials against the demo account. */
export function validateCredentials(email, password) {
  return (
    String(email || '').trim().toLowerCase() === DEMO_ACCOUNT.email.toLowerCase() &&
    String(password || '') === DEMO_ACCOUNT.password
  );
}
