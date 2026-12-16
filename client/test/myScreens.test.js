import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { createTestServer } from '../vite.testing.mjs';

// My Stories and My Playthroughs routes in a DOM (jsdom): story/list with the state filter, finished playthroughs tab.
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/',
  pretendToBeVisual: true,
});
for (const key of [
  'window',
  'document',
  'HTMLElement',
  'Node',
  'Element',
  'getComputedStyle',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'MutationObserver',
  'KeyboardEvent',
  'MouseEvent',
  'Event',
  'DocumentFragment',
  'sessionStorage',
]) {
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
  id: '100000000000000000001',
  name: 'Jan',
  email: 'jan@example.com',
  profileList: ['Users'],
  sessionExpiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
};
const petr = {
  id: '100000000000000000002',
  name: 'Petr',
  email: 'petr@example.com',
  profileList: ['Users'],
  sessionExpiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
};

before(async () => {
  vite = await createTestServer();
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
    root.render(
      h(
        ui.AppProviders,
        { queryClient, api: { api, mock, setMock: null, canSwitchSource: false } },
        h(router.RouterProvider, { router: memory }),
      ),
    );
    await wait(10);
  });
  return { memory, queryClient };
}
const where = ({ memory }) => memory.state.location.pathname + memory.state.location.search;

const buttons = (label) =>
  [...document.querySelectorAll('button, a')].filter((item) => item.textContent.trim() === label);
const apiError = (status, code) =>
  new apiClient.ApiError({ status, code, message: `backend: ${code}`, requestId: 'r-2' });

function field(label) {
  const found = [...document.querySelectorAll('[role="dialog"] label')].find((item) =>
    item.textContent.startsWith(label),
  );
  assert.ok(found, `missing field: ${label}`);
  return document.getElementById(found.htmlFor);
}
async function fill(label, value) {
  const input = field(label);
  const prototype =
    input.tagName === 'TEXTAREA' ? dom.window.HTMLTextAreaElement.prototype : dom.window.HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(input, value);
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    await wait(5);
  });
}

const story = (id, name, state, extra = {}) => ({
  id,
  name,
  state,
  description: `Popis ${name}.`,
  genre: 'Detektivka',
  authorId: jan.id,
  sceneCount: 3,
  updatedAt: '2026-12-10T18:30:00Z',
  ...extra,
});

test("My Stories lists the author's drafts and published stories and opens them in the editor", async () => {
  const calls = [];
  const api = {
    ...mockApi,
    storyList: async (dtoIn) => {
      calls.push(dtoIn);
      return {
        itemList: [
          story('st-1', 'Ztracený důkaz', 'published'),
          story('st-2', 'Noční vlak', 'draft', { sceneCount: 1 }),
        ],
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
  assert.equal(buttons('Upravit v editoru').length, 1, 'only a draft can be edited');
  assert.equal(buttons('Smazat koncept').length, 1);
  assert.match(buttons('Upravit v editoru')[0].getAttribute('aria-label'), /Noční vlak/);
});

test('New Story cancels, shows validation and keeps values after a failed save, then opens the new draft', async () => {
  const calls = [];
  const api = {
    ...mockApi,
    storyCreate: async (input) => {
      calls.push(input);
      if (calls.length === 1) throw apiError(500, 'storyCreateFailed');
      return mockApi.storyCreate(input);
    },
  };
  const app = await mountApp('/my/stories', { user: petr, api });
  await click('Nový příběh');
  await fill('Název příběhu', 'Neukládat');
  await click('Zrušit');
  assert.equal(document.querySelector('[role="dialog"]'), null);
  await click('Nový příběh');
  assert.equal(field('Název příběhu').value, '');
  await fill('Název příběhu', '   ');
  await fill('Popis', 'p'.repeat(1001));
  await click('Vytvořit příběh');
  assert.match(text(), /Zadejte název příběhu/);
  assert.match(text(), /nejvýše 1000 znaků/);
  await fill('Název příběhu', 'x'.repeat(101));
  await click('Vytvořit příběh');
  assert.match(text(), /nejvýše 100 znaků/);
  assert.equal(calls.length, 0);
  await fill('Název příběhu', '  Nový koncept  ');
  await fill('Popis', '  Popis příběhu ');
  await click('Vytvořit příběh');
  await settle(() => /backend: storyCreateFailed/.test(text()));
  assert.equal(field('Název příběhu').value, '  Nový koncept  ');
  assert.equal(where(app), '/my/stories');
  await click('Vytvořit příběh');
  await settle(() => buttons('Přidat scénu').length === 1);
  assert.deepEqual(calls[1], { name: 'Nový koncept', description: 'Popis příběhu', genre: null });
  assert.match(where(app), /^\/editor\/[a-f0-9]{24}$/);
  assert.equal(document.querySelector('h1').textContent, 'Nový koncept');
  assert.match(text(), /Příběh byl vytvořen/);
  assert.match(text(), /Stav: Koncept/);
  await click('Upravit příběh');
  assert.equal(field('Popis').value, 'Popis příběhu');
  await fill('Název příběhu', 'Nový název');
  await click('Uložit příběh');
  await settle(() => document.querySelector('h1')?.textContent === 'Nový název');
  assert.equal((await mockApi.storyGet(where(app).split('/').at(-1))).story.name, 'Nový název');
});

test('My Stories filter asks story/list for drafts and keeps it in the URL', async () => {
  const calls = [];
  const api = {
    ...mockApi,
    storyList: async (dtoIn) => {
      calls.push(dtoIn);
      return { itemList: [], pageInfo: { total: 0 } };
    },
  };
  const app = await mountApp('/my/stories', { user: jan, api });
  await settle(() => /Zatím nemáte žádný příběh/.test(text()));
  await click('Koncepty');
  await settle(() => /Nemáte žádný rozpracovaný koncept/.test(text()));
  assert.equal(where(app), '/my/stories?state=draft');
  assert.equal(calls.at(-1).state, 'draft');
});

test('a stale draft page returns to the last available page without losing the filter', async () => {
  const calls = [];
  const api = {
    ...mockApi,
    storyList: async ({ state, pageIndex, pageSize }) => {
      calls.push({ state, pageIndex });
      const itemList = pageIndex === 0 ? [{ id: 'one', name: 'Zbývající koncept', state: 'draft' }] : [];
      return { itemList, pageInfo: { total: 1, pageIndex, pageSize } };
    },
  };
  const app = await mountApp('/my/stories?state=draft&page=2', { user: jan, api });
  await settle(() => text().includes('Zbývající koncept'));
  assert.equal(where(app), '/my/stories?state=draft');
  assert.deepEqual(calls, [
    { state: 'draft', pageIndex: 1 },
    { state: 'draft', pageIndex: 0 },
  ]);
});

test('My Stories shows a retryable error when story/list fails', async () => {
  const api = {
    ...mockApi,
    storyList: async () => {
      throw apiError(500, 'storyListFailed');
    },
  };
  await mountApp('/my/stories', { user: jan, api });
  await settle(() => /Příběhy se nepodařilo načíst/.test(text()));
});

test('My Playthroughs: the "Dohrané" tab lists finished playthroughs with the ending and story detail', async () => {
  const calls = [];
  const finished = {
    id: 'run-9',
    storyId: 'st-1',
    storyName: 'Ztracený důkaz',
    state: 'finished',
    currentSceneName: 'Pachatel dopaden',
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

test('My Playthroughs exposes record 51 on both tabs, keeps the page in the URL and resets it on tab change', async () => {
  const api = {
    ...mockApi,
    playthroughList: async ({ state, pageIndex, pageSize }) => {
      const start = pageIndex * pageSize;
      const itemList = Array.from({ length: Math.min(pageSize, 51 - start) }, (_, index) => ({
        id: 'run-' + (start + index),
        storyId: 'story-' + index,
        storyName: state + ' ' + (start + index + 1),
        state,
      }));
      return { itemList, pageInfo: { total: 51, pageIndex, pageSize } };
    },
  };
  const app = await mountApp('/my/playthroughs', { user: petr, api });
  for (const state of ['inProgress', 'finished']) {
    await settle(() => document.querySelectorAll('article').length === 50);
    await click('2');
    await settle(() => document.querySelectorAll('article').length === 1);
    assert.equal(document.querySelector('article').getAttribute('aria-label'), state + ' 51');
    assert.equal(where(app), '/my/playthroughs?' + (state === 'finished' ? 'state=finished&' : '') + 'page=2');
    if (state === 'inProgress') {
      await click('Dohrané');
      assert.equal(where(app), '/my/playthroughs?state=finished');
    }
  }
});
