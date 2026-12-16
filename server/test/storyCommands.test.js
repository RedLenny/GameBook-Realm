import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import jwt from 'jsonwebtoken';
import { MongoClient, ObjectId } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { initDatabase } from '../src/db/init.js';
import { story as seedStory, scenes as seedScenes, AUTHOR_ID } from '../src/seed/ztracenyDukaz.js';
import { createAuditApp } from '../src/services/audit/app.js';
import { createDiscoveryApp } from '../src/services/discovery/app.js';
import { createStoryApp } from '../src/services/story/app.js';
import { createServiceClient } from '../src/shared/serviceClient.js';

// Supporting endpoints: story/get, story/list a interní story/getPlayable.
// Jan (autor seedu „Ztracený důkaz“) píše příběh, Petr je hráč.
const token = 'story-commands-test-service';
const sessionSecret = 'story-commands-test-session-secret';
const servers = [];
const clients = {};
const JAN = AUTHOR_ID;
const PETR = 'petr';
let mongo, client, gateway, storyUrl, daos;

const db = (name) => client.db('storyCmd_' + name);
async function serve(app) {
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}
async function service(name, factory) {
  const url = await serve(factory({ db: db(name), token, clients }));
  clients[name] = createServiceClient({ name, url, token });
  return url;
}
const cookie = (sub) =>
  'gr_session=' +
  jwt.sign({ sub }, sessionSecret, {
    algorithm: 'HS256',
    issuer: 'gamebook-realm-gateway',
    expiresIn: '5m',
  });
function call(path, { body, query, as = JAN } = {}) {
  const url = gateway + '/api/stories' + path + (query ? '?' + new URLSearchParams(query) : '');
  return fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { ...(body && { 'content-type': 'application/json' }), ...(as && { cookie: cookie(as) }) },
    ...(body && { body: JSON.stringify(body) }),
  });
}
async function expectError(res, status, code, details) {
  assert.equal(res.status, status);
  const error = await res.json();
  assert.equal(error.code, code);
  if (details) assert.deepEqual(error.details, details);
  return error;
}

// Koncept Jana se scénami podle potřeby testu.
async function draft({ authorId = JAN, name = 'Ztracený důkaz' } = {}) {
  return daos.story.stories.create({ name, genre: 'Detektivka', authorId });
}
const addScene = (storyId, name, type = 'regular') =>
  daos.story.scenes.create({
    storyId,
    name,
    content: `Text scény ${name}.`,
    type,
  });

before(async () => {
  mongo = await MongoMemoryServer.create();
  client = await new MongoClient(mongo.getUri()).connect();
  daos = await initDatabase(client, { seed: true, dbName: (name) => 'storyCmd_' + name });
  await service('audit', createAuditApp);
  storyUrl = await service('story', createStoryApp);
  await service('discovery', createDiscoveryApp);
  gateway = await serve(createApp({ clients, sessionConfig: { sessionSecret } }));
});
after(async () => {
  await Promise.all(
    servers.map(
      (server) =>
        new Promise((resolve) => {
          server.close(resolve);
          server.closeAllConnections();
        }),
    ),
  );
  await client?.close();
  await mongo?.stop();
});

// decision/create: test/decisionCreate.test.js

// ---------- story/get ----------

test('story/get returns the draft with its scenes only to the author', async () => {
  const story = await draft();
  const a = await addScene(story.id, 'A', 'initial');
  const b = await addScene(story.id, 'B', 'final');
  await daos.story.scenes.addDecision(a.id, { text: 'Do B', targetSceneId: b.id });

  const res = await call('/story/get', { query: { id: story.id } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
  const body = await res.json();
  assert.equal(body.story.id, story.id);
  assert.equal(body.story.state, 'draft');
  assert.equal(body.story.sceneCount, 2);
  assert.deepEqual(
    body.sceneList.map((scene) => [scene.name, scene.type, scene.decisions.length]),
    [
      ['A', 'initial', 1],
      ['B', 'final', 0],
    ],
  );
  assert.equal(body.sceneList[0].decisions[0].targetSceneId, b.id);

  // Cizí koncept se tváří jako neexistující.
  await expectError(await call('/story/get', { query: { id: story.id }, as: PETR }), 404, 'storyNotFound', {
    storyId: story.id,
  });
});

test('story/get shows a published story to any player without spoiling its scenes', async () => {
  const res = await call('/story/get', { query: { id: seedStory.id }, as: PETR });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.story.name, 'Ztracený důkaz');
  assert.equal(body.story.state, 'published');
  assert.equal(body.story.sceneCount, seedScenes.length);
  assert.equal(body.sceneList, undefined);

  const own = await (await call('/story/get', { query: { id: seedStory.id } })).json();
  assert.equal(own.sceneList.length, seedScenes.length);

  const unknown = new ObjectId().toHexString();
  await expectError(await call('/story/get', { query: { id: unknown } }), 404, 'storyNotFound');
  await expectError(await call('/story/get', { query: { id: 'abc' } }), 400, 'invalidDtoIn');
  await expectError(await call('/story/get', { query: { id: seedStory.id }, as: null }), 401, 'NOT_AUTHENTICATED');
});

// ---------- story/list ----------

test("story/list returns only the caller's stories, newest first, with scene counts and paging", async () => {
  const author = 'eva';
  const first = await draft({ authorId: author, name: 'První' });
  const second = await draft({ authorId: author, name: 'Druhý' });
  await addScene(second.id, 'Jediná scéna', 'initial');
  await daos.story.stories.update(first.id, { description: 'Upraveno později' });
  await draft({ authorId: 'someone-else', name: 'Cizí' });

  const res = await call('/story/list', { as: author });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(
    body.itemList.map((story) => [story.name, story.sceneCount]),
    [
      ['První', 0],
      ['Druhý', 1],
    ],
  );
  assert.deepEqual(body.pageInfo, { pageIndex: 0, pageSize: 20, total: 2 });
  assert.deepEqual(body.uuAppErrorMap, {});

  const page = await (
    await call('/story/list', { as: author, query: { 'pageInfo[pageIndex]': 1, 'pageInfo[pageSize]': 1 } })
  ).json();
  assert.deepEqual(
    page.itemList.map((story) => story.name),
    ['Druhý'],
  );
  assert.deepEqual(page.pageInfo, { pageIndex: 1, pageSize: 1, total: 2 });

  await daos.story.stories.publish(second.id);
  const published = await (await call('/story/list', { as: author, query: { state: 'published' } })).json();
  assert.deepEqual(
    published.itemList.map((story) => story.name),
    ['Druhý'],
  );

  await expectError(await call('/story/list', { as: author, query: { state: 'deleted' } }), 400, 'invalidDtoIn');
  await expectError(await call('/story/list', { as: author, query: { pageSize: 101 } }), 400, 'invalidDtoIn');
  await expectError(await call('/story/list', { as: null }), 401, 'NOT_AUTHENTICATED');
});

// ---------- story/getPlayable (interní) ----------

const internal = (query, headers = { 'x-service-token': token }) =>
  fetch(storyUrl + '/internal/story/getPlayable?' + new URLSearchParams(query), { headers });

test('story/getPlayable returns the scene count and the initial scene without decision targets', async () => {
  const res = await internal({ id: seedStory.id });
  assert.equal(res.status, 200);
  const [initial] = seedScenes;
  assert.deepEqual(await res.json(), {
    story: { id: seedStory.id, name: seedStory.name, state: 'published' },
    sceneCount: seedScenes.length,
    initialScene: {
      id: initial.id,
      name: initial.name,
      content: initial.content,
      type: 'initial',
      decisions: initial.decisions.map(({ id, text }) => ({ id, text })),
    },
  });
});

test('story/getPlayable can return every playable scene without destinations when requested', async () => {
  const body = await (await internal({ id: seedStory.id, includeScenes: true })).json();
  assert.equal(body.sceneCount, seedScenes.length);
  assert.deepEqual(
    body.sceneList.map(({ id }) => id),
    seedScenes.map(({ id }) => id),
  );
  assert.deepEqual(
    body.initialScene,
    body.sceneList.find(({ type }) => type === 'initial'),
  );
  assert.ok(!JSON.stringify(body).includes('targetSceneId'));
  const rest = await (await internal({ id: seedStory.id, includeScenes: true, sceneOffset: 2 })).json();
  assert.deepEqual(rest.sceneList, body.sceneList.slice(2));
  await expectError(await internal({ id: seedStory.id, includeScenes: 'other' }), 400, 'invalidDtoIn');
});

test('story/getPlayable hides draft content, reports unknown stories and is internal only', async () => {
  const story = await draft();
  await addScene(story.id, 'Tajná scéna', 'initial');
  const body = await (await internal({ id: story.id })).json();
  assert.deepEqual(body, { story: { id: story.id, name: story.name, state: 'draft' } });
  assert.deepEqual(await (await internal({ id: story.id, includeScenes: true })).json(), body);

  const unknown = new ObjectId().toHexString();
  await expectError(await internal({ id: unknown }), 404, 'storyNotFound', { storyId: unknown });
  assert.equal((await internal({ id: story.id }, {})).status, 401);
  assert.equal((await fetch(gateway + '/internal/story/getPlayable?id=' + story.id)).status, 404);
});

// scene/delete: test/sceneDelete.test.js, story/publish: test/storyPublish.test.js
