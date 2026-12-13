import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';

// My Stories and My Playthroughs routes in a DOM (jsdom): story/list with the state filter, finished playthroughs tab.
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
let apiClient;
let mockApi;
const mounted = [];
const queryClients = [];

const jan = {
  id: '100000000000000000001', name: 'Jan', email: 'jan@example.com', profileList: ['Users'],
  sessionExpiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
};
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

const buttons = (label) => [...document.querySelectorAll('button, a')].filter((item) => item.textContent.trim() === label);
const apiError = (status, code) => new apiClient.ApiError({ status, code, message: `backend: ${code}`, requestId: 'r-2' });

const story = (id, name, state, extra = {}) => ({
  id, name, state, description: `Popis ${name}.`, genre: 'Detektivka', authorId: jan.id, sceneCount: 3,
  updatedAt: '2026-12-10T18:30:00Z', ...extra,
});

test('My Stories lists the author\'s drafts and published stories and opens them in the editor', async () => {
  const calls = [];
  const api = {
    ...mockApi,
    storyList: async (dtoIn) => {
      calls.push(dtoIn);
      return {
        itemList: [story('st-1', 'Ztracený důkaz', 'published'), story('st-2', 'Noční vlak', 'draft', { sceneCount: 1 })],
        pageInfo: { pageIndex: 0, pageSize: 20, total: 2 },
      };
    },
  };
  await mountApp('/my/stories', { user: jan, api });
  await settle(() => /Noční vlak/.test(text()));
  assert.equal(document.querySelector('h1').textContent, 'Moje příběhy');
  assert.equal(calls[0].state, undefined, 'all states by default');
  assert.match(text(), /Publikovaný/);
  assert.match(text(), /Koncept/);
  assert.match(text(), /1 scéna/);
  assert.ok(document.querySelector('a[href="/editor/st-1"]'));
  assert.ok(document.querySelector('a[href="/editor/st-2"]'));
  assert.ok(buttons('Nový příběh').length, 'create story entry is shown');
});

test('My Stories filter asks story/list for drafts and keeps it in the URL', async () => {
  const calls = [];
  const api = { ...mockApi, storyList: async (dtoIn) => { calls.push(dtoIn); return { itemList: [], pageInfo: { total: 0 } }; } };
  const app = await mountApp('/my/stories', { user: jan, api });
  await settle(() => /Zatím nemáte žádný příběh/.test(text()));
  await click('Koncepty');
  await settle(() => /Nemáte žádný rozpracovaný koncept/.test(text()));
  assert.equal(where(app), '/my/stories?state=draft');
  assert.equal(calls.at(-1).state, 'draft');
});

test('My Stories shows a retryable error when story/list fails', async () => {
  const api = { ...mockApi, storyList: async () => { throw apiError(500, 'storyListFailed'); } };
  await mountApp('/my/stories', { user: jan, api });
  await settle(() => /Příběhy se nepodařilo načíst/.test(text()));
});

test('My Playthroughs: the "Dohrané" tab lists finished playthroughs with the ending and story detail', async () => {
  const calls = [];
  const finished = {
    id: 'run-9', storyId: 'st-1', storyName: 'Ztracený důkaz', state: 'finished', currentSceneName: 'Pachatel dopaden',
    finishedAt: '2026-12-01T10:14:00Z',
  };
  const api = {
    ...mockApi,
    playthroughList: async (dtoIn) => {
      calls.push(dtoIn);
      return { itemList: dtoIn.state === 'finished' ? [finished] : [] };
    },
  };
  const app = await mountApp('/my/playthroughs', { user: petr, api });
  await settle(() => /Žádné rozehrané příběhy/.test(text()));
  await click('Dohrané');
  await settle(() => /Ztracený důkaz/.test(text()));
  assert.equal(where(app), '/my/playthroughs?state=finished');
  assert.equal(document.querySelector('h1').textContent, 'Moje dohrané příběhy');
  assert.ok(calls.some((dtoIn) => dtoIn.state === 'finished'));
  assert.match(text(), /Dohráno: 1\. 12\. 2026/);
  assert.match(text(), /Konec: Pachatel dopaden/);
  assert.ok(document.querySelector('a[href="/play/run-9"]'));
  assert.ok(document.querySelector('a[href="/stories/st-1"]'));
});

test('My Playthroughs: no finished playthroughs is a message', async () => {
  const api = { ...mockApi, playthroughList: async () => ({ itemList: [] }) };
  await mountApp('/my/playthroughs?state=finished', { user: petr, api });
  await settle(() => /Žádné dohrané příběhy/.test(text()));
});
