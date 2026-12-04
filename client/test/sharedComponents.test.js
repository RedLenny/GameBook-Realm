import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';

// Shared components in a DOM (jsdom): auth guard, loading, errors, confirm dialog and messages.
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
let ApiError;
let routes;
let mockApi;
const mounted = [];
const queryClients = [];

const petr = { id: '100000000000000000002', name: 'Petr', email: 'petr@example.com', profileList: ['Users'] };
const hana = { ...petr, name: 'Hana', profileList: ['Users', 'Authorities'] };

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
  ({ ApiError } = await load('/src/api/apiClient.js'));
  ({ routes } = await load('/src/uve/routes.jsx'));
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
async function mountApp(path, options) {
  const memory = router.createMemoryRouter(routes, { initialEntries: [path] });
  await mount(h(router.RouterProvider, { router: memory }), options);
  return memory;
}

test('auth guard sends a signed-out user to login with the address to return to', async () => {
  const memory = await mountApp('/my/stories?tab=draft', { user: null });
  await settle(() => memory.state.location.pathname === '/login');
  assert.equal(memory.state.location.search, '?returnTo=%2Fmy%2Fstories%3Ftab%3Ddraft');
});

test('auth guard lets a signed-in user through and checks the Authorities profile', async () => {
  let memory = await mountApp('/my/stories', { user: petr });
  assert.match(text(), /Moje příběhy/);

  memory = await mountApp('/audit', { user: petr });
  assert.match(text(), /Pro tuto stránku nemáte oprávnění/);
  assert.equal(document.querySelector('h1'), null);
  assert.equal(memory.state.location.pathname, '/audit');

  await mountApp('/audit', { user: hana });
  assert.equal(document.querySelector('h1').textContent, 'Audit log');
});

test('auth guard shows loading while the session is checked and an error with retry when it fails', async () => {
  let calls = 0;
  let answer = () => new Promise(() => {});
  const api = { ...mockApi, getMe: () => { calls += 1; return answer(); } };
  await mountApp('/my/playthroughs', { api });
  assert.match(text(), /Ověřuji přihlášení…/);
  assert.equal(document.querySelector('[role="status"]') !== null, true);

  answer = () => Promise.reject(new ApiError({ status: 0, code: 'NETWORK_ERROR', message: 'Backend není dostupný' }));
  await mountApp('/my/playthroughs', { api });
  await settle(() => /Backend není dostupný/.test(text()));
  assert.match(text(), /Přihlášení se nepodařilo ověřit/);

  answer = () => Promise.resolve(petr);
  const before = calls;
  await click('Zkusit znovu');
  await settle(() => /Moje hraní/.test(document.querySelector('h1')?.textContent ?? ''));
  assert.ok(calls > before);
});

test('logging out goes to a plain /login, without returnTo for the next user', async () => {
  const memory = await mountApp('/audit', { user: hana });
  await click('Uživatel Hana');
  await click('Odhlásit');
  await settle(() => memory.state.location.pathname === '/login');
  await act(async () => wait(50));
  assert.equal(memory.state.location.search, '');
});

test('confirm dialog waits for the action, keeps a failure visible and closes after success', async () => {
  const closed = [];
  let attempt = 0;
  const onConfirm = async () => {
    attempt += 1;
    await wait(20);
    if (attempt === 1) {
      throw new ApiError({ status: 409, code: 'initialSceneDeleteForbidden', message: 'Úvodní scénu nelze smazat.', requestId: 'r-42' });
    }
  };
  function Harness() {
    const [open, setOpen] = React.useState(true);
    return h(components.ConfirmDialog, {
      open, title: 'Smazat scénu?', message: 'Tuto akci nelze vrátit.', confirmLabel: 'Smazat', destructive: true,
      onConfirm, onClose: (confirmed) => { closed.push(confirmed); setOpen(false); },
    });
  }
  await mount(h(Harness));
  assert.match(text(), /Smazat scénu\?/);
  await click('Smazat');
  await settle(() => /Úvodní scénu nelze smazat\./.test(text()));
  assert.match(text(), /Kód požadavku: r-42/);
  assert.deepEqual(closed, []);

  await click('Smazat');
  await settle(() => closed.length === 1);
  assert.deepEqual(closed, [true]);
});

test('useConfirm answers true on confirm and false on cancel', async () => {
  const answers = [];
  function Asker() {
    const confirm = components.useConfirm();
    return h('button', { onClick: async () => answers.push(await confirm({ title: 'Publikovat příběh?', confirmLabel: 'Publikovat' })) }, 'Zeptat se');
  }
  await mount(h(Asker));
  await click('Zeptat se');
  await settle(() => /Publikovat příběh\?/.test(text()));
  await click('Publikovat');
  await settle(() => answers.length === 1);
  await click('Zeptat se');
  await settle(() => Boolean(button('Zrušit')));
  await click('Zrušit');
  await settle(() => answers.length === 2);
  assert.deepEqual(answers, [true, false]);
});

test('messages show success and the backend message of an ApiError, one after another', async () => {
  function Sender() {
    const messages = components.useMessages();
    return h('button', {
      onClick: () => {
        messages.success('Scéna byla uložena.');
        messages.error(new ApiError({ status: 409, code: 'storyNotEditable', message: 'Scény publikovaného příběhu nelze upravovat.' }));
      },
    }, 'Uložit');
  }
  await mount(h(Sender));
  await click('Uložit');
  await settle(() => /Scéna byla uložena\./.test(text()));
  assert.doesNotMatch(text(), /nelze upravovat/);
  const close = document.querySelector('[role="alert"] button[aria-label]');
  await act(async () => { close.click(); await wait(10); });
  await settle(() => /Scény publikovaného příběhu nelze upravovat\./.test(text()));
});

test('QueryState shows loading, error with retry, then the data', async () => {
  const { useQuery } = await import('@tanstack/react-query');
  let fail = true;
  function Story() {
    const query = useQuery({
      queryKey: ['story', 'test'],
      queryFn: async () => {
        await wait(20);
        if (fail) throw new ApiError({ status: 404, code: 'storyNotFound', message: 'Příběh nebyl nalezen.' });
        return { story: { name: 'Ztracený důkaz' } };
      },
    });
    return h(components.QueryState, { query, loadingLabel: 'Načítám příběh…' }, (data) => h('p', null, data.story.name));
  }
  await mount(h(Story));
  assert.match(text(), /Načítám příběh…/);
  await settle(() => /Příběh nebyl nalezen\./.test(text()));
  fail = false;
  await click('Zkusit znovu');
  await settle(() => /Ztracený důkaz/.test(text()));
});

test('errorText: backend message, plain text, or a generic message for unknown errors', () => {
  assert.equal(components.errorText(new ApiError({ status: 400, code: 'x', message: 'DtoIn není platný.' })), 'DtoIn není platný.');
  assert.equal(components.errorText('Vlastní text'), 'Vlastní text');
  assert.equal(components.errorText(new TypeError('x is undefined')), 'Něco se pokazilo. Zkuste to prosím znovu.');
  assert.equal(components.errorText(null), '');
});

const crumbs = () => [...document.querySelector('nav[aria-label="Drobečková navigace"]').querySelectorAll('li:not([aria-hidden])')]
  .map((item) => item.textContent);

test('breadcrumbs follow the route and show the story name a screen fills in', async () => {
  await mountApp('/editor/6720a1f0c2b5a1d3e4f50001', { user: petr });
  assert.deepEqual(crumbs(), ['Moje příběhy', 'Editor příběhu']);
  const link = document.querySelector('nav[aria-label="Drobečková navigace"] a');
  assert.equal(link.getAttribute('href'), '/my/stories');

  await mountApp('/ukazka', { user: petr });
  await settle(() => crumbs().includes('Ztracený důkaz'));
  assert.deepEqual(crumbs(), ['Moje příběhy', 'Ztracený důkaz', 'Ukázka komponent']);
});

test('confirm dialog closes with the × button as a cancel', async () => {
  const closed = [];
  function Harness() {
    const [open, setOpen] = React.useState(true);
    return h(components.ConfirmDialog, {
      open, title: 'Odstranit scénu', message: 'Opravdu?', details: ['Tuto akci nelze vrátit.'], destructive: true,
      onConfirm: () => assert.fail('must not confirm'), onClose: (confirmed) => { closed.push(confirmed); setOpen(false); },
    });
  }
  await mount(h(Harness));
  assert.match(text(), /Tuto akci nelze vrátit\./);
  await click('Zavřít');
  await settle(() => closed.length === 1);
  assert.deepEqual(closed, [false]);
});

test('badges and page header use the Czech labels from the wireframes', async () => {
  await mount(h('div', null,
    h(components.PageHeader, { title: 'Rozhovor v kavárně', meta: ['Typ: Běžná', null, 'Příběh: Ztracený důkaz (Koncept)'] }),
    h(components.SceneTypeBadge, { value: 'initial' }),
    h(components.SceneTypeBadge, { value: 'final' }),
    h(components.StoryStateBadge, { value: 'draft' }),
    h(components.PlaythroughStateBadge, { value: 'finished' })));
  assert.equal(document.querySelector('h1').textContent, 'Rozhovor v kavárně');
  assert.match(text(), /Typ: Běžná · Příběh: Ztracený důkaz \(Koncept\)/);
  for (const label of ['Úvodní', 'Koncová', 'Koncept', 'Dokončeno']) assert.match(text(), new RegExp(label));
  assert.equal(components.sceneTypeLabel('regular'), 'Běžná');
  assert.equal(components.storyStateLabel('unknown'), 'unknown');
});
