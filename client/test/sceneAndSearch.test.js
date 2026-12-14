import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';

// Scene form and story search components in a DOM (jsdom), against the mock API.
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
for (const key of ['window', 'document', 'HTMLElement', 'Node', 'Element', 'getComputedStyle', 'requestAnimationFrame',
  'cancelAnimationFrame', 'MutationObserver', 'KeyboardEvent', 'MouseEvent', 'Event', 'DocumentFragment']) {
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
let components;
let StoryEditor;
let ApiError;
let mockApi;
const mounted = [];
const queryClients = [];

const petr = { id: '100000000000000000002', name: 'Petr', email: 'petr@example.com', profileList: ['Users'] };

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
  components = await load('/src/components/index.js');
  ({ default: StoryEditor } = await load('/src/routes/StoryEditor.jsx'));
  ({ ApiError } = await load('/src/api/apiClient.js'));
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
  // Cached queries keep timers running; clear them so the test process can exit.
  for (const queryClient of queryClients) queryClient.clear();
  await vite.close();
  dom.window.close();
});

const h = (...args) => React.createElement(...args);
const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
const text = () => document.body.textContent;
const button = (label) => [...document.querySelectorAll('button, [role="menuitem"]')]
  .find((item) => item.textContent.trim() === label || item.getAttribute('aria-label') === label);
async function click(label) {
  const target = button(label);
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

// Mounts children inside the app providers. `user`: preset signed-in user (null = signed out);
// leave it undefined to let getMe from `api` decide.
async function mount(children, { user, api = mockApi } = {}) {
  await unmountAll();
  document.body.innerHTML = '<div id="root"></div>';
  const queryClient = ui.createQueryClient();
  queryClients.push(queryClient);
  if (user !== undefined) queryClient.setQueryData(['auth', 'me'], user);
  const root = createRoot(document.getElementById('root'));
  mounted.push(root);
  await act(async () => {
    root.render(h(ui.AppProviders, { queryClient, api: { api, mock: false, setMock: null, canSwitchSource: false } }, children));
    await wait(10);
  });
  return root;
}

const inputByLabel = (label) => {
  const found = [...document.querySelectorAll('label')].find((item) => item.textContent.replace(/\s*\*$/, '').trim() === label);
  assert.ok(found, `label "${label}" not found in: ${text()}`);
  return document.getElementById(found.getAttribute('for'));
};
async function type(label, value) {
  const input = inputByLabel(label);
  const proto = input.tagName === 'TEXTAREA' ? dom.window.HTMLTextAreaElement.prototype : dom.window.HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(input, value);
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    await wait(5);
  });
}
const withRouter = (child) => h(router.MemoryRouter, null, child);

// A draft owned by the mock user (Petr), so that its scenes can be edited.
async function draftWithScenes() {
  const { story } = await mockApi.storyCreate({ name: 'Koncept pro test', description: 'Popis', genre: 'Detektivka' });
  const { scene: first } = await mockApi.sceneCreate({ storyId: story.id, name: 'Začátek', content: 'Text začátku', type: 'initial' });
  const { scene: second } = await mockApi.sceneCreate({ storyId: story.id, name: 'Další', content: 'Text další', type: 'regular' });
  return { story, first, second };
}

function editorAt(storyId, sceneId) {
  const path = `/editor/${storyId}${sceneId ? `?scene=${sceneId}` : ''}`;
  return h(router.MemoryRouter, { initialEntries: [path] },
    h(router.Routes, null, h(router.Route, { path: '/editor/:storyId', element: h(StoryEditor) })));
}

test('scene deletion requires confirmation, removes incoming decisions and selects the initial scene', async () => {
  const { story, first, second } = await draftWithScenes();
  await mockApi.decisionCreate({ sceneId: first.id, targetSceneId: second.id, text: 'Pokračovat dál' });
  await mount(editorAt(story.id, second.id), { user: petr });
  await settle(() => Boolean(button('Smazat scénu')));
  await click('Smazat scénu');
  await settle(() => Boolean(button('Smazat scénu i volby')));
  assert.match(text(), /Začátek → Pokračovat dál/);
  await click('Zrušit');
  await settle(() => !document.querySelector('[role="dialog"]'));
  assert.equal((await mockApi.storyGet(story.id)).sceneList.length, 2);

  await click('Smazat scénu');
  await settle(() => Boolean(button('Smazat scénu i volby')));
  await click('Smazat scénu i volby');
  await settle(() => /Úvodní scénu nelze smazat/.test(text()));
  const refreshed = await mockApi.storyGet(story.id);
  assert.deepEqual(refreshed.sceneList.map(({ id }) => id), [first.id]);
  assert.deepEqual(refreshed.sceneList[0].decisions, []);
  assert.equal(button('Smazat scénu'), undefined);
});

test('publishing shows links to invalid scenes and locks the editor after a successful retry', async () => {
  const { story, first, second } = await draftWithScenes();
  await mount(editorAt(story.id, first.id), { user: petr });
  await settle(() => Boolean(button('Publikovat příběh')));
  await click('Publikovat příběh');
  await settle(() => Boolean(button('Publikovat')));
  await click('Publikovat');
  await settle(() => /Přidejte alespoň jednu koncovou scénu/.test(text()));
  await click(second.name);
  await settle(() => document.querySelector('section[aria-label="Scéna Další"]'));
  assert.equal((await mockApi.storyGet(story.id)).story.state, 'draft');

  await act(async () => {
    await mockApi.sceneUpdate({ id: second.id, name: second.name, content: second.content, type: 'final' });
    await mockApi.decisionCreate({ sceneId: first.id, targetSceneId: second.id, text: 'Přejít na konec' });
  });
  await click('Publikovat příběh');
  await settle(() => Boolean(button('Publikovat')));
  await click('Publikovat');
  await settle(() => /Příběh je publikovaný/.test(text()));
  assert.equal(button('Publikovat příběh'), undefined);
  assert.equal(button('Upravit scénu'), undefined);
  assert.equal(button('Smazat scénu'), undefined);
  assert.equal((await mockApi.storyGet(story.id)).story.state, 'published');
});

test('scene form: saving is possible only after a change, then it calls scene/update and reports the saved scene', async () => {
  const { second } = await draftWithScenes();
  const calls = [];
  const api = { ...mockApi, sceneUpdate: (input) => { calls.push(input); return mockApi.sceneUpdate(input); } };
  const saved = [];
  await mount(h(components.SceneForm, { scene: second, onSaved: (scene) => saved.push(scene) }), { user: petr, api });

  assert.equal(inputByLabel('Název scény').value, 'Další');
  assert.equal(inputByLabel('Text scény').value, 'Text další');
  assert.equal(button('Uložit scénu').disabled, true);

  await type('Název scény', '  Nový název  ');
  assert.equal(button('Uložit scénu').disabled, false);
  await click('Uložit scénu');
  await settle(() => saved.length === 1);

  assert.deepEqual(calls, [{ id: second.id, name: 'Nový název', content: 'Text další', type: 'regular' }]);
  assert.equal(saved[0].name, 'Nový název');
  assert.match(text(), /Scéna byla uložena\./);
});

test('scene form: invalid input is shown at the fields and nothing is sent', async () => {
  const { second } = await draftWithScenes();
  let sent = 0;
  const api = { ...mockApi, sceneUpdate: () => { sent += 1; } };
  await mount(h(components.SceneForm, { scene: second }), { user: petr, api });

  await type('Název scény', '   ');
  await type('Text scény', 'x'.repeat(10001));
  await click('Uložit scénu');
  assert.match(text(), /Zadejte název scény\./);
  assert.match(text(), /Text může mít nejvýše 10000 znaků\./);
  assert.equal(sent, 0);

  await type('Název scény', 'Opraveno');
  assert.doesNotMatch(text(), /Zadejte název scény\./);
});

test('scene form: backend conflicts show the backend message at the type field, other errors in a box', async () => {
  const { first, second } = await draftWithScenes();
  await mount(h(components.SceneForm, { scene: second }), { user: petr });

  // Pick "Úvodní" in the type select: the draft already has an initial scene.
  await act(async () => {
    document.querySelector('[role="combobox"]').dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true }));
    await wait(20);
  });
  const option = [...document.querySelectorAll('[role="option"]')].find((item) => item.textContent === 'Úvodní');
  await act(async () => { option.click(); await wait(20); });
  await click('Uložit scénu');
  await settle(() => /již obsahuje úvodní scénu/.test(text()));
  assert.equal(document.querySelector('[role="alert"]'), null);

  const failing = { ...mockApi, sceneUpdate: () => Promise.reject(new ApiError({ status: 409, code: 'storyNotEditable', message: 'Scény publikovaného příběhu nelze upravovat.' })) };
  await mount(h(components.SceneForm, { scene: first }), { user: petr, api: failing });
  await type('Název scény', 'Jiný název');
  await click('Uložit scénu');
  await settle(() => document.querySelector('[role="alert"]') !== null);
  assert.match(document.querySelector('[role="alert"]').textContent, /Scény publikovaného příběhu nelze upravovat\./);
});

test('scene form without a scene creates a new one in the given story', async () => {
  const { story } = await draftWithScenes();
  const saved = [];
  await mount(h(components.SceneForm, { scene: { storyId: story.id }, onSaved: (scene) => saved.push(scene) }), { user: petr });
  assert.equal(button('Vytvořit scénu') !== undefined, true);
  await type('Název scény', 'Konec');
  await type('Text scény', 'Pohádky je konec.');
  await click('Vytvořit scénu');
  await settle(() => saved.length === 1);
  assert.equal(saved[0].storyId, story.id);
  assert.equal(saved[0].type, 'regular');
  assert.equal(inputByLabel('Název scény').value, '');
});

test('search bar reports the trimmed query after a pause, on Enter and when cleared, never twice in a row', async () => {
  const queries = [];
  await mount(h(components.StorySearchBar, { onSearch: (query) => queries.push(query), delay: 200 }));

  await type('Hledat příběh podle názvu', ' kavárn ');
  assert.deepEqual(queries, []);
  await settle(() => queries.length === 1);
  assert.deepEqual(queries, ['kavárn']);

  // The same text again is not reported; wait for a whole pause to be sure.
  await type('Hledat příběh podle názvu', 'kavárn');
  await act(async () => wait(300));
  assert.deepEqual(queries, ['kavárn']);

  const form = document.querySelector('form[role="search"]');
  await type('Hledat příběh podle názvu', 'důkaz');
  await act(async () => { form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); await wait(5); });
  assert.deepEqual(queries, ['kavárn', 'důkaz']);

  await click('Vymazat hledání');
  assert.deepEqual(queries, ['kavárn', 'důkaz', '']);
  await act(async () => wait(300));
  assert.deepEqual(queries, ['kavárn', 'důkaz', '']);
  assert.equal(inputByLabel('Hledat příběh podle názvu').value, '');
  assert.equal(inputByLabel('Hledat příběh podle názvu').maxLength, 120);
});

test('search bar follows a query changed by the screen without reporting it', async () => {
  const queries = [];
  const bar = (value) => h(components.StorySearchBar, { value, onSearch: (query) => queries.push(query), delay: 20 });
  const root = await mount(bar('první'));
  await act(async () => { root.render(h(ui.AppProviders, { queryClient: queryClients.at(-1), api: { api: mockApi, mock: false, setMock: null, canSwitchSource: false } }, bar('druhý'))); await wait(60); });
  assert.equal(inputByLabel('Hledat příběh podle názvu').value, 'druhý');
  assert.deepEqual(queries, []);
});

test('scene form in readOnly mode shows the scene without buttons and does not accept changes', async () => {
  const { second } = await draftWithScenes();
  await mount(h(components.SceneForm, { scene: second, readOnly: true }), { user: petr });
  assert.equal(inputByLabel('Název scény').value, 'Další');
  assert.equal(inputByLabel('Název scény').disabled, true);
  assert.equal(button('Uložit scénu'), undefined);
  assert.match(text(), /Scény publikovaného příběhu nelze upravovat\./);
});

const stories = [
  { id: '6720a1f0c2b5a1d3e4f50001', name: 'Ztracený důkaz', description: 'Detektivka v kavárně.', genre: 'Detektivka', state: 'published', averageRating: 4.5, ratingCount: 2 },
  { id: '6720a1f0c2b5a1d3e4f50002', name: 'Nový příběh', description: '', genre: 'Fantasy', state: 'draft', averageRating: null, ratingCount: 0 },
];

test('story list in the catalog variant shows cards with rating that link to the story detail', async () => {
  await mount(withRouter(h(components.StoryList, { storyList: stories })));
  const links = [...document.querySelectorAll('ul > li a')];
  assert.deepEqual(links.map((link) => link.getAttribute('href')), ['/stories/6720a1f0c2b5a1d3e4f50001', '/stories/6720a1f0c2b5a1d3e4f50002']);
  assert.match(text(), /Ztracený důkaz/);
  assert.match(text(), /4,5/);
  assert.match(text(), /\(2 hodnocení\)/);
  assert.match(text(), /Zatím bez hodnocení/);
  assert.match(text(), /Příběh nemá popis\./);
  assert.doesNotMatch(text(), /Koncept/);
});

test('story list in the mine variant shows the state and a link to the editor, and an empty list shows the message', async () => {
  await mount(withRouter(h(components.StoryList, { storyList: stories, variant: 'mine' })));
  assert.match(text(), /Koncept/);
  assert.match(text(), /Publikovaný/);
  assert.doesNotMatch(text(), /hodnocení/);
  const editors = [...document.querySelectorAll('a')].map((link) => link.getAttribute('href'));
  assert.deepEqual(editors, ['/editor/6720a1f0c2b5a1d3e4f50001', '/editor/6720a1f0c2b5a1d3e4f50002']);
  assert.match(text(), /Otevřít v editoru/);
  assert.match(text(), /Upravit v editoru/);

  await mount(withRouter(h(components.StoryList, { storyList: [], emptyText: 'Nic tu není.' })));
  assert.match(text(), /Nic tu není\./);
});

test('search bar: clearing right after Enter is not followed by the old text from a pending pause', async () => {
  const queries = [];
  await mount(h(components.StorySearchBar, { onSearch: (query) => queries.push(query), delay: 12 }));
  await type('Hledat příběh podle názvu', 'důkaz');
  const form = document.querySelector('form[role="search"]');
  await act(async () => { form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); await wait(1); });
  await click('Vymazat hledání');
  await act(async () => wait(60));
  assert.deepEqual(queries, ['důkaz', '']);
  assert.equal(inputByLabel('Hledat příběh podle názvu').value, '');
});
