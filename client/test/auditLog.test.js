import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { createTestServer } from '../vite.testing.mjs';

// Audit log route (Authorities) in a DOM (jsdom): audit/list with filter and paging in the URL, row detail,
// empty and error states; the mock audit/list (validation, 403, records written by mock commands);
// httpApi.auditList calls GET /api/audit/audit/list.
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
let httpApi;
let mockData;
const mounted = [];
const queryClients = [];

const hours = new Date(Date.now() + 3600 * 1000).toISOString();
const hana = {
  id: '100000000000000000009',
  name: 'Hana',
  email: 'hana@example.com',
  profileList: ['Users', 'Authorities'],
  sessionExpiresAt: hours,
};
const petr = {
  id: '100000000000000000002',
  name: 'Petr',
  email: 'petr@example.com',
  profileList: ['Users'],
  sessionExpiresAt: hours,
};
const JAN = '100000000000000000001';
const STORY = '6720a1f0c2b5a1d3e4f50001';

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
  httpApi = await load('/src/api/httpApi.js');
  mockData = await load('/src/mocks/data.js');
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
// Types into a MUI TextField found by its label (React listens to the native input event).
async function type(label, value) {
  const field = [...document.querySelectorAll('label')].find(
    (item) => item.textContent.replace('*', '').trim() === label,
  );
  assert.ok(field, `field "${label}" not found`);
  const input = document.getElementById(field.htmlFor);
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    await wait(10);
  });
}
// Opens a MUI select by its label and picks an option.
async function choose(label, option) {
  const field = [...document.querySelectorAll('[id$="-label"]')].find((item) => item.textContent.trim() === label);
  assert.ok(field, `select "${label}" not found`);
  const control = document.querySelector(`[role="combobox"][aria-labelledby="${field.id}"]`);
  await act(async () => {
    control.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }));
    await wait(10);
  });
  const item = [...document.querySelectorAll('[role="option"]')].find((entry) => entry.textContent.trim() === option);
  assert.ok(item, `option "${option}" not found`);
  await act(async () => {
    item.click();
    await wait(10);
  });
}

async function mountApp(path, { user = hana, api = mockApi } = {}) {
  await unmountAll();
  document.body.innerHTML = '<div id="root"></div>';
  const queryClient = ui.createQueryClient();
  queryClients.push(queryClient);
  queryClient.setQueryData(['auth', 'me'], user);
  const memory = router.createMemoryRouter(routes, { initialEntries: [path] });
  const root = createRoot(document.getElementById('root'));
  mounted.push(root);
  await act(async () => {
    root.render(
      h(
        ui.AppProviders,
        { queryClient, api: { api, mock: false, setMock: null, canSwitchSource: false } },
        h(router.RouterProvider, { router: memory }),
      ),
    );
    await wait(10);
  });
  return { memory, queryClient };
}
const where = ({ memory }) => memory.state.location.pathname + memory.state.location.search;
const rows = () =>
  [...document.querySelectorAll('table[aria-label="Záznamy audit logu"] tbody tr')].filter((row) =>
    row.querySelector('td[title]'),
  );

const record = (n, extra = {}) => ({
  id: `6720a1f0c2b5a1d3e4f5e${String(n).padStart(3, '0')}`,
  actorId: JAN,
  actorName: null,
  actorProfiles: ['Users'],
  operation: 'story/create',
  entityType: 'story',
  entityId: STORY,
  storyId: STORY,
  result: 'success',
  errorCode: null,
  detail: { name: 'Ztracený důkaz', genre: 'Detektivka' },
  requestId: `req-${n}`,
  at: '2026-11-13T18:00:00.000Z',
  ...extra,
});
const listing = (itemList, total = itemList.length, pageIndex = 0) => ({
  itemList,
  pageInfo: { pageIndex, pageSize: 20, total },
  uuAppErrorMap: {},
});
const recordingApi = (answer) => {
  const calls = [];
  return {
    calls,
    api: {
      ...mockApi,
      auditList: async (dtoIn) => {
        calls.push(dtoIn);
        return answer(dtoIn);
      },
    },
  };
};

test('Audit log lists audit/list records newest first with Czech labels', async () => {
  const { api, calls } = recordingApi(() =>
    listing([
      record(2, {
        operation: 'scene/update',
        entityType: 'scene',
        result: 'denied',
        errorCode: 'userNotAuthorized',
        actorId: petr.id,
        actorProfiles: ['Users', 'Authorities'],
        at: '2026-11-14T09:15:00.000Z',
      }),
      record(1),
    ]),
  );
  await mountApp('/audit', { api });
  await settle(() => rows().length === 2);
  assert.equal(document.querySelector('h1').textContent, 'Audit log');
  assert.deepEqual(calls[0], {
    actorId: undefined,
    storyId: undefined,
    entityType: undefined,
    result: undefined,
    pageIndex: 0,
    pageSize: 20,
  });
  const [first, second] = rows().map((row) => row.textContent);
  assert.match(first, /Úprava scény/);
  assert.match(first, /scene\/update/);
  assert.match(first, /Zamítnuto/);
  assert.match(first, /userNotAuthorized/);
  assert.match(first, /Authorities/);
  assert.match(second, /Vytvoření příběhu/);
  assert.match(second, /Úspěch/);
  // Záznam bez jména (starší data) ukáže aspoň id uživatele.
  assert.match(second, new RegExp(JAN));
  assert.match(text(), /Záznamy 1–2 z 2/);
});

test('Audit log shows the user name instead of the id, the id stays in the detail', async () => {
  const { api } = recordingApi(() => listing([record(1, { actorName: 'Jan Nováček' })]));
  await mountApp('/audit', { api });
  await settle(() => rows().length === 1);
  const [row] = rows();
  assert.match(row.textContent, /Jan Nováček/);
  assert.doesNotMatch(row.textContent, new RegExp(JAN));
  assert.equal(row.querySelector('[title="' + JAN + '"]').textContent, 'Jan Nováček');
  const toggle = document.querySelector('button[aria-label="Zobrazit detail záznamu"]');
  await act(async () => {
    toggle.click();
    await wait(10);
  });
  await settle(() => /req-1/.test(text()));
  assert.match(text(), new RegExp(`Jan Nováček · ${JAN}`));
});

test('mock audit log fills actorName like the gateway (seed and own actions)', async () => {
  const { itemList } = await mockApi.auditList({ pageSize: 100 });
  assert.ok(itemList.length > 0);
  assert.ok(itemList.every((item) => typeof item.actorName === 'string' && item.actorName.length > 0));
});

test('a row opens its detail with the record data and a link to the story', async () => {
  const { api } = recordingApi(() => listing([record(1)]));
  await mountApp('/audit', { api });
  await settle(() => rows().length === 1);
  assert.doesNotMatch(text(), /req-1/);
  const toggle = document.querySelector('button[aria-label="Zobrazit detail záznamu"]');
  await act(async () => {
    toggle.click();
    await wait(10);
  });
  await settle(() => /req-1/.test(text()));
  assert.match(text(), /Detektivka/);
  assert.ok(document.querySelector(`a[href="/stories/${STORY}"]`));
  assert.equal(
    document.querySelector('button[aria-label="Skrýt detail záznamu"]').getAttribute('aria-expanded'),
    'true',
  );
});

test('"Jen tento uživatel" in the detail filters by the actor and keeps it in the URL', async () => {
  const { api, calls } = recordingApi(() => listing([record(1)]));
  const app = await mountApp('/audit', { api });
  await settle(() => rows().length === 1);
  await act(async () => {
    document.querySelector('button[aria-label="Zobrazit detail záznamu"]').click();
    await wait(10);
  });
  await click('Jen tento uživatel');
  await settle(() => calls.at(-1).actorId === JAN);
  assert.equal(where(app), `/audit?actorId=${JAN}`);
  assert.equal(document.querySelector('input[maxlength="200"]').value, JAN, 'the filter field shows the actor');
  assert.ok([...document.querySelectorAll('button')].some((item) => item.textContent === 'Zrušit filtr'));
});

test('selects and text fields of the filter go to audit/list; an invalid story ID is not sent', async () => {
  const { api, calls } = recordingApi(() => listing([]));
  const app = await mountApp('/audit', { api });
  await settle(() => /Audit log je zatím prázdný/.test(text()));

  await choose('Výsledek', 'Zamítnuto');
  await settle(() => calls.at(-1).result === 'denied');
  await choose('Objekt', 'Scéna');
  await settle(() => calls.at(-1).entityType === 'scene');
  assert.match(text(), /Filtru neodpovídá žádný záznam/);

  const before = calls.length;
  await type('ID příběhu', 'abc');
  await click('Filtrovat');
  assert.match(text(), /ID příběhu má 24 znaků/);
  await act(async () => wait(50));
  assert.equal(calls.length, before, 'no request with an invalid story ID');

  await type('ID příběhu', STORY.toUpperCase());
  await type('ID uživatele', ` ${JAN} `);
  await click('Filtrovat');
  await settle(() => calls.at(-1).storyId === STORY);
  assert.equal(calls.at(-1).actorId, JAN);
  assert.equal(where(app), `/audit?actorId=${JAN}&storyId=${STORY}&entityType=scene&result=denied`);

  await click('Zrušit filtr');
  await settle(() => /Audit log je zatím prázdný/.test(text()));
  assert.equal(where(app), '/audit');
});

test('filter and page are read from the URL; unknown values are ignored', async () => {
  const { api, calls } = recordingApi(({ pageIndex }) => listing([record(21 + pageIndex)], 45, pageIndex));
  const app = await mountApp('/audit?result=error&entityType=planet&storyId=xyz&page=2', { api });
  await settle(() => rows().length === 1);
  assert.deepEqual(calls[0], {
    actorId: undefined,
    storyId: undefined,
    entityType: undefined,
    result: 'error',
    pageIndex: 1,
    pageSize: 20,
  });
  assert.match(text(), /Záznamy 21–21 z 45/);
  const third = document.querySelector('button[aria-label="Go to page 3"]');
  assert.ok(third, 'pagination with 3 pages');
  await act(async () => {
    third.click();
    await wait(10);
  });
  await settle(() => calls.at(-1).pageIndex === 2);
  assert.equal(where(app), '/audit?result=error&page=3');
});

test('a failing audit/list shows the backend message with retry', async () => {
  let fail = true;
  const api = {
    ...mockApi,
    auditList: async () => {
      if (fail)
        throw new apiClient.ApiError({
          status: 500,
          code: 'auditListFailed',
          message: 'Audit log se nepodařilo načíst. Zkuste to prosím znovu.',
          requestId: 'r-7',
        });
      return listing([record(1)]);
    },
  };
  await mountApp('/audit', { api });
  await settle(() => /Audit log se nepodařilo načíst\. Zkuste/.test(text()));
  assert.match(text(), /Kód požadavku: r-7/);
  fail = false;
  await click('Zkusit znovu');
  await settle(() => rows().length === 1);
});

test('a user without Authorities does not reach the screen and audit/list is not called', async () => {
  const { api, calls } = recordingApi(() => listing([]));
  await mountApp('/audit', { user: petr, api });
  await settle(() => /Pro tuto stránku nemáte oprávnění/.test(text()));
  assert.equal(calls.length, 0);
});

test('mock audit/list: seed records newest first, filters, paging and validation like the backend', async () => {
  const all = await mockApi.auditList();
  assert.ok(all.itemList.length >= mockData.mockAuditLog.length);
  const times = all.itemList.map((item) => item.at);
  assert.deepEqual(times, [...times].sort().reverse(), 'newest first');
  assert.deepEqual(all.pageInfo, { pageIndex: 0, pageSize: 20, total: all.itemList.length });

  const denied = await mockApi.auditList({ result: 'denied' });
  assert.ok(denied.itemList.length > 0);
  assert.ok(denied.itemList.every((item) => item.result === 'denied'));
  const jan = await mockApi.auditList({ actorId: JAN, entityType: 'story', storyId: STORY.toUpperCase() });
  assert.ok(jan.itemList.length > 0);
  assert.ok(
    jan.itemList.every((item) => item.actorId === JAN && item.entityType === 'story' && item.storyId === STORY),
  );
  const second = await mockApi.auditList({ pageIndex: 1, pageSize: 2 });
  assert.deepEqual(
    second.itemList.map((item) => item.id),
    all.itemList.slice(2, 4).map((item) => item.id),
  );

  for (const dtoIn of [
    { storyId: 'abc' },
    { entityType: 'planet' },
    { result: 'ok' },
    { pageSize: 101 },
    { pageIndex: -1 },
  ]) {
    await assert.rejects(
      mockApi.auditList(dtoIn),
      (error) => error.status === 400 && error.code === 'invalidDtoIn',
      JSON.stringify(dtoIn),
    );
  }
});

test('mock audit/list: a story created in the mock appears as a new success record', async () => {
  const { story } = await mockApi.storyCreate({ name: 'Noční vlak', genre: 'Thriller' });
  const { itemList } = await mockApi.auditList({ storyId: story.id });
  assert.equal(itemList.length, 1);
  assert.equal(itemList[0].operation, 'story/create');
  assert.equal(itemList[0].result, 'success');
  assert.equal(itemList[0].actorId, mockData.mockUser.id);
  assert.deepEqual(itemList[0].detail, { name: 'Noční vlak', genre: 'Thriller' });
});

test('mock audit/list answers 403 userNotAuthorized without the Authorities profile', async () => {
  const profiles = mockData.mockUser.profileList;
  mockData.mockUser.profileList = ['Users'];
  try {
    await assert.rejects(mockApi.auditList(), (error) => error.status === 403 && error.code === 'userNotAuthorized');
  } finally {
    mockData.mockUser.profileList = profiles;
  }
});

test('httpApi.auditList calls GET /api/audit/audit/list with only the filled filter', async () => {
  const original = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, init) => {
    requests.push({ url: String(url), method: init.method });
    return new Response(JSON.stringify(listing([])), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    await httpApi.auditList({ result: 'denied', storyId: STORY, actorId: undefined, pageIndex: 0, pageSize: 20 });
  } finally {
    globalThis.fetch = original;
  }
  assert.equal(requests[0].method, 'GET');
  assert.match(
    requests[0].url,
    new RegExp(`/api/audit/audit/list\\?storyId=${STORY}&result=denied&pageIndex=0&pageSize=20$`),
  );
});
