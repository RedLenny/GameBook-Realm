import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { chromium, firefox, webkit } from 'playwright';
import { createApp } from '../../server/src/app.js';
import { parseAuthorities } from '../../server/src/config.js';
import { createAuthRouter } from '../../server/src/gateway/googleAuth.js';
import { scenes, story } from '../../server/src/seed/ztracenyDukaz.js';
import * as cafe from '../../server/src/seed/kavarna.js';
import { expectOk, useStack } from '../../server/test/helpers/stack.js';

// Start with an empty database. Only the two identities are supplied by the test.
// Jan creates the entire story in the editor, including every scene and decision.
const stack = useStack('illustrative', { seed: false, serveClient: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const press = (page, name) => button(page, name).click();
const follow = (page, name) => page.getByRole('link', { name, exact: true }).click();
const visible = (page, text) => page.getByText(text, { exact: true }).first().waitFor();
const detail = (page, name) => page.getByRole('region', { name: 'Scéna ' + name, exact: true });

async function checkWidth(page, width) {
  await page.setViewportSize({ width, height: 850 });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const measured = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.equal(measured, width, `${page.url()} needs ${measured}px at ${width}px`);
}

async function addScene(page, scene) {
  await press(page, 'Přidat scénu');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Název scény').first().fill(scene.name);
  await dialog.getByLabel('Text scény').first().fill(scene.content);
  const type = { initial: 'Úvodní', regular: 'Běžná', final: 'Koncová' }[scene.type];
  const select = dialog.getByRole('combobox');
  if ((await select.innerText()) !== type) {
    await select.click();
    await page.getByRole('option', { name: type, exact: true }).click();
  }
  await press(dialog, 'Vytvořit scénu');
  await detail(page, scene.name).waitFor();
}

async function addDecision(page, text, target) {
  await press(page, 'Přidat rozhodnutí');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Text volby').first().fill(text);
  await dialog.getByRole('combobox').click();
  await page.getByRole('option', { name: target, exact: true }).click();
  await press(dialog, 'Uložit rozhodnutí');
  await visible(page.getByRole('region', { name: 'Rozhodnutí scény' }), text);
  await visible(page.getByRole('region', { name: 'Graf příběhu' }), text);
}

async function openBrowser(t, url = stack.gateway) {
  const engine = process.env.TEST_BROWSER;
  const type = { firefox, webkit }[engine] ?? chromium;
  const channel = ['chrome', 'msedge'].includes(engine) ? engine : !existsSync(type.executablePath()) ? 'chrome' : null;
  const browser = await type.launch(type === chromium && channel ? { channel } : {});
  t.after(() => browser.close());
  const errors = [];
  t.after(() => assert.deepEqual(errors, []));
  return async (name) => {
    const context = await browser.newContext({ locale: 'cs-CZ' });
    if (name) {
      await context.addCookies([
        { name: 'gr_session', value: stack.cookie(name.toLowerCase(), { name }).split('=')[1], url, httpOnly: true },
      ]);
    }
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === url ? route.continue() : route.abort(),
    );
    return page;
  };
}

test('Jan creates and publishes Ztracený důkaz, Petr resumes it and gives it four stars', async (t) => {
  const url = stack.gateway;
  const pageFor = await openBrowser(t);
  const jan = await pageFor('Jan');
  await jan.goto(url + '/my/stories');
  await button(jan, 'Nový příběh').waitFor();
  await checkWidth(jan, 320);
  await press(jan, 'Nový příběh');
  const dialog = jan.getByRole('dialog');
  await dialog.getByLabel('Název příběhu').first().fill(story.name);
  await dialog.getByLabel('Popis').first().fill(story.description);
  await dialog.getByRole('combobox').fill(story.genre);
  await jan.getByRole('option', { name: story.genre, exact: true }).click();
  await press(dialog, 'Vytvořit příběh');
  await button(jan, 'Přidat scénu').waitFor();
  const id = new URL(jan.url()).pathname.split('/').at(-1);
  assert.match(id, /^[0-9a-f]{24}$/);
  await checkWidth(jan, 320);
  await addScene(jan, scenes[0]);
  await checkWidth(jan, 1280);
  for (const scene of scenes.slice(1)) await addScene(jan, scene);
  assert.equal(await button(jan, 'Přidat rozhodnutí').count(), 0, 'no choices from an ending');

  const select = async (name) => {
    await jan.getByRole('navigation', { name: 'Scény příběhu' }).getByText(name, { exact: true }).click();
    await detail(jan, name).waitFor();
  };
  await select(scenes[1].name);
  await press(jan, 'Upravit scénu');
  const edited = scenes[1].content + ' Na stole leží účtenka.';
  await jan.getByLabel('Text scény').first().fill(edited);
  await press(jan, 'Uložit scénu');
  await visible(jan, edited);

  for (const source of scenes.filter((item) => item.decisions.length)) {
    await select(source.name);
    for (const choice of source.decisions) {
      await addDecision(jan, choice.text, scenes.find((item) => item.id === choice.targetSceneId).name);
    }
  }
  await addScene(jan, { name: 'Odbočka', content: 'Nepoužitá scéna', type: 'regular' });
  await select(scenes[0].name);
  await addDecision(jan, 'Odbočit', 'Odbočka');
  await press(jan, 'Publikovat příběh');
  await press(jan, 'Publikovat');
  await visible(jan, 'Příběh nelze publikovat');
  await press(jan, 'Zobrazit scénu Běžná Odbočka');
  assert.ok(await button(jan, 'Smazat scénu').isDisabled());
  await press(jan, 'Příchozí volby (1)');
  await press(jan, scenes[0].name + ' → Odbočit');
  await press(jan, 'Upravit rozhodnutí „Odbočit“');
  await dialog.getByLabel('Text volby').first().fill('Prozkoumat odbočku');
  await press(dialog, 'Uložit rozhodnutí');
  await press(jan, 'Odstranit volbu „Prozkoumat odbočku“');
  await press(dialog, 'Odstranit');
  await button(jan, 'Odstranit volbu „Prozkoumat odbočku“').waitFor({ state: 'hidden' });
  await select('Odbočka');
  await press(jan, 'Smazat scénu');
  await press(dialog, 'Smazat');
  await visible(jan, 'Scény (6)');
  const diagram = jan.getByRole('region', { name: 'Graf příběhu' });
  await diagram.locator('polyline').first().waitFor({ state: 'attached' });
  const edges = await diagram.locator('polyline').evaluateAll((lines) =>
    lines.map((line) => ({
      stroke: getComputedStyle(line).stroke,
      arrow: getComputedStyle(line).markerEnd,
      length: line.getTotalLength(),
    })),
  );
  assert.equal(edges.length, 8);
  assert.ok(edges.every(({ stroke, arrow, length }) => stroke !== 'none' && arrow !== 'none' && length > 0));
  await checkWidth(jan, 375);
  await press(jan, 'Publikovat příběh');
  await press(jan, 'Publikovat');
  await visible(jan, 'Příběh je publikovaný, jeho scény a rozhodnutí už nelze měnit.');
  assert.equal(await button(jan, 'Přidat scénu').count(), 0);
  const saved = await expectOk(await stack.get('/api/stories/story/get', { id }));
  assert.equal(saved.story.genre, story.genre);
  assert.equal(saved.sceneList.length, 6);
  assert.equal(saved.sceneList.flatMap((scene) => scene.decisions).length, 8);
  assert.equal(saved.sceneList.filter((scene) => scene.type === 'final').length, 2);

  const petr = await pageFor('Petr');
  await petr.goto(url + '/stories');
  await checkWidth(petr, 375);
  await petr.getByRole('searchbox').fill('důkaz');
  await petr.waitForURL(/\?q=/);
  await petr.getByRole('heading', { name: story.name, exact: true }).click();
  await button(petr, 'Začít hrát').waitFor();
  assert.equal(new URL(petr.url()).pathname, '/stories/' + id);
  await checkWidth(petr, 320);
  await press(petr, 'Začít hrát');
  await petr.getByRole('progressbar', { name: 'Postup příběhem' }).waitFor();
  await press(petr, 'Objednat si kávu');
  await visible(petr, edited);
  await follow(petr, 'Uložit a odejít');
  await visible(petr, 'Skončili jste ve scéně: Rozhovor v kavárně');
  await petr.reload();
  await follow(petr, 'Pokračovat');
  await visible(petr, edited);
  await press(petr, 'Vyptávat se číšníka');
  await press(petr, 'Sledovat muže v šedém kabátě');
  await visible(petr, 'Konec příběhu');
  await petr.locator('label').filter({ hasText: '4 z 5 hvězdiček' }).first().click();
  await press(petr, 'Odeslat hodnocení');
  await visible(petr, 'Děkujeme za hodnocení.');
  await visible(petr, 'Průměrné hodnocení: 4,0 z 5 (1 hodnocení)');
  await petr.reload();
  await visible(petr, 'Tento příběh jste už ohodnotili.');
  assert.equal(await button(petr, 'Odeslat hodnocení').count(), 0);
  const stats = await expectOk(await stack.get('/api/discovery/rating/getStats', { storyId: id }, { as: 'petr' }));
  assert.equal(stats.averageRating, 4);
  assert.equal(stats.ratingCount, 1);
  const log = await expectOk(await stack.get('/api/audit/audit/list', { storyId: id }, { as: 'moderator' }));
  assert.ok(
    log.itemList.some(
      (item) => item.operation === 'rating/create' && item.actorId === 'petr' && item.detail.stars === 4,
    ),
  );
});

test('sign-in retries return to the requested page, persist on reload and end on logout', async (t) => {
  // Only the provider is simulated. The browser follows the gateway redirects, sends the
  // transaction cookie and gets the session from the real callback, without a preset user.
  const server = createServer();
  const url = await stack.serve(server);
  const config = {
    clientId: 'test-client',
    clientSecret: 'test-secret',
    sessionSecret: 'illustrative-test-only-session-secret',
    redirectUri: url + '/api/auth/google/callback',
    frontendUrl: url,
    secureCookies: false,
  };
  let cancel = true;
  const identity = { sub: 'karel', email: 'karel@example.com', email_verified: true, name: 'Karel' };
  const oauthClient = {
    generateCodeVerifierAsync: async () => ({ codeVerifier: 'verifier', codeChallenge: 'challenge' }),
    generateAuthUrl({ state, nonce }) {
      identity.nonce = nonce;
      const result = cancel ? { error: 'access_denied' } : { code: 'success' };
      return config.redirectUri + '?' + new URLSearchParams({ state, ...result });
    },
    getToken: async () => ({ tokens: { id_token: 'test-token' } }),
    verifyIdToken: async () => ({ getPayload: () => identity }),
  };
  const { clients } = stack;
  const authRouter = createAuthRouter({ clients, config, oauthClient });
  server.on(
    'request',
    createApp({
      clients,
      authRouter,
      sessionConfig: config,
      authorities: parseAuthorities(),
      serveClient: true,
    }),
  );
  const pageFor = await openBrowser(t, url);
  const page = await pageFor();
  const address = url + '/my/stories?state=draft';
  await page.goto(address);
  await press(page, 'Přihlásit se účtem Google');
  await visible(page, 'Přihlášení bylo zrušeno. Pokud chcete pokračovat, přihlaste se znovu.');
  assert.equal((await page.request.get(url + '/api/auth/me')).status(), 401);
  cancel = false;
  await press(page, 'Přihlásit se účtem Google');
  await button(page, 'Uživatel Karel').waitFor();
  await page.waitForURL(address);
  await page.reload();
  await button(page, 'Nový příběh').waitFor();
  assert.equal((await page.request.get(url + '/api/audit/audit/list')).status(), 403);
  const event = await stack.db('audit').collection('auditEvents').findOne({ type: 'auth.login', entityId: 'karel' });
  assert.equal(event?.data.outcome, 'success');
  await page.route(url + '/api/auth/logout', (route) => route.fulfill({ status: 503 }), { times: 1 });
  await press(page, 'Uživatel Karel');
  await page.getByRole('menuitem', { name: 'Odhlásit' }).click();
  await visible(page, 'Odhlášení se nepodařilo ověřit. Zkuste to prosím znovu.');
  assert.equal(page.url(), address);
  assert.equal((await page.request.get(url + '/api/auth/me')).status(), 200);
  await press(page, 'Uživatel Karel');
  await page.getByRole('menuitem', { name: 'Odhlásit' }).click();
  await page.waitForURL(url + '/login');
  assert.equal((await page.request.get(url + '/api/auth/me')).status(), 401);
});

test('the built client supports direct links without hiding missing API endpoints or assets', async () => {
  const get = (path) => fetch(stack.gateway + path, { headers: { accept: 'text/html' } });
  const login = await get('/login');
  assert.equal(login.status, 200);
  assert.equal(login.headers.get('cache-control'), 'no-cache');
  const entry = (await login.text()).match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
  assert.ok(entry);
  const asset = await get(entry);
  assert.equal(asset.status, 200);
  assert.match(asset.headers.get('cache-control'), /immutable/);
  assert.match(asset.headers.get('content-type'), /javascript/);
  await asset.arrayBuffer();
  for (const path of ['/api/unknown', '/internal/health', '/assets/missing.js', '/absent.css']) {
    const missing = await get(path);
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).code, 'NOT_FOUND');
  }
});

test('long story metadata fits on mobile and an authority can inspect the edited draft and its audit', async (t) => {
  const pageFor = await openBrowser(t);
  const name = 'A'.repeat(120);
  // An older draft may exceed today's title and description limits.
  const draft = await stack.daos.story.stories.create({
    name,
    description: 'B'.repeat(2000),
    genre: 'C'.repeat(50),
    authorId: 'eva',
  });
  const eva = await pageFor('Eva');
  await eva.goto(stack.gateway + '/my/stories');
  const heading = eva.getByRole('heading', { name, exact: true });
  await heading.waitFor();
  await checkWidth(eva, 320);
  await heading.click();
  await button(eva, 'Upravit příběh').waitFor();
  for (const width of [320, 375, 600, 768, 1024, 1280]) await checkWidth(eva, width);
  await checkWidth(eva, 320);
  await press(eva, 'Upravit příběh');
  const form = eva.getByRole('dialog');
  await form.getByLabel('Název příběhu').first().fill('Případ z kavárny');
  await form.getByRole('combobox').fill('Vlastní žánr');
  await form.getByRole('combobox').press('Tab');
  await press(form, 'Uložit příběh');
  await eva.getByRole('heading', { name: 'Případ z kavárny' }).waitFor();
  assert.equal((await stack.daos.story.stories.get(draft.id)).description, draft.description);

  const moderator = await pageFor('Moderator');
  await moderator.goto(stack.gateway + '/editor/' + draft.id);
  await visible(moderator, 'Koncept jiného autora je pouze ke čtení.');
  assert.equal(await button(moderator, 'Upravit příběh').count(), 0);
  assert.equal(await button(moderator, 'Přidat scénu').count(), 0);
  assert.ok((await moderator.locator('main').innerText()).includes('Vlastní žánr'));
  await moderator.goto(stack.gateway + '/audit?storyId=' + draft.id);
  await visible(moderator, 'story/update');
  await checkWidth(moderator, 320);
  await button(moderator, 'Zobrazit detail záznamu').first().click();
  await visible(moderator, 'Kód požadavku');
  await checkWidth(moderator, 320);
});
test('a different account locks the old form until reverified or deliberately discarded', async (t) => {
  const pageFor = await openBrowser(t);
  const page = await pageFor('Alena');
  const setAccount = (sub, name) =>
    page.context().addCookies([
      {
        name: 'gr_session',
        value: stack.cookie(sub, { name }).split('=')[1],
        url: stack.gateway,
        httpOnly: true,
      },
    ]);
  await page.goto(stack.gateway + '/my-stories?state=draft');
  await page.waitForURL(stack.gateway + '/my/stories?state=draft');
  await press(page, 'Nový příběh');
  const field = page.getByLabel('Název příběhu').first();
  const name = 'Soukromý koncept';
  await field.fill(name);
  await setAccount('bob', 'Bob');
  await press(page, 'Vytvořit příběh');
  await visible(page, 'Přihlášený účet se změnil');
  assert.equal(await stack.daos.story.stories.collection.countDocuments({ name }), 0);
  await press(page, 'Znovu ověřit účet');
  await visible(page, 'Původní účet není přihlášený.');
  await setAccount('alena', 'Alena');
  await press(page, 'Znovu ověřit účet');
  await button(page, 'Vytvořit příběh').waitFor();
  assert.equal(await field.inputValue(), name);
  await press(page, 'Vytvořit příběh');
  await button(page, 'Přidat scénu').waitFor();
  assert.equal((await stack.daos.story.stories.collection.findOne({ name })).authorId, 'alena');
  await setAccount('bob', null);
  await press(page, 'Upravit příběh');
  await field.fill('Nemá se uložit');
  await press(page, 'Uložit příběh');
  await visible(page, 'Přihlášený účet se změnil');
  await press(page, 'Přepnout účet');
  await button(page, 'Uživatel Přihlášený uživatel · PU').waitFor();
  await page.getByText('Příběh nebyl nalezen.', { exact: false }).first().waitFor();
  assert.equal(await stack.daos.story.stories.collection.countDocuments({ authorId: 'bob' }), 0);
});

test('retrying a lost reply once creates only one draft, scene and decision, then the owner can delete the draft', async (t) => {
  const pageFor = await openBrowser(t);
  const page = await pageFor('Lucie');
  const saved = [];
  const dropReply = async (command) =>
    page.route(
      '**/api/stories/' + command,
      async (route) => {
        const response = await route.fetch();
        saved.push(response.status());
        await route.abort('failed');
      },
      { times: 1 },
    );
  const retry = async (label) => {
    await visible(page, 'Backend není dostupný');
    await press(page.getByRole('dialog'), label);
  };
  await page.goto(stack.gateway + '/my/stories');
  await dropReply('story/create');
  await press(page, 'Nový příběh');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Název příběhu').first().fill('Ztracená odpověď');
  await press(dialog, 'Vytvořit příběh');
  await retry('Vytvořit příběh');
  await button(page, 'Přidat scénu').waitFor();
  const id = new URL(page.url()).pathname.split('/').at(-1);

  await dropReply('scene/create');
  await press(page, 'Přidat scénu');
  await dialog.getByLabel('Název scény').first().fill('Úvod');
  await dialog.getByLabel('Text scény').first().fill('Text úvodní scény.');
  await press(dialog, 'Vytvořit scénu');
  await retry('Vytvořit scénu');
  await detail(page, 'Úvod').waitFor();
  await addScene(page, { name: 'Závěr', type: 'final', content: 'Konec.' });
  await press(page, 'Zobrazit scénu Úvodní Úvod');

  await dropReply('decision/create');
  await press(page, 'Přidat rozhodnutí');
  await dialog.getByLabel('Text volby').first().fill('Dokončit');
  await dialog.getByRole('combobox').click();
  await page.getByRole('option', { name: 'Závěr', exact: true }).click();
  await press(dialog, 'Uložit rozhodnutí');
  await retry('Uložit rozhodnutí');
  await visible(page, 'Rozhodnutí (1)');
  const data = await expectOk(await stack.get('/api/stories/story/get', { id }, { as: 'lucie' }));
  assert.deepEqual(saved, [201, 201, 201]);
  assert.equal((await stack.daos.story.stories.listByAuthor('lucie')).total, 1);
  assert.equal(data.sceneList.length, 2);
  assert.equal(data.sceneList[0].decisions.length, 1);
  await page.goto(stack.gateway + '/story/' + id + '/edit?scene=' + data.sceneList[1].id);
  await detail(page, 'Závěr').waitFor();
  assert.ok(await button(page, 'Smazat scénu').isDisabled());
  await press(page, 'Smazat koncept');
  await press(dialog, 'Zrušit');
  await button(page, 'Smazat koncept').waitFor();
  assert.ok(await stack.daos.story.stories.get(id));
  await press(page, 'Smazat koncept');
  await press(dialog, 'Smazat');
  await page.waitForURL(stack.gateway + '/my/stories');
  assert.equal(await stack.daos.story.stories.get(id), null);
  assert.equal((await stack.daos.story.scenes.listByStory(id)).length, 0);
});

async function openEndingTwice(t) {
  const { story } = await expectOk(await stack.post('/api/stories/story/create', { name: 'Dvě okna editoru' }), 201);
  const { scene: start } = await expectOk(
    await stack.post('/api/stories/scene/create', {
      storyId: story.id,
      name: 'Začátek',
      content: 'Detektiv přijíždí do města.',
      type: 'initial',
    }),
    201,
  );
  const { scene } = await expectOk(
    await stack.post('/api/stories/scene/create', {
      storyId: story.id,
      name: 'Závěr',
      content: 'Původní text.',
      type: 'final',
    }),
    201,
  );
  const pageFor = await openBrowser(t);
  const first = await pageFor('Jan');
  const second = await pageFor('Jan');
  for (const page of [first, second]) {
    await page.goto(stack.gateway + '/editor/' + story.id + '?scene=' + scene.id);
    await detail(page, scene.name).waitFor();
  }
  return { first, second, start, scene };
}

test('a stale title or decision target does not restore an old description or choice text', async (t) => {
  const { first, second, start, scene } = await openEndingTwice(t);
  const form = (page) => page.getByRole('dialog');
  const save = async (page, label) => {
    await press(form(page), label);
    await form(page).waitFor({ state: 'hidden' });
  };
  const description = 'Detektiv hledá ztracený důkaz.';
  const name = 'Záhada v kavárně';
  for (const page of [first, second]) await press(page, 'Upravit příběh');
  await form(first).getByLabel('Popis').first().fill(description);
  await save(first, 'Uložit příběh');
  await form(second).getByLabel('Název příběhu').first().fill(name);
  await save(second, 'Uložit příběh');
  const storyId = scene.storyId;
  const saved = await stack.daos.story.stories.get(storyId);
  assert.equal(saved.name, name);
  assert.equal(saved.description, description);

  const { scene: other } = await expectOk(
    await stack.post('/api/stories/scene/create', { storyId, name: 'Odchod', content: 'Odcházíš.', type: 'final' }),
    201,
  );
  await expectOk(
    await stack.post('/api/stories/decision/create', { sceneId: start.id, targetSceneId: scene.id, text: 'Dál' }),
    201,
  );
  for (const page of [first, second]) {
    await page.goto(stack.gateway + '/editor/' + storyId + '?scene=' + start.id);
    await press(page, 'Upravit rozhodnutí „Dál“');
  }
  const text = 'Ukončit pátrání';
  await form(first).getByLabel('Text volby').first().fill(text);
  await save(first, 'Uložit rozhodnutí');
  await form(second).getByRole('combobox').click();
  await second.getByRole('option', { name: other.name, exact: true }).click();
  await save(second, 'Uložit rozhodnutí');
  const [decision] = (await stack.daos.story.scenes.get(start.id)).decisions;
  assert.equal(decision.text, text);
  assert.equal(decision.targetSceneId, other.id);
});

test('a failed read after a conflict leaves the story and decision dialogs open with the unsaved text', async (t) => {
  const { first, start, scene } = await openEndingTwice(t);
  const storyId = scene.storyId;
  const { scene: source } = await expectOk(
    await stack.post('/api/stories/decision/create', { sceneId: start.id, targetSceneId: scene.id, text: 'Dál' }),
    201,
  );
  await first.goto(stack.gateway + '/editor/' + storyId + '?scene=' + start.id);
  const dialog = first.getByRole('dialog');
  const conflict = async (label, save, discard, command, input) => {
    const field = dialog.getByLabel(label).first();
    await field.fill('Rozepsaná změna');
    await expectOk(await stack.post('/api/stories/' + command, input));
    const path = '**/api/stories/story/get*';
    let reads = 0;
    await first.route(path, (route) => {
      reads++;
      return route.abort('failed');
    });
    await press(dialog, save);
    await button(dialog, discard).waitFor();
    await checkWidth(first, 320);
    assert.equal(await field.inputValue(), 'Rozepsaná změna');
    assert.equal(reads, 1);
    await first.unroute(path);
    await press(dialog, discard);
    await dialog.waitFor({ state: 'hidden' });
  };
  await press(first, 'Upravit příběh');
  await conflict('Název příběhu', 'Uložit příběh', 'Zahodit změny a načíst příběh', 'story/update', {
    id: storyId,
    name: 'Nový název příběhu',
  });
  await first.getByRole('heading', { name: 'Nový název příběhu', exact: true }).waitFor();
  await press(first, 'Upravit rozhodnutí „Dál“');
  await conflict('Text volby', 'Uložit rozhodnutí', 'Zahodit změny a načíst rozhodnutí', 'decision/update', {
    sceneId: start.id,
    decisionId: source.decisions[0].id,
    text: 'Konec pátrání',
    targetSceneId: scene.id,
  });
  await button(first, 'Upravit rozhodnutí „Konec pátrání“').waitFor();
});

test('two editors keep disjoint changes and warn before discarding conflicting text', async (t) => {
  const { first, second, scene } = await openEndingTwice(t);
  const edit = async (page, field, value) => {
    await press(page, 'Upravit scénu');
    await page.getByLabel(field).first().fill(value);
  };
  const save = async (page) => {
    await press(page, 'Uložit scénu');
    await button(page, 'Upravit scénu').waitFor();
  };
  const name = 'Odhalení';
  const content = 'Detektiv našel důkaz.';
  await edit(first, 'Text scény', content);
  await edit(second, 'Název scény', name);
  await save(first);
  await save(second);
  await visible(detail(second, name), content);

  const newer = 'Detektiv našel druhý důkaz.';
  const unsaved = 'Rozepsaný text ve druhém okně.';
  await edit(first, 'Text scény', newer);
  await edit(second, 'Text scény', unsaved);
  await save(first);
  await press(second, 'Uložit scénu');
  await second
    .getByRole('alert')
    .filter({ hasText: 'Scéna se mezitím změnila. Vaše úpravy nebyly uloženy.' })
    .waitFor();
  assert.equal(await second.getByLabel('Text scény').first().inputValue(), unsaved);
  await checkWidth(second, 320);
  await press(second, 'Zahodit změny a načíst scénu');
  await visible(detail(second, name), newer);
  await second.reload();
  await visible(detail(second, name), newer);
  assert.equal((await stack.daos.story.scenes.get(scene.id)).content, newer);
});

test('converting a stale ending keeps new text and confirms a lost reply without a duplicate write', async (t) => {
  const { first, second, scene } = await openEndingTwice(t);
  const content = 'Tajemství je odhaleno.';
  await press(first, 'Upravit scénu');
  await first.getByLabel('Text scény').first().fill(content);
  await press(first, 'Uložit scénu');
  await button(first, 'Upravit scénu').waitFor();

  const replies = [];
  await second.route('**/api/stories/scene/update', async (route) => {
    const response = await route.fetch();
    replies.push(response.status());
    if (response.ok()) return route.abort('failed');
    return route.fulfill({ response });
  });
  await button(second, 'Změnit na běžnou scénu').press('Enter');
  await visible(second, 'Typ scény byl změněn na běžnou.');
  await visible(detail(second, scene.name), content);
  await second.waitForFunction(() => document.activeElement?.textContent.trim() === 'Přidat rozhodnutí');
  assert.equal(await second.getByText('Backend není dostupný').count(), 0);
  assert.deepEqual(replies, [409, 200]);
  const saved = await stack.daos.story.scenes.get(scene.id);
  assert.equal(saved.type, 'regular');
  assert.equal(saved.content, content);
});

test('a failed delete keeps the editor open and a lost reply confirms missing choices and drafts', async (t) => {
  const { first, start, scene } = await openEndingTwice(t);
  const storyId = scene.storyId;
  await expectOk(
    await stack.post('/api/stories/decision/create', {
      sceneId: start.id,
      targetSceneId: scene.id,
      text: 'Pokračovat',
    }),
    201,
  );
  const url = stack.gateway + '/editor/' + storyId + '?scene=' + start.id;
  const confirm = async (label, action) => {
    await press(first, label);
    await press(first.getByRole('dialog'), action);
  };
  const removeDraft = () => confirm('Smazat koncept', 'Smazat');
  const removeDecision = () => confirm('Odstranit volbu „Pokračovat“', 'Odstranit');
  await first.goto(url);
  const replies = [];
  for (const [command, remove] of [
    ['decision/delete', removeDecision],
    ['story/deleteDraft', removeDraft],
  ]) {
    const path = '**/api/stories/' + command;
    await first.route(path, (route) => route.abort('failed'), { times: 1 });
    await remove();
    await visible(first, 'Backend není dostupný');
    await button(first, 'Odstranit volbu „Pokračovat“').waitFor();
    assert.equal(first.url(), url);
    await first.reload();
    await first.route(path, async (route) => {
      replies.push((await route.fetch()).status());
      await route.abort('failed');
    });
  }
  await removeDecision();
  await visible(first, 'Rozhodnutí bylo odstraněno.');
  await visible(first, 'Rozhodnutí (0)');
  await removeDraft();
  await first.waitForURL(stack.gateway + '/my/stories');
  await visible(first, 'Koncept už není k dispozici.');
  assert.equal(await first.getByText('Backend není dostupný').count(), 0);
  assert.deepEqual(replies, [200, 200]);
  assert.equal(await stack.daos.story.stories.get(storyId), null);
});

test('lost replies for delete, publish and rate recover the state saved by the backend', async (t) => {
  const { story: draft } = await expectOk(
    await stack.post('/api/stories/story/create', { name: 'Ověření uložených změn' }),
    201,
  );
  const storyId = draft.id;
  const add = async (name, type) => {
    const { scene } = await expectOk(
      await stack.post('/api/stories/scene/create', { storyId, name, content: 'Text scény.', type }),
      201,
    );
    return scene.id;
  };
  const initialId = await add('Začátek zkoušky', 'initial');
  const finalId = await add('Konec zkoušky', 'final');
  const unusedId = await add('Scéna ke smazání', 'regular');
  const choice = 'Dokončit zkoušku';
  await expectOk(
    await stack.post('/api/stories/decision/create', { sceneId: initialId, targetSceneId: finalId, text: choice }),
    201,
  );
  const pageFor = await openBrowser(t);
  const jan = await pageFor('Jan');
  const petr = await pageFor('Petr');
  const replies = [];
  const dropReply = (page, path) =>
    page.route(
      '**/api/' + path,
      async (route) => {
        const reply = await route.fetch();
        replies.push(reply.status());
        await route.abort('failed');
      },
      { times: 1 },
    );

  await jan.goto(stack.gateway + '/editor/' + storyId + '?scene=' + unusedId);
  await detail(jan, 'Scéna ke smazání').waitFor();
  await dropReply(jan, 'stories/scene/delete');
  await press(jan, 'Smazat scénu');
  await press(jan.getByRole('dialog'), 'Smazat');
  await detail(jan, 'Začátek zkoušky').waitFor();
  await visible(jan, 'Scéna byla smazána.');
  assert.equal(await stack.daos.story.scenes.get(unusedId), null);

  await dropReply(jan, 'stories/story/publish');
  await press(jan, 'Publikovat příběh');
  await press(jan.getByRole('dialog'), 'Publikovat');
  await visible(jan, 'Příběh je publikovaný, jeho scény a rozhodnutí už nelze měnit.');
  assert.equal(await button(jan, 'Publikovat příběh').count(), 0);

  await petr.goto(stack.gateway + '/stories/' + storyId);
  await press(petr, 'Začít hrát');
  await press(petr, choice);
  await visible(petr, 'Konec příběhu');
  await dropReply(petr, 'discovery/rating/create');
  await petr.locator('label').filter({ hasText: '4 z 5 hvězdiček' }).first().click();
  await press(petr, 'Odeslat hodnocení');
  await visible(petr, 'Tento příběh jste už ohodnotili.');
  assert.equal(await button(petr, 'Odeslat hodnocení').count(), 0);
  const saved = await expectOk(await stack.get('/api/discovery/rating/getMine', { storyId }, { as: 'petr' }));
  assert.equal(saved.stars, 4);
  assert.deepEqual(replies, [200, 200, 201]);
});

test('the café example covers both endings, filters, direct play, skipping a vote and moderator cleanup', async (t) => {
  const pageFor = await openBrowser(t);
  const author = await pageFor('Jan');
  const player = await pageFor('Petr');
  const { story: sample, scenes: example } = cafe;
  const { story: draft } = await expectOk(
    await stack.post('/api/stories/story/create', {
      name: sample.name,
      genre: sample.genre,
      description: sample.description,
    }),
    201,
  );
  const id = draft.id;
  const ids = new Map();
  for (const { id: sceneId, name, type, content } of example) {
    const { scene } = await expectOk(
      await stack.post('/api/stories/scene/create', {
        storyId: id,
        name,
        type,
        content,
      }),
      201,
    );
    ids.set(sceneId, scene.id);
  }
  for (const source of example) {
    for (const choice of source.decisions) {
      await expectOk(
        await stack.post('/api/stories/decision/create', {
          sceneId: ids.get(source.id),
          text: choice.text,
          targetSceneId: ids.get(choice.targetSceneId),
        }),
        201,
      );
    }
  }

  await author.goto(stack.gateway + '/my-stories');
  await press(author, 'Koncepty');
  await author.getByRole('searchbox').fill('důkaz');
  await press(author, 'Hledat');
  await author.getByRole('combobox', { name: /Žánr/ }).click();
  await author.getByRole('option', { name: sample.genre }).click();
  await author.getByRole('combobox', { name: /Třídění/ }).click();
  await author.getByRole('option', { name: 'Podle názvu' }).click();
  await author.waitForURL(/sort=name/);
  const criteria = new URL(author.url()).searchParams;
  assert.equal(criteria.get('q'), 'důkaz');
  assert.equal(criteria.get('state'), 'draft');
  assert.equal(criteria.get('genre'), sample.genre);
  await checkWidth(author, 320);
  await press(author, 'Vymazat filtry');
  await author.waitForURL(stack.gateway + '/my/stories');
  await author.locator('a[href="/editor/' + id + '"]').click();
  await press(author, 'Publikovat příběh');
  await press(author, 'Publikovat');
  await visible(author, 'Příběh je publikovaný, jeho scény a rozhodnutí už nelze měnit.');
  assert.equal(await button(author, 'Smazat příběh').count(), 0);

  await player.goto(stack.gateway + '/catalog');
  await player.getByRole('searchbox').fill('důkaz');
  await press(player, 'Hledat');
  await player.getByRole('combobox', { name: /Žánr/ }).click();
  await player.getByRole('option', { name: sample.genre }).click();
  const card = player.locator('li').filter({ has: player.locator('a[href="/stories/' + id + '"]') });
  const start = () => card.getByRole('button', { name: /Začít hrát/ }).click();
  await start();
  await press(player, 'Vejít do kavárny');
  await follow(player, 'Uložit a odejít');
  await player.goto(stack.gateway + '/my-playthroughs');
  await follow(player, 'Pokračovat');
  await visible(player, example[1].content);
  await press(player, 'Požádat o prohlídku kuchyně');
  await press(player, 'Zdokumentovat nález a zavolat inspektorát');
  await visible(player, example[4].content);
  await follow(player, 'Přeskočit');
  assert.equal((await stack.daos.discovery.ratings.listByStory(id)).total, 0);
  await start();
  await press(player, 'Podívat se na hodnocení');
  await press(player, 'Ukázat účtenku číšníkovi');
  await press(player, 'Ochutnat nabízený zákusek');
  await visible(player, example[5].content);
  await visible(player, '100 %');
  await player.locator('label').filter({ hasText: '4 z 5 hvězdiček' }).first().click();
  await press(player, 'Odeslat hodnocení');
  await visible(player, 'Průměrné hodnocení: 4,0 z 5 (1 hodnocení)');

  const moderator = await pageFor('Moderator');
  await moderator.goto(stack.gateway + '/stories/' + id);
  await press(moderator, 'Smazat příběh');
  await press(moderator.getByRole('dialog'), 'Smazat');
  await moderator.waitForURL(stack.gateway + '/stories');
  await moderator.goto(stack.gateway + '/audit?storyId=' + id);
  await visible(moderator, 'story/delete');
  const record = await stack.auditLog().findOne({ operation: 'story/delete', entityId: id, result: 'success' });
  assert.deepEqual(record.detail, { sceneCount: 6, playthroughCount: 2, ratingCount: 1 });
  assert.equal(await stack.daos.story.stories.get(id), null);
});
