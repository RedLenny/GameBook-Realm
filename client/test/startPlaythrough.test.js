import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { createTestServer } from '../vite.testing.mjs';

// Start Playthrough FE in a DOM (jsdom): story detail, start, initial scene, in-progress dialog and errors A1–A5.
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
let playthrough;
let mockApi;
const mounted = [];
const queryClients = [];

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
  playthrough = await load('/src/playthrough/index.js');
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

const STORY = '6720a1f0c2b5a1d3e4f50001';
const buttons = (label) => [...document.querySelectorAll('button')].filter((item) => item.textContent.trim() === label);
const sceneCards = () => document.querySelectorAll('section[aria-label^="Scéna"]');
const apiError = (status, code, details) =>
  new apiClient.ApiError({ status, code, message: `backend: ${code}`, details, requestId: 'r-1' });

// Mock API with a fresh in-progress state per test: playthroughStart is replaced when a test needs it.
function api(overrides = {}) {
  return { ...mockApi, ratingGetStats: async () => ({ averageRating: 4.6, ratingCount: 128 }), ...overrides };
}

test('story detail shows the story and "Začít hrát" starts the playthrough at the initial scene', async () => {
  let calls = 0;
  const startApi = api({
    playthroughStart: async (dtoIn) => {
      calls += 1;
      assert.deepEqual(dtoIn, { storyId: STORY, restart: false });
      return mockApi.playthroughStart({ ...dtoIn, restart: true });
    },
  });
  const app = await mountApp(`/stories/${STORY}`, { user: petr, api: startApi });
  await settle(() => document.querySelector('h1')?.textContent === 'Ztracený důkaz');
  assert.match(text(), /Žánr: Detektivka/);
  await settle(() => /Hodnocení: 4,6/.test(text()));
  assert.match(text(), /\(128 hodnocení\)/);
  assert.match(text(), /Hraní začne od úvodní scény příběhu\./);
  assert.equal(sceneCards().length, 0, 'no scene before the start');

  await click('Začít hrát');
  await settle(() => sceneCards().length === 1);
  assert.equal(calls, 1);
  assert.match(text(), /Příchod do kavárny/);
  assert.match(text(), /Úvodní scéna/);
  assert.match(text(), /Co uděláte\?/);
  const decisions = sceneCards()[0].querySelectorAll('li button');
  assert.ok(decisions.length >= 1);
  assert.equal(buttons('Začít hrát')[0].disabled, true, 'started once');

  const playthroughId = [...app.queryClient.getQueryCache().getAll()].find(
    (query) => query.queryKey[0] === 'playthrough',
  )?.queryKey[1];
  assert.ok(playthroughId, 'start result kept for the playthrough screen');
  await act(async () => {
    decisions[0].click();
    await wait(10);
  });
  await settle(() => where(app) === `/play/${playthroughId}`);
  const saved = app.queryClient.getQueryData(playthrough.playthroughKey(playthroughId));
  assert.ok(saved.currentScene.name, 'chosen scene kept for the playthrough screen');
});

test('retrying a first choice after a lost response loads the saved scene without advancing twice', async () => {
  const choices = [];
  let saved;
  const startApi = api({
    playthroughStart: (input) => mockApi.playthroughStart({ ...input, restart: true }),
    playthroughChooseDecision: async (input) => {
      choices.push(input);
      if (choices.length === 1) {
        saved = await mockApi.playthroughChooseDecision(input);
        throw apiError(0, 'NETWORK_ERROR');
      }
      return mockApi.playthroughChooseDecision(input);
    },
  });
  const app = await mountApp(`/stories/${STORY}`, { user: petr, api: startApi });
  await settle(() => buttons('Začít hrát').length === 1);
  await click('Začít hrát');
  await settle(() => sceneCards().length === 1);
  await click('Objednat si kávu');
  await settle(() => buttons('Zkusit znovu').length === 1);
  assert.match(text(), /Příchod do kavárny/);
  await click('Zkusit znovu');
  await settle(() => where(app) === `/play/${saved.playthrough.id}` && text().includes(saved.currentScene.name));
  assert.deepEqual(choices, [choices[0], choices[0]]);
  const current = app.queryClient.getQueryData(playthrough.playthroughKey(saved.playthrough.id));
  assert.equal(current.playthrough.history.length, 1);
  assert.equal(current.currentScene.id, saved.currentScene.id);
});

test('a story already in progress offers "Pokračovat" or "Začít znovu"', async () => {
  const restarts = [];
  const conflictApi = api({
    playthroughStart: async ({ storyId, restart }) => {
      restarts.push(restart);
      if (!restart) throw apiError(409, 'playthroughInProgress', { playthroughId: 'old-run' });
      return mockApi.playthroughStart({ storyId, restart: true });
    },
  });
  let app = await mountApp(`/stories/${STORY}`, { user: petr, api: conflictApi });
  await settle(() => buttons('Začít hrát').length === 1);
  await click('Začít hrát');
  await settle(() => /Příběh už máte rozehraný/.test(text()));
  assert.match(text(), /Začít znovu ukončí rozehrané hraní\./);
  assert.doesNotMatch(text(), /backend: playthroughInProgress/, 'the conflict is not shown as an error');
  await click('Začít znovu');
  await settle(() => sceneCards().length === 1);
  assert.deepEqual(restarts, [false, true]);
  await settle(() => !document.querySelector('[role="dialog"]'));

  app = await mountApp(`/stories/${STORY}`, { user: petr, api: conflictApi });
  await settle(() => buttons('Začít hrát').length === 1);
  await click('Začít hrát');
  await settle(() => buttons('Pokračovat').length === 1);
  await click('Pokračovat');
  await settle(() => where(app) === '/play/old-run');
});

test('start errors use the messages of the BUC (A1–A5), "Zkusit znovu" only for technical ones', async () => {
  const cases = [
    ['storyNotFound', 404, /Příběh nebyl nalezen\./, false],
    ['storyNotPublished', 409, /Tento příběh momentálně není dostupný pro hraní\./, false],
    ['initialSceneNotFound', 409, /Příběh nelze spustit, protože nemá definovanou úvodní scénu\./, false],
    ['playthroughCreateFailed', 500, /Hraní příběhu se nepodařilo zahájit\. Zkuste to prosím znovu\./, true],
    ['sceneLoadFailed', 503, /Scénu se nepodařilo načíst\. Zkuste to prosím znovu\./, true],
  ];
  for (const [code, status, message, retry] of cases) {
    let calls = 0;
    await mountApp(`/stories/${STORY}`, {
      user: petr,
      api: api({
        playthroughStart: async () => {
          calls += 1;
          throw apiError(status, code);
        },
      }),
    });
    await settle(() => buttons('Začít hrát').length === 1);
    await click('Začít hrát');
    await settle(() => message.test(text()), 2000);
    assert.equal(buttons('Zkusit znovu').length, retry ? 1 : 0, code);
    assert.ok(document.querySelector('a[href="/stories"]'), `${code}: back to the story list`);
    if (retry) {
      await click('Zkusit znovu');
      await settle(() => calls === 2);
    }
  }
});

test('a draft story cannot be started and the detail works without rating', async () => {
  const draft = { id: STORY, name: 'Rozepsaný příběh', description: '', state: 'draft', authorId: petr.id };
  await mountApp(`/stories/${STORY}`, {
    user: petr,
    api: api({
      storyGet: async () => ({ story: draft }),
      ratingGetStats: async () => {
        throw apiError(503, 'x');
      },
    }),
  });
  await settle(() => document.querySelector('h1')?.textContent === 'Rozepsaný příběh');
  assert.match(text(), /Příběh zatím není publikovaný/);
  assert.match(text(), /Autor: vy/);
  assert.equal(buttons('Začít hrát').length, 0);
  assert.ok(document.querySelector(`a[href="/editor/${STORY}"]`));
});

test('a long description can be opened in full on a phone, a short one has no toggle', async () => {
  const long = { id: STORY, name: 'Dlouhý popis', description: 'Popis příběhu. '.repeat(30), state: 'published' };
  await mountApp(`/stories/${STORY}`, { user: petr, api: api({ storyGet: async () => ({ story: long }) }) });
  await settle(() => document.querySelector('h1')?.textContent === 'Dlouhý popis');
  assert.equal(buttons('Zobrazit celý popis')[0].getAttribute('aria-expanded'), 'false');
  await click('Zobrazit celý popis');
  assert.equal(buttons('Zobrazit méně')[0].getAttribute('aria-expanded'), 'true');
  assert.equal(buttons('Začít hrát').length, 1);

  await unmountAll();
  const short = { ...long, name: 'Krátký popis', description: 'Krátký popis.' };
  await mountApp(`/stories/${STORY}`, { user: petr, api: api({ storyGet: async () => ({ story: short }) }) });
  await settle(() => document.querySelector('h1')?.textContent === 'Krátký popis');
  assert.equal(buttons('Zobrazit celý popis').length, 0);
});

test('an unknown story shows the error with retry', async () => {
  await mountApp('/stories/6720a1f0c2b5a1d3e4f5ffff', { user: petr });
  await settle(() => /Příběh se nepodařilo načíst/.test(text()));
  assert.equal(buttons('Zkusit znovu').length, 1);
});

test('describeError: unknown technical errors get the BUC message, other unknown codes keep the backend one', () => {
  const known = playthrough.describeError(apiError(404, 'storyNotFound'), playthrough.START_ERRORS);
  assert.equal(known.title, 'Příběh nebyl nalezen.');
  for (const [status, code] of [
    [500, 'somethingNew'],
    [502, 'SERVICE_UNAVAILABLE'],
    [504, 'SERVICE_TIMEOUT'],
    [0, 'NETWORK_ERROR'],
  ]) {
    assert.deepEqual(
      playthrough.describeError(apiError(status, code), playthrough.START_ERRORS),
      playthrough.START_ERRORS.playthroughCreateFailed,
    );
  }
  assert.equal(
    playthrough.describeError(apiError(502, 'x'), playthrough.CONTINUE_ERRORS).title,
    'Chyba při načítání hraní',
  );
  assert.equal(
    playthrough.describeError(apiError(502, 'x'), playthrough.CHOOSE_ERRORS).title,
    'Chyba při ukládání postupu',
  );
  // Passed on from the Story Service when the story changed during the playthrough (Continue A4).
  for (const code of ['storyNotPublished', 'sceneNotFound']) {
    assert.match(playthrough.describeError(apiError(409, code), playthrough.CHOOSE_ERRORS).text, /již nejsou dostupné/);
  }
  const invalid = playthrough.describeError(apiError(400, 'invalidDtoIn'), playthrough.START_ERRORS);
  assert.equal(invalid.text, 'backend: invalidDtoIn');
  assert.equal(invalid.retry, false);
});
