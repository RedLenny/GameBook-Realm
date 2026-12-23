import assert from 'node:assert/strict';
import { after, afterEach, before, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { createTestServer } from '../vite.testing.mjs';

// Scene form and story search components in a DOM (jsdom), against the mock API.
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
let components;
let StoryEditor;
let ApiError;
let updateDraft;
let mockApi;
const mounted = [];
const queryClients = [];

const petr = { id: '100000000000000000002', name: 'Petr', email: 'petr@example.com', profileList: ['Users'] };

before(async () => {
  vite = await createTestServer();
  const load = (path) => vite.ssrLoadModule(path);
  ({ default: React, act } = await import('react'));
  ({ createRoot } = await import('react-dom/client'));
  router = await import('react-router-dom');
  ui = await load('/src/uve/AppProviders.jsx');
  components = await load('/src/components/index.js');
  ({ default: StoryEditor } = await load('/src/routes/StoryEditor.jsx'));
  ({ ApiError } = await load('/src/api/apiClient.js'));
  ({ updateDraft } = await load('/src/components/authoring.js'));
  mockApi = await load('/src/api/mockApi.js');
});

async function unmountAll() {
  while (mounted.length) {
    const root = mounted.pop();
    await act(async () => root.unmount());
  }
}

afterEach(async () => {
  await unmountAll();
  while (queryClients.length) queryClients.pop().clear();
});

after(async () => {
  await vite.close();
  dom.window.close();
});

const h = (...args) => React.createElement(...args);
const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
const text = () => document.body.textContent;
const button = (label) =>
  [...document.querySelectorAll('button, [role="menuitem"]')].find(
    (item) => item.textContent.trim() === label || item.getAttribute('aria-label') === label,
  );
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
    root.render(
      h(ui.AppProviders, { queryClient, api: { api, mock: false, setMock: null, canSwitchSource: false } }, children),
    );
    await wait(10);
  });
  return root;
}

const inputByLabel = (label) => {
  const found = [...document.querySelectorAll('label')].find(
    (item) => item.textContent.replace(/\s*\*$/, '').trim() === label,
  );
  assert.ok(found, `label "${label}" not found in: ${text()}`);
  return document.getElementById(found.getAttribute('for'));
};
async function type(label, value) {
  const input = inputByLabel(label);
  const proto =
    input.tagName === 'TEXTAREA' ? dom.window.HTMLTextAreaElement.prototype : dom.window.HTMLInputElement.prototype;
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
  const { scene: first } = await mockApi.sceneCreate({
    storyId: story.id,
    name: 'Začátek',
    content: 'Text začátku',
    type: 'initial',
  });
  const { scene: second } = await mockApi.sceneCreate({
    storyId: story.id,
    name: 'Další',
    content: 'Text další',
    type: 'regular',
  });
  return { story, first, second };
}

function editorAt(storyId, sceneId) {
  const path = `/editor/${storyId}${sceneId ? `?scene=${sceneId}` : ''}`;
  return h(
    router.MemoryRouter,
    { initialEntries: [path] },
    h(router.Routes, null, h(router.Route, { path: '/editor/:storyId', element: h(StoryEditor) })),
  );
}

async function openSelect() {
  await act(async () => {
    const select = document.querySelector('[role="dialog"] [role="combobox"]');
    select.dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true }));
    await wait(20);
  });
  return [...document.querySelectorAll('[role="option"]')];
}

test('Add Scene starts an empty draft, selects the new scene and keeps the existing initial scene unique', async () => {
  const { story } = await mockApi.storyCreate({ name: 'Začínáme' });
  const calls = [];
  const api = {
    ...mockApi,
    sceneCreate: async (input) => {
      calls.push(input);
      if (calls.length === 1) throw new ApiError({ status: 500, code: 'sceneCreateFailed', message: 'Chyba uložení.' });
      return mockApi.sceneCreate(input);
    },
  };
  await mount(editorAt(story.id), { user: petr, api });
  await settle(() => Boolean(button('Přidat scénu')));
  await click('Přidat scénu');
  await click('Zrušit');
  assert.equal(document.querySelector('[role="dialog"]'), null);
  await click('Přidat scénu');
  await click('Vytvořit scénu');
  assert.match(text(), /Zadejte název scény/);
  assert.match(text(), /Zadejte text scény/);
  assert.equal(calls.length, 0);
  await type('Název scény', ' První ');
  await type('Text scény', 'První text.');
  await click('Vytvořit scénu');
  await settle(() => /Chyba uložení/.test(text()));
  assert.equal(inputByLabel('Text scény').value, 'První text.');
  await click('Vytvořit scénu');
  await settle(() => document.querySelector('section[aria-label="Scéna První"]'));
  assert.equal(calls[1].type, 'initial');
  assert.equal(calls[1].storyId, story.id);
  assert.equal(button('Přidat rozhodnutí'), undefined);
  await click('Přidat scénu');
  const options = await openSelect();
  assert.equal(options.find((item) => item.textContent === 'Úvodní').getAttribute('aria-disabled'), 'true');
  await act(async () => {
    options.find((item) => item.textContent === 'Koncová').click();
    await wait(20);
  });
  await type('Název scény', 'Poslední');
  await type('Text scény', 'Konec.');
  await click('Vytvořit scénu');
  await settle(() => document.querySelector('section[aria-label="Scéna Poslední"]'));
  const saved = await act(() => api.storyGet(story.id));
  assert.deepEqual(
    saved.sceneList.map((item) => item.type),
    ['initial', 'final'],
  );
  assert.equal(button('Přidat rozhodnutí'), undefined);
  assert.equal(document.querySelectorAll('[aria-label="Graf příběhu"] button[aria-pressed]').length, 2);
});

test('Add Decision validates both fields, excludes the source, retries, updates the graph and follows a target', async () => {
  const { story, first, second } = await draftWithScenes();
  const calls = [];
  const api = {
    ...mockApi,
    decisionCreate: async (input) => {
      calls.push(input);
      if (calls.length === 1)
        throw new ApiError({ status: 500, code: 'decisionCreateFailed', message: 'Zkuste znovu.' });
      return mockApi.decisionCreate(input);
    },
  };
  await mount(editorAt(story.id, first.id), { user: petr, api });
  await settle(() => Boolean(button('Přidat rozhodnutí')));
  await click('Přidat rozhodnutí');
  await type('Text volby', 'Zahodit');
  await click('Zrušit');
  await click('Přidat rozhodnutí');
  assert.equal(inputByLabel('Text volby').value, '');
  await type('Text volby', '   ');
  await click('Uložit rozhodnutí');
  assert.match(text(), /Zadejte text volby/);
  assert.match(text(), /Vyberte cílovou scénu/);
  const options = await openSelect();
  assert.deepEqual(
    options.map((item) => item.textContent),
    [second.name],
  );
  await act(async () => {
    options[0].click();
    await wait(20);
  });
  await type('Text volby', 'x'.repeat(256));
  await click('Uložit rozhodnutí');
  assert.match(text(), /nejvýše 255 znaků/);
  assert.equal(calls.length, 0);
  await type('Text volby', '  Jít dál ');
  await click('Uložit rozhodnutí');
  await settle(() => /Zkuste znovu/.test(text()));
  assert.equal(inputByLabel('Text volby').value, '  Jít dál ');
  await click('Uložit rozhodnutí');
  // The dialog and the updated query are rendered independently.
  await settle(
    () =>
      !document.querySelector('[role="dialog"]') &&
      document.querySelector('[aria-label="Rozhodnutí scény"]')?.textContent.includes('Jít dál'),
  );
  assert.deepEqual(calls[1], { sceneId: first.id, text: 'Jít dál', targetSceneId: second.id });
  assert.match(document.querySelector('[aria-label="Rozhodnutí scény"]').textContent, /Jít dál → Další/);
  const graph = document.querySelector('[aria-label="Graf příběhu"]');
  assert.equal(graph.querySelectorAll('polyline').length, 1);
  assert.match(graph.textContent, /Jít dál/);
  await click('Zobrazit scénu Běžná Další');
  await settle(() => document.querySelector('section[aria-label="Scéna Další"]'));
  assert.equal(button('Zobrazit scénu Běžná Další').getAttribute('aria-pressed'), 'true');
});

test('Add Decision offers to turn an ending into a regular scene and keeps it when the change fails', async () => {
  const { story, first, second } = await draftWithScenes();
  await mockApi.sceneUpdate({ ...second, type: 'final' });
  const calls = [];
  const api = {
    ...mockApi,
    sceneUpdate: async (input) => {
      calls.push(input);
      if (calls.length === 1) throw new ApiError({ status: 500, code: 'sceneUpdateFailed', message: 'Zkuste znovu.' });
      return mockApi.sceneUpdate(input);
    },
  };
  await mount(editorAt(story.id, second.id), { user: petr, api });
  await settle(() => Boolean(button('Změnit na běžnou scénu')));
  assert.match(text(), /Z koncové scény nelze přidat rozhodnutí\. Změňte typ scény na běžnou\./);
  assert.equal(button('Přidat rozhodnutí'), undefined);

  await click('Změnit na běžnou scénu');
  await settle(() => /Zkuste znovu/.test(text()));
  assert.equal(button('Přidat rozhodnutí'), undefined);

  await click('Změnit na běžnou scénu');
  await settle(() => Boolean(button('Přidat rozhodnutí')));
  assert.deepEqual(calls[1], { id: second.id, name: second.name, content: second.content, type: 'regular' });
  assert.equal(button('Změnit na běžnou scénu'), undefined);
  assert.ok(document.activeElement === button('Přidat rozhodnutí'), 'the focus moves to the new button');

  await click('Přidat rozhodnutí');
  const options = await openSelect();
  assert.deepEqual(
    options.map((item) => item.textContent),
    [first.name],
  );
});

test('read-only moderation shows the graph, including cycles and parallel choices, without author controls', async () => {
  const { story, first, second } = await draftWithScenes();
  const data = await mockApi.storyGet(story.id);
  data.sceneList[0].decisions = ['a', 'b'].map((id) => ({ id, text: id, targetSceneId: second.id }));
  data.sceneList[1].decisions = [{ id: 'c', text: 'Zpět', targetSceneId: first.id }];
  const moderator = { id: 'moderator', name: 'Hana', profileList: ['Users', 'Authorities'] };
  await mount(editorAt(story.id), { user: moderator, api: { ...mockApi, storyGet: async () => data } });
  await settle(() => document.querySelector('[aria-label="Graf příběhu"]'));
  assert.equal(document.querySelectorAll('[aria-label="Graf příběhu"] polyline').length, 3);
  for (const action of [
    'Přidat scénu',
    'Přidat rozhodnutí',
    'Změnit na běžnou scénu',
    'Upravit příběh',
    'Upravit scénu',
    'Smazat scénu',
    'Publikovat příběh',
  ]) {
    assert.equal(button(action), undefined);
  }
});

test('a linked scene is protected until the author follows the link and removes the decision', async () => {
  const { story, first, second } = await draftWithScenes();
  await mockApi.decisionCreate({ sceneId: first.id, targetSceneId: second.id, text: 'Pokračovat dál' });
  await mount(editorAt(story.id, second.id), { user: petr });
  await settle(() => Boolean(button('Smazat scénu')));
  assert.ok(button('Smazat scénu').disabled);
  await click('Příchozí volby (1)');
  await click('Začátek → Pokračovat dál');
  await settle(() => Boolean(button('Upravit rozhodnutí „Pokračovat dál“')));
  await click('Upravit rozhodnutí „Pokračovat dál“');
  await settle(() => Boolean(inputByLabel('Text volby')));
  assert.equal(inputByLabel('Text volby').value, 'Pokračovat dál');
  await click('Zrušit');
  await settle(() => !document.querySelector('[role="dialog"]'));
  await click('Odstranit volbu');
  await settle(() => Boolean(button('Odstranit')));
  await click('Zrušit');
  await settle(() => !document.querySelector('[role="dialog"]'));
  assert.equal((await act(() => mockApi.storyGet(story.id))).sceneList[0].decisions.length, 1);
  await click('Odstranit volbu');
  await settle(() => Boolean(button('Odstranit')));
  await click('Odstranit');
  await settle(() => !button('Odstranit volbu'));
  await click('Zobrazit scénu Běžná Další');
  await settle(() => Boolean(button('Smazat scénu')));
  await click('Smazat scénu');
  await settle(() => Boolean(button('Smazat')));
  await click('Zrušit');
  await settle(() => !document.querySelector('[role="dialog"]'));
  assert.equal((await act(() => mockApi.storyGet(story.id))).sceneList.length, 2);
  await click('Smazat scénu');
  await settle(() => Boolean(button('Smazat')));
  await click('Smazat');
  await settle(() => /Úvodní scénu nelze smazat/.test(text()));
  const refreshed = await act(() => mockApi.storyGet(story.id));
  assert.deepEqual(
    refreshed.sceneList.map(({ id }) => id),
    [first.id],
  );
  assert.deepEqual(refreshed.sceneList[0].decisions, []);
  assert.ok(button('Smazat scénu').disabled);
});

test('a disconnected ending is called out before publication, and cancelling leaves the draft editable', async () => {
  const { story, first, second } = await draftWithScenes();
  await mockApi.sceneUpdate({ ...second, type: 'final' });
  await mockApi.decisionCreate({ sceneId: first.id, targetSceneId: second.id, text: 'Pokračovat' });
  await mockApi.sceneCreate({ storyId: story.id, name: 'Skrytý konec', content: 'Konec', type: 'final' });
  await mount(editorAt(story.id, first.id), { user: petr });
  await settle(() => Boolean(button('Publikovat příběh')));
  await click('Publikovat příběh');
  await settle(() => Boolean(button('Publikovat')));
  assert.match(document.querySelector('[role="dialog"]').textContent, /nelze dostat.*Skrytý konec/);
  await click('Zrušit');
  await settle(() => !document.querySelector('[role="dialog"]'));
  assert.ok(button('Přidat rozhodnutí'));
  assert.equal((await act(() => mockApi.storyGet(story.id))).story.state, 'draft');
});

test('a scene deleted in another window disappears from the editor after a stale delete', async () => {
  const { story, second } = await draftWithScenes();
  await mount(editorAt(story.id, second.id), { user: petr });
  await settle(() => Boolean(button('Smazat scénu')));
  await act(() => mockApi.sceneDelete({ id: second.id }));
  await click('Smazat scénu');
  await settle(() => Boolean(button('Smazat')));
  await click('Smazat');
  await settle(() => /Úvodní scénu nelze smazat/.test(text()));
  assert.match(text(), /Vybraná scéna nebyla nalezena/);
  assert.equal(button('Zobrazit scénu Běžná Další'), undefined);
});

test('publishing shows links to invalid scenes and locks the editor after a successful retry', async () => {
  const { story, first, second } = await draftWithScenes();
  await mount(editorAt(story.id, first.id), { user: petr });
  await settle(() => Boolean(button('Publikovat příběh')));
  await act(() =>
    mockApi.sceneUpdate({ id: second.id, name: 'Jiná scéna', content: second.content, type: second.type }),
  );
  await click('Publikovat příběh');
  await settle(() => Boolean(button('Publikovat')));
  await click('Publikovat');
  await settle(() => /Přidejte alespoň jednu koncovou scénu/.test(text()));
  await settle(() => Boolean(button('Jiná scéna')));
  const issues = [...document.querySelectorAll('[role="alert"]')].find((item) =>
    /nelze publikovat/.test(item.textContent),
  );
  assert.equal(
    issues.nextElementSibling.getAttribute('aria-label'),
    'Graf příběhu',
    'issues are right above the graph',
  );
  assert.ok(document.activeElement === issues, 'the focus moves to the issues');
  await click('Jiná scéna');
  await settle(() => document.querySelector('section[aria-label="Scéna Jiná scéna"]'));
  assert.equal((await act(() => mockApi.storyGet(story.id))).story.state, 'draft');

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
  assert.equal((await act(() => mockApi.storyGet(story.id))).story.state, 'published');
});

test('scene form: saving is possible only after a change, then it calls scene/update and reports the saved scene', async () => {
  const { second } = await draftWithScenes();
  const calls = [];
  const api = {
    ...mockApi,
    sceneUpdate: (input) => {
      calls.push(input);
      return mockApi.sceneUpdate(input);
    },
  };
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

test('scene form: a background refresh does not replace an edit or silently rebase a conflicting field', async () => {
  const { story, second } = await draftWithScenes();
  await mount(editorAt(story.id, second.id), { user: petr });
  await settle(() => button('Upravit scénu'));
  await click('Upravit scénu');
  await type('Text scény', 'Rozepsaný text.');
  await mockApi.sceneUpdate({ ...second, content: 'Uloženo v jiné kartě.' });
  await act(async () => {
    await queryClients.at(-1).invalidateQueries({ queryKey: ['story', story.id] });
    await wait(20);
  });
  assert.equal(inputByLabel('Text scény').value, 'Rozepsaný text.');
  await click('Uložit scénu');
  await settle(() => button('Zahodit změny a načíst scénu'));
  assert.match(text(), /Scéna se mezitím změnila/);
  assert.equal(inputByLabel('Text scény').value, 'Rozepsaný text.');
  await click('Zahodit změny a načíst scénu');
  await settle(() => button('Upravit scénu') && text().includes('Uloženo v jiné kartě.'));
});

test('scene update retries a disjoint edit only once and uses the latest version on that retry', async () => {
  const { second } = await draftWithScenes();
  const versions = [];
  const api = {
    ...mockApi,
    sceneUpdate: async (input, options) => {
      versions.push(options.expectedUpdatedAt);
      if (versions.length <= 2) await mockApi.sceneUpdate({ ...second, content: 'Verze ' + versions.length });
      return mockApi.sceneUpdate(input, options);
    },
  };
  await assert.rejects(updateDraft(api, { scene: second }, { name: 'Změna názvu' }), { code: 'sceneChanged' });
  assert.equal(versions.length, 2);
  assert.equal(versions[0], second.updatedAt);
  assert.ok(versions[1] > versions[0]);
  const { sceneList } = await mockApi.storyGet(second.storyId);
  const latest = sceneList.find((item) => item.id === second.id);
  assert.equal(latest.content, 'Verze 2');
  assert.equal(latest.name, second.name);
});

test('a lost scene reply is confirmed only when all edited fields match, without a second write', async () => {
  const { second } = await draftWithScenes();
  const lost = new ApiError({ status: 0, code: 'UNAVAILABLE', message: 'Backend není dostupný' });
  const changes = { name: 'Nový název', content: 'Nový text.' };
  let writes = 0;
  const api = {
    ...mockApi,
    sceneUpdate: async () => {
      writes++;
      throw lost;
    },
  };
  await mockApi.sceneUpdate({ ...second, name: changes.name });
  await assert.rejects(updateDraft(api, { scene: second }, changes), lost);
  await assert.rejects(
    updateDraft({ ...api, storyGet: async () => Promise.reject(lost) }, { scene: second }, changes),
    lost,
  );
  const { scene: saved } = await mockApi.sceneUpdate({ ...second, ...changes });
  const { scene } = await updateDraft(api, { scene: second }, changes);
  assert.deepEqual(scene, saved);
  assert.equal(writes, 3);
});

test('a story or decision edit recovers its saved fields after a lost reply', async () => {
  const { first, second } = await draftWithScenes();
  const { scene } = await mockApi.decisionCreate({ sceneId: first.id, targetSceneId: second.id, text: 'Dále' });
  const { story } = await mockApi.storyGet(scene.storyId);
  const decision = scene.decisions[0];
  const writes = [];
  const loseReply = (command) => async (input, options) => {
    writes.push([command, options.expectedUpdatedAt]);
    await mockApi[command](input, options);
    throw new ApiError({ status: 0, code: 'NETWORK_ERROR', message: 'Backend není dostupný' });
  };
  const api = { ...mockApi, storyUpdate: loseReply('storyUpdate'), decisionUpdate: loseReply('decisionUpdate') };
  const header = await updateDraft(api, { story }, { description: 'Nový popis.' });
  const choice = await updateDraft(api, { scene, decision }, { text: 'Odejít' });
  assert.equal(header.story.description, 'Nový popis.');
  assert.equal(choice.scene.decisions[0].text, 'Odejít');
  assert.equal(choice.scene.decisions[0].targetSceneId, second.id);
  assert.deepEqual(writes, [
    ['storyUpdate', story.updatedAt],
    ['decisionUpdate', scene.updatedAt],
  ]);
});

test('scene form: invalid input is shown at the fields and nothing is sent', async () => {
  const { second } = await draftWithScenes();
  let sent = 0;
  const api = {
    ...mockApi,
    sceneUpdate: () => {
      sent += 1;
    },
  };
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
    document
      .querySelector('[role="combobox"]')
      .dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true }));
    await wait(20);
  });
  const option = [...document.querySelectorAll('[role="option"]')].find((item) => item.textContent === 'Úvodní');
  await act(async () => {
    option.click();
    await wait(20);
  });
  await click('Uložit scénu');
  await settle(() => /již obsahuje úvodní scénu/.test(text()));
  assert.equal(document.querySelector('[role="alert"]'), null);

  const failing = {
    ...mockApi,
    sceneUpdate: () =>
      Promise.reject(
        new ApiError({
          status: 409,
          code: 'storyNotEditable',
          message: 'Scény publikovaného příběhu nelze upravovat.',
        }),
      ),
  };
  await mount(h(components.SceneForm, { scene: first }), { user: petr, api: failing });
  await type('Název scény', 'Jiný název');
  await click('Uložit scénu');
  await settle(() => document.querySelector('[role="alert"]') !== null);
  assert.match(document.querySelector('[role="alert"]').textContent, /Scény publikovaného příběhu nelze upravovat\./);
});

test('scene form without a scene creates a new one in the given story', async () => {
  const { story } = await draftWithScenes();
  const saved = [];
  await mount(h(components.SceneForm, { scene: { storyId: story.id }, onSaved: (scene) => saved.push(scene) }), {
    user: petr,
  });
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
  await act(async () => {
    form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    await wait(5);
  });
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
  await act(async () => {
    root.render(
      h(
        ui.AppProviders,
        { queryClient: queryClients.at(-1), api: { api: mockApi, mock: false, setMock: null, canSwitchSource: false } },
        bar('druhý'),
      ),
    );
    await wait(60);
  });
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
  {
    id: '6720a1f0c2b5a1d3e4f50001',
    name: 'Ztracený důkaz',
    description: 'Detektivka v kavárně.',
    genre: 'Detektivka',
    state: 'published',
    averageRating: 4.5,
    ratingCount: 2,
  },
  {
    id: '6720a1f0c2b5a1d3e4f50002',
    name: 'Nový příběh',
    description: '',
    genre: 'Fantasy',
    state: 'draft',
    averageRating: null,
    ratingCount: 0,
  },
];

test('story list in the catalog variant shows cards with rating that link to the story detail', async () => {
  await mount(withRouter(h(components.StoryList, { storyList: stories })));
  const links = [...document.querySelectorAll('ul > li a')];
  assert.deepEqual(
    links.map((link) => link.getAttribute('href')),
    ['/stories/6720a1f0c2b5a1d3e4f50001', '/stories/6720a1f0c2b5a1d3e4f50002'],
  );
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
  await act(async () => {
    form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    await wait(1);
  });
  await click('Vymazat hledání');
  await act(async () => wait(60));
  assert.deepEqual(queries, ['důkaz', '']);
  assert.equal(inputByLabel('Hledat příběh podle názvu').value, '');
});
