import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';

// Login page and session handling in a DOM (jsdom): error codes A1–A4, returnTo, 401, return after Google login.
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
for (const key of ['window', 'document', 'HTMLElement', 'Node', 'Element', 'getComputedStyle', 'requestAnimationFrame',
  'cancelAnimationFrame', 'MutationObserver', 'KeyboardEvent', 'MouseEvent', 'Event', 'DocumentFragment', 'sessionStorage']) {
  Object.defineProperty(globalThis, key, { value: dom.window[key], configurable: true, writable: true });
}
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let vite;
let React;
let act;
let createRoot;
let router;
let ui;
let routes;
let session;
let apiClient;
let mockApi;
const mounted = [];
const queryClients = [];

const petr = {
  id: '100000000000000000002', name: 'Petr', email: 'petr@example.com', profileList: ['Users'],
  sessionExpiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
};

before(async () => {
  vite = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    plugins: [react()],
    appType: 'custom',
    logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  const load = (path) => vite.ssrLoadModule(path);
  ({ default: React, act } = await import('react'));
  ({ createRoot } = await import('react-dom/client'));
  router = await import('react-router-dom');
  ui = await load('/src/uve/AppProviders.jsx');
  ({ routes } = await load('/src/uve/routes.jsx'));
  session = await load('/src/uve/session.js');
  apiClient = await load('/src/api/apiClient.js');
  mockApi = await load('/src/api/mockApi.js');
});

async function unmountAll() {
  while (mounted.length) {
    const root = mounted.pop();
    await act(async () => root.unmount());
  }
}

after(async () => {
  await unmountAll();
  for (const queryClient of queryClients) queryClient.clear();
  await vite.close();
  dom.window.close();
});

const h = (...args) => React.createElement(...args);
const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
const text = () => document.body.textContent;
async function click(label) {
  const target = [...document.querySelectorAll('button')].find((item) => item.textContent.trim() === label);
  assert.ok(target, `button "${label}" not found in: ${text()}`);
  await act(async () => {
    target.click();
    await wait(10);
  });
}
async function settle(check, timeout = 2000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    await act(async () => wait(20));
    if (check()) return;
  }
  assert.fail(`timed out, page: ${text()}`);
}

// Mounts the whole app at `path`. `user` presets the signed-in user (null = signed out).
async function mountApp(path, { user, api = mockApi, mock = false } = {}) {
  await unmountAll();
  document.body.innerHTML = '<div id="root"></div>';
  const queryClient = ui.createQueryClient();
  queryClients.push(queryClient);
  if (user !== undefined) queryClient.setQueryData(['auth', 'me'], user);
  const memory = router.createMemoryRouter(routes, { initialEntries: [path] });
  const root = createRoot(document.getElementById('root'));
  mounted.push(root);
  await act(async () => {
    root.render(h(ui.AppProviders, { queryClient, api: { api, mock, setMock: null, canSwitchSource: false } },
      h(router.RouterProvider, { router: memory })));
    await wait(10);
  });
  return { memory, queryClient };
}
const where = ({ memory }) => memory.state.location.pathname + memory.state.location.search;

test('returnTo accepts only addresses inside the app', () => {
  assert.equal(session.safeReturnTo('/my/stories?tab=draft'), '/my/stories?tab=draft');
  for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example', 'stories', '/login', '/login?returnTo=/x', null]) {
    assert.equal(session.safeReturnTo(bad), null, String(bad));
  }
  session.rememberReturnTo('/play/abc');
  assert.equal(session.takeReturnTo(), '/play/abc');
  assert.equal(session.takeReturnTo(), null, 'used only once');
  session.rememberReturnTo('https://evil.example');
  assert.equal(session.takeReturnTo(), null);
});

test('login page shows the message for every gateway error code (A1–A4)', async () => {
  const expected = {
    cancelled: /Přihlášení bylo zrušeno/,
    google_error: /Přihlášení přes Google se nepodařilo/,
    invalid_state: /Přihlášení se nepodařilo ověřit/,
    invalid_code: /Platnost přihlášení vypršela/,
    something_else: /Přihlášení se nepodařilo\. Zkuste to prosím znovu/,
  };
  for (const [code, message] of Object.entries(expected)) {
    await mountApp(`/login?error=${code}`, { user: null });
    assert.match(document.querySelector('[role="alert"]').textContent, message, code);
    assert.ok([...document.querySelectorAll('button')].some((item) => item.textContent === 'Přihlásit se účtem Google'));
  }
});

test('login with mock data signs in and returns to the address from the guard', async () => {
  const app = await mountApp('/my/stories?tab=draft', { user: null, mock: true });
  await settle(() => where(app) === '/login?returnTo=%2Fmy%2Fstories%3Ftab%3Ddraft');
  assert.match(text(), /Potom vás vrátíme, kam jste chtěli/);
  await click('Přihlásit se účtem Google');
  await settle(() => where(app) === '/my/stories?tab=draft');
  assert.equal(document.querySelector('h1').textContent, 'Moje příběhy');
});

test('a signed-in user does not stay on the login page', async () => {
  const app = await mountApp('/login?returnTo=%2Fmy%2Fplaythroughs', { user: petr });
  await settle(() => where(app) === '/my/playthroughs');
  const unsafe = await mountApp('/login?returnTo=https%3A%2F%2Fevil.example', { user: petr });
  await settle(() => where(unsafe) === '/stories');
});

test('back from Google the app opens the remembered address', async () => {
  session.rememberReturnTo('/my/stories?tab=published');
  const app = await mountApp('/', { user: petr });
  await settle(() => where(app) === '/my/stories?tab=published');
  assert.equal(session.takeReturnTo(), null);
});

test('401 from any API call ends the session: login with returnTo and an expired note', async () => {
  const app = await mountApp('/my/playthroughs', { user: petr });
  assert.equal(document.querySelector('h1').textContent, 'Moje rozehrané příběhy');
  await act(async () => {
    apiClient.notifyUnauthorized(new apiClient.ApiError({ status: 401, code: 'NOT_AUTHENTICATED', message: 'Nejste přihlášen.' }));
    await wait(10);
  });
  await settle(() => where(app) === '/login?returnTo=%2Fmy%2Fplaythroughs');
  assert.match(text(), /Platnost přihlášení vypršela\. Přihlaste se prosím znovu\./);
});

test('session end at sessionExpiresAt is noticed without any click', async () => {
  let signedIn = true;
  const api = { ...mockApi, getMe: async () => (signedIn ? { ...petr, sessionExpiresAt: new Date(Date.now() + 50).toISOString() } : null) };
  const app = await mountApp('/my/stories', { api });
  await settle(() => document.querySelector('h1')?.textContent === 'Moje příběhy');
  signedIn = false;
  await settle(() => where(app) === '/login?returnTo=%2Fmy%2Fstories', 4000);
  assert.match(text(), /Platnost přihlášení vypršela/);
});
