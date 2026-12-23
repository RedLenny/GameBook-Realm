import assert from 'node:assert/strict';
import { after, afterEach, before, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { createTestServer } from '../vite.testing.mjs';

// Routes Story Library, Story Editor and Play in a DOM (jsdom), against the mock API.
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
let pathsModule;
const paths = () => pathsModule.paths;
const mounted = [];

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
  pathsModule = await load('/src/uve/paths.js');
});

async function unmountAll() {
  while (mounted.length) {
    const { root, memory, queryClient } = mounted.pop();
    await act(async () => root.unmount());
    memory.dispose();
    queryClient.clear();
  }
}

afterEach(unmountAll);

after(async () => {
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
  if (user !== undefined) queryClient.setQueryData(['auth', 'me'], user);
  const memory = router.createMemoryRouter(routes, { initialEntries: [path] });
  const root = createRoot(document.getElementById('root'));
  mounted.push({ root, memory, queryClient });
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

const STORY = '6720a1f0c2b5a1d3e4f50001';
const buttons = (label) => [...document.querySelectorAll('button')].filter((item) => item.textContent.trim() === label);
const sceneCards = () => document.querySelectorAll('section[aria-label^="Scéna"]');
const apiError = (status, code, details) =>
  new apiClient.ApiError({ status, code, message: `backend: ${code}`, details, requestId: 'r-1' });
const JAN = { ...petr, id: '100000000000000000001', name: 'Jan' };
const cards = () => [...document.querySelectorAll('ul > li a[href^="/stories/"]')];
async function type(label, value) {
  const input = [...document.querySelectorAll('input')].find((item) => item.labels?.[0]?.textContent.includes(label));
  assert.ok(input, `input "${label}" not found`);
  const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setValue.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    await wait(10);
  });
}

// --- Story Library ---

test('story library lists published stories as links to their detail', async () => {
  await mountApp(paths().storyLibrary, { user: petr });
  await settle(() => cards().length === 1);
  assert.equal(document.querySelector('h1').textContent, 'Katalog příběhů');
  assert.match(text(), /Nalezeno příběhů: 1/);
  assert.match(text(), /Ztracený důkaz/);
  assert.match(text(), /Detektivka/);
  assert.match(text(), /Zatím bez hodnocení/);
  assert.equal(cards()[0].getAttribute('href'), `/stories/${STORY}`);
});

test('story library searches by name after typing and keeps the query in the URL', async () => {
  const queries = [];
  const searchApi = {
    ...mockApi,
    storySearch: async (dtoIn) => {
      queries.push(dtoIn);
      return mockApi.storySearch(dtoIn);
    },
  };
  const app = await mountApp(paths().storyLibrary, { user: petr, api: searchApi });
  await settle(() => cards().length === 1);
  await type('Hledat příběh', 'drak');
  await settle(() => /nenašli žádný příběh/.test(text()));
  assert.match(text(), /Pro „drak“ jsme nenašli žádný příběh\./);
  assert.doesNotMatch(text(), /Zatím tu není žádný příběh/);
  assert.equal(where(app), '/stories?q=drak');
  assert.deepEqual(queries.at(-1), { query: 'drak', pageIndex: 0, pageSize: 20 });

  await type('Hledat příběh', '  DŮKAZ ');
  await settle(() => cards().length === 1);
  assert.equal(where(app), `/stories?q=${encodeURIComponent('DŮKAZ')}`);
});

test('story library reads the query and page from the URL and pages the results', async () => {
  const many = Array.from({ length: 45 }, (_, index) => ({
    id: `6720a1f0c2b5a1d3e4f6${String(index).padStart(4, '0')}`,
    name: `Příběh ${index}`,
  }));
  const pageApi = {
    ...mockApi,
    storySearch: async ({ query, pageIndex, pageSize }) => ({
      itemList: many
        .filter((story) => story.name.includes(query))
        .slice(pageIndex * pageSize, (pageIndex + 1) * pageSize),
      pageInfo: { pageIndex, pageSize, total: many.length },
    }),
  };
  const app = await mountApp('/stories?q=P%C5%99%C3%ADb%C4%9Bh&page=2', { user: petr, api: pageApi });
  await settle(() => cards().length === 20);
  assert.equal(document.querySelector('input[type="search"]').value, 'Příběh');
  assert.match(text(), /Příběh 20/);
  assert.match(text(), /Nalezeno příběhů: 45/);
  const page3 = document.querySelector('button[aria-label="Go to page 3"]');
  assert.ok(page3, 'pagination');
  await act(async () => {
    page3.click();
    await wait(10);
  });
  await settle(() => cards().length === 5);
  assert.equal(where(app), `/stories?q=${encodeURIComponent('Příběh')}&page=3`);
});

test('story library shows a search failure with a retry', async () => {
  let fail = true;
  const failingApi = {
    ...mockApi,
    storySearch: async (dtoIn) => {
      if (fail) throw apiError(500, 'storySearchFailed');
      return mockApi.storySearch(dtoIn);
    },
  };
  await mountApp(paths().storyLibrary, { user: petr, api: failingApi });
  await settle(() => /Příběhy se nepodařilo vyhledat/.test(text()), 4000);
  assert.match(text(), /backend: storySearchFailed/);
  fail = false;
  await click('Zkusit znovu');
  await settle(() => cards().length === 1);
});

// --- Story Editor ---

test("story editor shows the scenes of the author's story, the selected scene and its decisions", async () => {
  const app = await mountApp(paths().storyEditor(STORY), { user: JAN });
  await settle(() => document.querySelector('h1')?.textContent === 'Ztracený důkaz');
  assert.match(text(), /Stav: Publikovaný/);
  assert.match(text(), /Scény \(6\)/);
  assert.match(text(), /Příběh je publikovaný, jeho scény a rozhodnutí už nelze měnit\./);
  // No scene in the URL: the initial scene is selected.
  await settle(() => /scene=/.test(where(app)));
  assert.equal(where(app), `/editor/${STORY}?scene=6720a1f0c2b5a1d3e4f51001`);
  assert.match(text(), /Rozhodnutí \(2\)/);
  assert.match(text(), /Objednat si kávu → Rozhovor v kavárně/);

  // A decision's target opens that scene.
  await click('Rozhovor v kavárně');
  await settle(() => /Vyptávat se číšníka/.test(text()));
  assert.equal(where(app), `/editor/${STORY}?scene=6720a1f0c2b5a1d3e4f51002`);
});

test('story editor opens the scene from the URL and shows a final scene without decisions', async () => {
  const scene = '6720a1f0c2b5a1d3e4f51005';
  const app = await mountApp(`${paths().storyEditor(STORY)}?scene=${scene}`, { user: JAN });
  await settle(() => /Koncová scéna nemá rozhodnutí/.test(text()));
  assert.equal(where(app), `/editor/${STORY}?scene=${scene}`);
});

test('story editor is only for the author', async () => {
  await mountApp(paths().storyEditor(STORY), { user: petr });
  await settle(() => /Tento příběh nemůžete upravovat/.test(text()));
  assert.ok(!document.querySelector('nav[aria-label="Scény příběhu"]'), 'no scene list');
});

test('story editor of an empty draft and of a missing story', async () => {
  const draftApi = {
    ...mockApi,
    storyGet: async () => ({
      story: { id: STORY, name: 'Nový příběh', state: 'draft', authorId: JAN.id, genre: null, description: '' },
      sceneList: [],
    }),
  };
  await mountApp(paths().storyEditor(STORY), { user: JAN, api: draftApi });
  await settle(() => /Příběh zatím nemá žádnou scénu\. Začněte úvodní scénou\./.test(text()));
  assert.match(text(), /Stav: Koncept/);
  assert.doesNotMatch(text(), /je publikovaný/);

  await mountApp(paths().storyEditor('6720a1f0c2b5a1d3e4f5ffff'), { user: JAN });
  await settle(() => /Příběh se nepodařilo načíst/.test(text()));
  assert.match(text(), /Příběh nebyl nalezen\./);
});

// --- Play ---

test('play shows the started playthrough from the cache, then plays it to the end', async () => {
  const started = await mockApi.playthroughStart({ storyId: STORY, restart: true });
  const id = started.playthrough.id;
  let gets = 0;
  const playApi = {
    ...mockApi,
    playthroughGet: async (...args) => {
      gets += 1;
      return mockApi.playthroughGet(...args);
    },
  };
  const app = await mountApp(paths().play(id), { user: petr, api: playApi });
  await settle(() => sceneCards().length === 1);
  assert.equal(document.querySelector('h1').textContent, 'Ztracený důkaz');
  assert.match(text(), /Příchod do kavárny/);
  assert.match(text(), /Navštíveno scén: \d z 6/);

  for (const [decision, scene] of [
    ['Objednat si kávu', 'Rozhovor v kavárně'],
    ['Vyptávat se číšníka', 'Číšníkova výpověď'],
  ]) {
    await click(decision);
    await settle(() => sceneCards()[0]?.getAttribute('aria-label') === `Scéna ${scene}`);
  }
  // Follow the first decision until the story ends.
  for (let step = 0; step < 5 && !/Konec příběhu/.test(text()); step++) {
    const choice = sceneCards()[0].querySelector('li button');
    await act(async () => {
      choice.click();
      await wait(10);
    });
    await settle(() => /Konec příběhu/.test(text()) || !choice.isConnected);
  }
  assert.match(text(), /Konec příběhu/);
  assert.match(text(), /Dokončeno/);
  assert.match(text(), /Koncová scéna/);
  assert.equal(document.querySelector('a[href^="/stories/"]')?.getAttribute('href'), `/stories/${STORY}`);
  assert.ok(gets >= 1, 'playthrough/get refreshed the cached state');
  assert.equal(where(app), `/play/${id}`);
});

test('play shows Continue Playthrough errors with the right actions', async () => {
  const notFound = {
    ...mockApi,
    playthroughGet: async () => {
      throw apiError(404, 'playthroughNotFound');
    },
  };
  await mountApp(paths().play('6720a1f0c2b5a1d3e4f5aaaa'), { user: petr, api: notFound });
  await settle(() => /Hraní nebylo nalezeno/.test(text()));
  assert.equal(document.querySelector('h1').textContent, 'Hraní příběhu');
  assert.equal(buttons('Zkusit znovu').length, 0, 'no retry for a missing playthrough');
  assert.ok(document.querySelector(`a[href="${paths().myPlaythroughs}"]`));

  let fail = true;
  const flaky = {
    ...mockApi,
    playthroughGet: async (id) => {
      if (fail) throw apiError(500, 'playthroughLoadFailed');
      return mockApi.playthroughGet(id);
    },
  };
  const started = await mockApi.playthroughStart({ storyId: STORY, restart: true });
  await mountApp(paths().play(started.playthrough.id), { user: petr, api: flaky });
  await settle(() => /Nepodařilo se načíst uložený postup/.test(text()), 4000);
  fail = false;
  await click('Zkusit znovu');
  await settle(() => sceneCards().length === 1);
});

test('play keeps the scene when saving a decision fails', async () => {
  const started = await mockApi.playthroughStart({ storyId: STORY, restart: true });
  const failing = {
    ...mockApi,
    playthroughChooseDecision: async () => {
      throw apiError(500, 'decisionSaveFailed');
    },
  };
  await mountApp(paths().play(started.playthrough.id), { user: petr, api: failing });
  await settle(() => sceneCards().length === 1);
  await click('Objednat si kávu');
  await settle(() => /Nepodařilo se uložit váš postup/.test(text()));
  assert.match(text(), /Příchod do kavárny/);
});

// --- Story Editor: Edit Scene (SceneForm) ---

test('story editor lets the author edit a scene of a draft and shows the saved scene', async () => {
  const { story } = await mockApi.storyCreate({ name: 'Koncept k úpravě', description: 'Popis', genre: 'Detektivka' });
  const { scene } = await mockApi.sceneCreate({
    storyId: story.id,
    name: 'Původní název',
    content: 'Původní text',
    type: 'initial',
  });
  await mountApp(`${paths().storyEditor(story.id)}?scene=${scene.id}`, { user: petr });
  await settle(() => buttons('Upravit scénu').length === 1);

  await click('Upravit scénu');
  assert.equal(buttons('Upravit scénu').length, 0);
  await type('Název scény', 'Nový název');
  await click('Uložit scénu');
  await settle(
    () => buttons('Upravit scénu').length === 1 && sceneCards()[0]?.getAttribute('aria-label') === 'Scéna Nový název',
  );

  assert.match(text(), /Scéna byla uložena\./);
  assert.match(text(), /Nový název/);
  assert.doesNotMatch(text(), /Původní název/);
});

test('story editor offers no scene editing for a published story', async () => {
  await mountApp(paths().storyEditor(STORY), { user: JAN });
  await settle(() => sceneCards().length === 1);
  assert.match(text(), /Příběh je publikovaný/);
  assert.equal(buttons('Upravit scénu').length, 0);
});
