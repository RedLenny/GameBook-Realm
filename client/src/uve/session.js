// Session helpers for the login page and the session handler (system use case "Authentication (Google OAuth)").

// Set when the session ended on its own (401 from an API call, or sessionExpiresAt passed),
// so the login page can say why the user is there.
export const sessionExpiredKey = ['auth', 'sessionExpired'];

const RETURN_TO_KEY = 'gamebook-realm:returnTo';

// Only addresses inside the app are allowed, so ?returnTo= cannot send the user to another site.
export function safeReturnTo(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\'))
    return null;
  if (value === '/login' || value.startsWith('/login?') || value.startsWith('/login/')) return null;
  return value;
}

// Google login leaves the app (full page redirect) and the backend returns to the home page,
// so the address to return to waits in sessionStorage (this tab only) until the user is back.
export function rememberReturnTo(value) {
  try {
    const target = safeReturnTo(value);
    if (target) sessionStorage.setItem(RETURN_TO_KEY, target);
    else sessionStorage.removeItem(RETURN_TO_KEY);
  } catch {
    // Storage blocked: after login the user lands on the catalog instead.
  }
}

export function takeReturnTo() {
  try {
    const target = safeReturnTo(sessionStorage.getItem(RETURN_TO_KEY));
    sessionStorage.removeItem(RETURN_TO_KEY);
    return target;
  } catch {
    return null;
  }
}

// Messages for /login?error=<code> sent by the gateway (alternative flows A1–A4 of the use case).
const LOGIN_ERRORS = {
  cancelled: { severity: 'info', text: 'Přihlášení bylo zrušeno. Pokud chcete pokračovat, přihlaste se znovu.' },
  google_error: { severity: 'error', text: 'Přihlášení přes Google se nepodařilo. Zkuste to prosím za chvíli znovu.' },
  invalid_state: { severity: 'error', text: 'Přihlášení se nepodařilo ověřit. Zkuste se prosím přihlásit znovu.' },
  invalid_code: { severity: 'warning', text: 'Platnost přihlášení vypršela. Zkuste se prosím přihlásit znovu.' },
};

export function loginErrorMessage(code) {
  if (!code) return null;
  return LOGIN_ERRORS[code] ?? { severity: 'error', text: 'Přihlášení se nepodařilo. Zkuste to prosím znovu.' };
}

// setTimeout accepts at most ~24.8 days; longer waits are clamped (the session is 8 hours anyway).
export const MAX_TIMEOUT_MS = 2 ** 31 - 1;
