import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { createTestServer } from '../vite.testing.mjs';

// Continue Playthrough FE in a DOM (jsdom): list of playthroughs in progress, resumed scene, decisions, errors A1–A6.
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

const buttons = (label) =>
  [...document.querySelectorAll('button, a')].filter((item) => item.textContent.trim() === label);
const sceneName = () => document.querySelector('section[aria-label^="Scéna"] h2')?.textContent;
const decisionButtons = () => [...document.querySelectorAll('ul[aria-label="Rozhodnutí"] button')];
const apiError = (status, code) =>
  new apiClient.ApiError({ status, code, message: `backend: ${code}`, requestId: 'r-2' });
async function press(element) {
  await act(async () => {
    element.click();
    await wait(10);
  });
}

const scene = (id, name, decisions = [], type = 'regular') => ({
  id,
  name,
  type,
  content: `Text scény ${name}.`,
  decisionList: decisions.map(([decisionId, text]) => ({ id: decisionId, text })),
});
const kitchen = scene('s-kitchen', 'Prohlídka kuchyně', [
  ['d-fridge', 'Zkontrolovat lednici.'],
  ['d-desk', 'Prohlédnout pracovní desku.'],
]);
const fridge = scene('s-fridge', 'Lednice', [['d-back', 'Vrátit se do kavárny.']]);
const ending = scene('s-end', 'Důkaz nalezen', [], 'final');
const run = (state = 'inProgress', currentScene = kitchen) => ({
  playthrough: { id: 'run-1', storyId: 'story-1', storyName: 'Ztracený důkaz', state, currentSceneId: currentScene.id },
  currentScene,
  progress: { visitedSceneCount: 12, totalSceneCount: 25, percent: 48 },
});

test('A1: without playthroughs in progress the list points to the catalog', async () => {
  await mountApp('/my/playthroughs', {
    user: petr,
    api: { ...mockApi, playthroughList: async () => ({ itemList: [] }) },
  });
  await settle(() => /Žádné rozehrané příběhy/.test(text()));
  assert.match(text(), /Nemáte žádné rozehrané příběhy\. Vyberte si příběh z katalogu a začněte hrát\./);
  assert.ok(document.querySelector('a[href="/stories"]'));
});

test('the list shows progress and last played; "Pokračovat" resumes from the saved scene', async () => {
  const now = new Date();
  const lists = [];
  const gets = [];
  const api = {
    ...mockApi,
    playthroughList: async (dtoIn) => {
      lists.push(dtoIn.state);
      return {
        itemList: [
          {
            id: 'run-1',
            storyId: 'story-1',
            storyName: 'Ztracený důkaz',
            state: 'inProgress',
            currentSceneName: 'Prohlídka kuchyně',
            updatedAt: now.toISOString(),
            progressPercent: 48,
          },
          {
            id: 'run-2',
            storyId: 'story-2',
            storyName: 'Tajemství panství',
            state: 'inProgress',
            updatedAt: '2025-01-12T09:14:00Z',
            progressPercent: 20,
          },
        ],
      };
    },
    playthroughGet: async (id) => {
      gets.push(id);
      return run();
    },
    playthroughChooseDecision: async ({ playthroughId, decisionId }) => {
      assert.deepEqual([playthroughId, decisionId], ['run-1', 'd-fridge']);
      return { ...run('inProgress', fridge), progress: { visitedSceneCount: 13, totalSceneCount: 25, percent: 52 } };
    },
  };
  const app = await mountApp('/my/playthroughs', { user: petr, api });
  await settle(() => document.querySelectorAll('article').length === 2);
  assert.deepEqual(lists, ['inProgress']);
  assert.match(text(), /Moje rozehrané příběhy/);
  assert.match(text(), /48 %/);
  // currentSceneName z playthrough/list; hraní bez názvu scény (run-2) řádek vynechá.
  assert.match(text(), /Skončili jste ve scéně: Prohlídka kuchyně/);
  assert.equal(text().match(/Skončili jste ve scéně/g).length, 1);
  assert.match(text(), new RegExp(`Naposledy hráno: ${playthrough.formatLastPlayed(now.toISOString())}`));
  assert.match(text(), /Naposledy hráno: 12\. 1\. 2025/);

  await press(document.querySelector('article a[href="/play/run-1"]'));
  await settle(() => where(app) === '/play/run-1' && decisionButtons().length === 2);
  assert.deepEqual(gets, ['run-1']);
  assert.equal(sceneName(), 'Prohlídka kuchyně');
  assert.equal(document.querySelector('h1').textContent, 'Ztracený důkaz');
  assert.match(text(), /Pokračujete od naposledy uloženého postupu\./);
  assert.match(text(), /Navštíveno scén: 12 z 25/);
  assert.match(text(), /Co uděláte\?/);
  assert.ok(buttons('Uložit a odejít').some((item) => item.getAttribute('href') === '/my/playthroughs'));

  await press(decisionButtons()[0]);
  await settle(() => sceneName() === 'Lednice');
  assert.doesNotMatch(text(), /Pokračujete od naposledy uloženého postupu/, 'only when resumed');
  assert.match(text(), /Navštíveno scén: 13 z 25/);
});

test('after the start the playthrough screen shows the kept scene at once, without the resume note', async () => {
  let gets = 0;
  const api = {
    ...mockApi,
    playthroughGet: async () => {
      gets += 1;
      return run();
    },
  };
  const app = await mountApp('/my/playthroughs', {
    user: petr,
    api: { ...api, playthroughList: async () => ({ itemList: [] }) },
  });
  app.queryClient.setQueryData(playthrough.playthroughKey('run-1'), run());
  await act(async () => {
    app.memory.navigate('/play/run-1');
    await wait(20);
  });
  await settle(() => sceneName() === 'Prohlídka kuchyně');
  assert.doesNotMatch(text(), /Pokračujete od naposledy uloženého postupu/);
  assert.equal(gets, 1, 'cached playthrough is refreshed once');
});

test('a late refresh of a cached playthrough cannot undo a saved choice', async () => {
  const refresh = Promise.withResolvers();
  const key = playthrough.playthroughKey('run-1');
  const api = {
    ...mockApi,
    playthroughList: async () => ({ itemList: [] }),
    playthroughGet: () => refresh.promise,
    playthroughChooseDecision: async () => run('inProgress', fridge),
  };
  const { memory, queryClient } = await mountApp('/my/playthroughs', { user: petr, api });
  queryClient.setQueryData(key, run());
  await act(async () => memory.navigate('/play/run-1'));
  await settle(() => sceneName() === kitchen.name && queryClient.isFetching({ queryKey: key }) === 1);
  await press(decisionButtons()[0]);
  await settle(() => sceneName() === fridge.name);
  await act(async () => refresh.resolve(run()));
  await settle(() => queryClient.isFetching({ queryKey: key }) === 0);
  assert.equal(queryClient.getQueryData(key).currentScene.id, fridge.id);
  assert.equal(sceneName(), fridge.name);
});

test('loading errors use the messages of the BUC (A2, A4, A5)', async () => {
  const cases = [
    ['userNotAuthorized', 403, /Nemáte oprávnění pokračovat v tomto hraní\./, false],
    [
      'storyUnavailable',
      404,
      /V hraní nelze pokračovat, protože příběh nebo uložená scéna již nejsou dostupné\./,
      false,
    ],
    ['playthroughLoadFailed', 500, /Nepodařilo se načíst uložený postup\. Zkuste to prosím znovu\./, true],
  ];
  for (const [code, status, message, retry] of cases) {
    let failing = true;
    const api = {
      ...mockApi,
      playthroughGet: async () => {
        if (failing) throw apiError(status, code);
        return run();
      },
    };
    await mountApp('/play/run-1', { user: petr, api });
    await settle(() => message.test(text()), 4000);
    assert.equal(buttons('Zkusit znovu').length, retry ? 1 : 0, code);
    assert.ok(document.querySelector('a[href="/my/playthroughs"]'), `${code}: back to my playthroughs`);
    if (retry) {
      failing = false;
      await press(buttons('Zkusit znovu')[0]);
      await settle(() => sceneName() === 'Prohlídka kuchyně');
    }
  }
});

test('A6: a decision that was not saved keeps the last scene and can be sent again', async () => {
  let attempts = 0;
  const api = {
    ...mockApi,
    playthroughGet: async () => run(),
    playthroughChooseDecision: async ({ decisionId }) => {
      attempts += 1;
      assert.equal(decisionId, 'd-desk');
      if (attempts === 1) throw apiError(500, 'decisionSaveFailed');
      return run('inProgress', fridge);
    },
  };
  await mountApp('/play/run-1', { user: petr, api });
  await settle(() => decisionButtons().length === 2);
  await press(decisionButtons()[1]);
  await settle(() => /Nepodařilo se uložit váš postup\. Zkuste to prosím znovu\./.test(text()));
  assert.equal(sceneName(), 'Prohlídka kuchyně', 'last saved scene stays');
  await press(buttons('Zkusit znovu')[0]);
  await settle(() => sceneName() === 'Lednice');
  assert.equal(attempts, 2);
});

test('a playthrough changed in another window is loaded again', async () => {
  let gets = 0;
  const api = {
    ...mockApi,
    playthroughGet: async () => {
      gets += 1;
      return gets === 1 ? run() : run('inProgress', fridge);
    },
    playthroughChooseDecision: async () => {
      throw apiError(409, 'playthroughChanged');
    },
  };
  await mountApp('/play/run-1', { user: petr, api });
  await settle(() => decisionButtons().length === 2);
  await press(decisionButtons()[0]);
  await settle(() => sceneName() === 'Lednice');
  assert.match(text(), /Hraní se mezitím změnilo/);
  assert.equal(gets, 2);
});

test('A3: a finished playthrough shows the end and offers a new playthrough', async () => {
  const api = { ...mockApi, playthroughGet: async () => run('finished', ending) };
  await mountApp('/play/run-1', { user: petr, api });
  await settle(() => /Konec příběhu/.test(text()));
  assert.match(text(), /Dohráli jste příběh\./);
  assert.equal(decisionButtons().length, 0);
  assert.equal(buttons('Uložit a odejít').length, 0);
  assert.ok(buttons('Hrát znovu').some((item) => item.getAttribute('href') === '/stories/story-1'));
});

test('a finished playthrough sends the selected stars and handles a previously saved rating', async () => {
  const votes = [];
  const api = {
    ...mockApi,
    storyGet: async () => ({ story: { authorId: 'another-author' } }),
    ratingGetMine: async () => ({ storyId: 'story-1', stars: null }),
    playthroughGet: async () => run('finished', ending),
    ratingCreate: async (vote) => {
      votes.push(vote);
      return {};
    },
  };
  await mountApp('/play/run-1', { user: petr, api });
  await settle(() => buttons('Odeslat hodnocení').length === 1);
  assert.ok(buttons('Odeslat hodnocení')[0].disabled);
  await press(document.querySelector('input[type="radio"][value="4"]'));
  await click('Odeslat hodnocení');
  await settle(() => /Děkujeme za hodnocení/.test(text()));
  assert.deepEqual(votes, [{ playthroughId: 'run-1', stars: 4 }]);

  await mountApp('/play/run-1', {
    user: petr,
    api: {
      ...api,
      ratingCreate: async () => {
        throw apiError(409, 'ratingAlreadyExists');
      },
    },
  });
  await settle(() => buttons('Odeslat hodnocení').length === 1);
  await press(document.querySelector('input[type="radio"][value="5"]'));
  await click('Odeslat hodnocení');
  await settle(() => /Tento příběh jste už ohodnotili/.test(text()));
  assert.equal(buttons('Odeslat hodnocení').length, 0);
});

test('a fresh session looks up the player’s vote before offering the rating form and retries a failed lookup', async () => {
  let attempts = 0;
  const api = {
    ...mockApi,
    storyGet: async () => ({ story: { authorId: 'jan' } }),
    playthroughGet: async () => run('finished', ending),
    ratingGetMine: async (storyId) => {
      attempts++;
      if (attempts === 1) throw apiError(400, 'invalidDtoIn');
      return { storyId, stars: 4 };
    },
  };
  await mountApp('/play/run-1', { user: petr, api });
  await settle(() => /Hodnocení se nepodařilo načíst/.test(text()));
  assert.equal(buttons('Odeslat hodnocení').length, 0);
  await click('Zkusit znovu');
  await settle(() => /Tento příběh jste už ohodnotili/.test(text()));
  assert.equal(buttons('Odeslat hodnocení').length, 0);
  await mountApp('/play/run-1', {
    user: petr,
    api: { ...api, storyGet: async () => ({ story: { authorId: petr.id } }) },
  });
  await settle(() => /Konec příběhu/.test(text()));
  assert.equal(buttons('Odeslat hodnocení').length, 0);
  assert.equal(attempts, 2, 'the author cannot rate their own story');
});

test('formatLastPlayed says today, yesterday or the date', () => {
  const now = new Date(2026, 11, 11, 22, 0);
  assert.equal(playthrough.formatLastPlayed(new Date(2026, 11, 11, 14, 27).toISOString(), now), 'Dnes v 14:27');
  assert.equal(playthrough.formatLastPlayed(new Date(2026, 11, 10, 21, 3).toISOString(), now), 'Včera v 21:03');
  assert.equal(playthrough.formatLastPlayed(new Date(2025, 0, 12, 10, 14).toISOString(), now), '12. 1. 2025 v 10:14');
  assert.equal(playthrough.formatLastPlayed('nonsense', now), '');
});
