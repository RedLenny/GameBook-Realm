import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';

// UVE layout and navigation: every route renders inside the layout, navigation follows the profiles.
let vite;
let routes;
let paths;
let navigation;
let AppProviders;
let createQueryClient;
let mockApi;

const petr = { id: '100000000000000000002', name: 'Petr', email: 'petr@example.com', profileList: ['Users'] };
const boss = { ...petr, name: 'Hana', profileList: ['Users', 'Authorities'] };

before(async () => {
  vite = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    plugins: [react()],
    appType: 'custom',
    logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  ({ routes } = await vite.ssrLoadModule('/src/uve/routes.jsx'));
  ({ paths } = await vite.ssrLoadModule('/src/uve/paths.js'));
  ({ navigation } = await vite.ssrLoadModule('/src/uve/Layout.jsx'));
  ({ AppProviders, createQueryClient } = await vite.ssrLoadModule('/src/uve/AppProviders.jsx'));
  mockApi = await vite.ssrLoadModule('/src/api/mockApi.js');
});

after(() => vite.close());

// The router uses useLayoutEffect; rendering without a browser warns about it. The app runs in the browser.
const consoleError = console.error;
console.error = (...args) => {
  if (String(args[0]).includes('useLayoutEffect does nothing on the server')) return;
  consoleError(...args);
};

async function settled(router) {
  if (router.state.initialized && router.state.navigation.state === 'idle') return;
  await new Promise((resolve) => {
    const stop = router.subscribe((state) => {
      if (state.initialized && state.navigation.state === 'idle') {
        stop();
        resolve();
      }
    });
  });
}

async function render(path, user = petr) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  await settled(router);
  const queryClient = createQueryClient();
  queryClient.setQueryData(['auth', 'me'], user);
  const api = { api: mockApi, mock: false, setMock: null, canSwitchSource: false };
  const html = renderToString(createElement(AppProviders, { queryClient, api }, createElement(RouterProvider, { router })));
  return { html, router };
}

const screens = [
  [() => paths.storyLibrary, 'Katalog příběhů'],
  [() => paths.myStories, 'Moje příběhy'],
  [() => paths.myPlaythroughs, 'Moje hraní'],
  [() => paths.play('abc'), 'Hraní příběhu'],
  [() => paths.auditLog, 'Audit log', boss],
];

test('the story detail loads its story inside the layout (the page itself is tested in startPlaythrough.test.js)', async () => {
  const { html } = await render(paths.story('6720a1f0c2b5a1d3e4f50001'));
  assert.match(html, /Načítám příběh…/);
  assert.match(html, /aria-label="Hlavní navigace"/);
});

test('every screen renders its heading inside the layout with the navigation', async () => {
  for (const [path, title, user] of screens) {
    const { html } = await render(path(), user);
    assert.match(html, new RegExp(`<h1[^>]*>${title}</h1>`), path());
    assert.match(html, /aria-label="Hlavní navigace"/, `${path()}: navigation`);
    assert.match(html, />Gamebook Realm</, `${path()}: app name`);
  }
});

test('the root path redirects to the story library', async () => {
  const { router, html } = await render('/');
  assert.equal(router.state.location.pathname, paths.storyLibrary);
  assert.match(html, /<h1[^>]*>Katalog příběhů<\/h1>/);
});

test('the story editor and play load their data inside the layout (the screens are tested in routes.test.js)', async () => {
  const editor = (await render(paths.storyEditor('6720a1f0c2b5a1d3e4f50001'))).html;
  assert.match(editor, /Načítám příběh…/);
  assert.match(editor, /aria-label="Hlavní navigace"/);
  const play = (await render(paths.play('6720a1f0c2b5a1d3e4f5aaaa'))).html;
  assert.match(play, /Načítám hraní…/);
  assert.match(play, /aria-label="Hlavní navigace"/);
});

test('Audit log is in the navigation only for Authorities', async () => {
  const asUser = (await render(paths.storyLibrary, petr)).html;
  const asAuthority = (await render(paths.storyLibrary, boss)).html;
  for (const item of navigation.filter((entry) => !entry.profile)) {
    assert.ok(asUser.includes(`href="${item.to}"`), item.label);
  }
  assert.ok(!asUser.includes(`href="${paths.auditLog}"`));
  assert.ok(asAuthority.includes(`href="${paths.auditLog}"`));
});

test('the active navigation item is marked', async () => {
  const { html } = await render(paths.myStories);
  assert.match(html, new RegExp(`class="[^"]*active[^"]*"[^>]*href="${paths.myStories}"|href="${paths.myStories}"[^>]*aria-current="page"`));
});

test('header shows the signed-in user, or a sign-in link', async () => {
  const signedIn = (await render(paths.storyLibrary, petr)).html;
  // The user menu is closed, so the header shows the avatar with initials.
  assert.match(signedIn, /aria-label="Uživatel Petr"/);
  assert.match(signedIn, />P</);
  const signedOut = (await render(paths.storyLibrary, null)).html;
  assert.match(signedOut, new RegExp(`href="${paths.login}"[^>]*>Přihlásit`));
});

test('login is a standalone page without the main navigation', async () => {
  const { html } = await render(paths.login, null);
  assert.match(html, /<h1[^>]*>Přihlášení<\/h1>/);
  assert.doesNotMatch(html, /aria-label="Hlavní navigace"/);
});

test('an unknown address shows Not found inside the layout', async () => {
  const { html } = await render('/neexistuje/vubec');
  assert.match(html, /<h1[^>]*>Stránka nenalezena<\/h1>/);
  assert.match(html, /aria-label="Hlavní navigace"/);
});

test('every route has a tab title and path helpers encode ids', () => {
  const [login, layout] = routes[0].children;
  // Pathless routes (the auth guard) only wrap other routes; every page with a path needs a title.
  const pages = (list) => list.flatMap((route) => (route.path || route.index ? [route] : pages(route.children ?? [])));
  const pagesWithoutTitle = pages(layout.children).filter((route) => !route.index && !route.handle?.title);
  assert.deepEqual(pagesWithoutTitle, []);
  assert.equal(login.handle.title, 'Přihlášení');
  assert.equal(paths.story('a/b?c'), '/stories/a%2Fb%3Fc');
});
