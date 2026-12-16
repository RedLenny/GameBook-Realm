import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { after, before, test } from 'node:test';
import jwt from 'jsonwebtoken';
import { MongoClient, ObjectId } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { initDatabase } from '../src/db/init.js';
import { story as seedStory, scenes as seedScenes } from '../src/seed/ztracenyDukaz.js';
import { createAuditApp } from '../src/services/audit/app.js';
import { createGameplayApp } from '../src/services/gameplay/app.js';
import { defaultSceneTimeoutMs } from '../src/services/gameplay/commands/playthroughGet.js';
import { createStoryApp } from '../src/services/story/app.js';
import { createServiceClient } from '../src/shared/serviceClient.js';

// playthrough/get: the player reloads the play screen and gets the current scene and its decisions.
const token = 'playthrough-get-test-service';
const sessionSecret = 'playthrough-get-test-session-secret';
const prefix = 'playthroughget_';
const servers = [];
const clients = {};
const [s1001, s1002, s1003, , s1005] = seedScenes;
let mongo, client, gateway, storyUrl;

const db = (name) => client.db(prefix + name);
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
const headers = (as) => ({ 'content-type': 'application/json', ...(as && { cookie: cookie(as) }) });
const post = (path, body, as) =>
  fetch(gateway + path, { method: 'POST', headers: headers(as), body: JSON.stringify(body) });
const get = (id, as) => fetch(`${gateway}/api/playthroughs/get?id=${id}`, { headers: headers(as) });
const scene = ({ id, name, content, type, decisions }) => ({
  id,
  name,
  content,
  type,
  decisionList: decisions.map(({ id: decisionId, text }) => ({ id: decisionId, text })),
});
async function expectError(res, status, code) {
  assert.equal(res.status, status);
  const error = await res.json();
  assert.equal(error.code, code);
  return error;
}
async function start(as, body = {}) {
  const res = await post('/api/playthroughs/start', { storyId: seedStory.id, ...body }, as);
  assert.equal(res.status, 201);
  return res.json();
}
async function choose(playthroughId, decisionId, as) {
  const res = await post('/api/playthroughs/chooseDecision', { playthroughId, decisionId }, as);
  assert.equal(res.status, 200);
  return res.json();
}
async function read(id, as) {
  const res = await get(id, as);
  assert.equal(res.status, 200);
  return res.json();
}
const playthroughs = () => db('gameplay').collection('playthroughs');

before(async () => {
  mongo = await MongoMemoryServer.create();
  client = await new MongoClient(mongo.getUri()).connect();
  await initDatabase(client, { seed: true, dbName: (name) => prefix + name });
  await service('audit', createAuditApp);
  storyUrl = await service('story', createStoryApp);
  await service('gameplay', createGameplayApp);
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

test('playthrough/get returns the same scene and progress as playthrough/start', async () => {
  const started = await start('reader');
  const body = await read(started.playthrough.id, 'reader');

  assert.deepEqual(body.currentScene, started.currentScene);
  assert.deepEqual(body.currentScene, scene(s1001));
  assert.ok(body.currentScene.decisionList.every((decision) => !('targetSceneId' in decision)));
  assert.deepEqual(body.progress, started.progress);
  assert.deepEqual(body.uuAppErrorMap, {});
  const { updatedAt, ...playthrough } = body.playthrough;
  assert.deepEqual(playthrough, { ...started.playthrough, history: [], finishedAt: null });
  assert.ok(updatedAt);
});

test('playthrough/get follows decisions and shows the final scene without decisions', async () => {
  const {
    playthrough: { id },
  } = await start('follower');
  await choose(id, s1001.decisions[0].id, 'follower');
  let body = await read(id, 'follower');
  assert.equal(body.playthrough.currentSceneId, s1002.id);
  assert.deepEqual(body.currentScene, scene(s1002));
  assert.deepEqual(body.progress, { visitedSceneCount: 2, totalSceneCount: 6, percent: 33 });
  assert.deepEqual(
    body.playthrough.history.map(({ sceneId, decisionId }) => [sceneId, decisionId]),
    [[s1001.id, s1001.decisions[0].id]],
  );
  assert.ok(body.playthrough.history[0].at);

  await choose(id, s1002.decisions[1].id, 'follower');
  await choose(id, s1003.decisions[0].id, 'follower');
  body = await read(id, 'follower');
  assert.equal(body.playthrough.state, 'finished');
  assert.ok(body.playthrough.finishedAt);
  assert.deepEqual(body.currentScene, scene(s1005));
  assert.deepEqual(body.currentScene.decisionList, []);
});

test('a finished playthrough reopens its ending without fetching decisions from Story', async (t) => {
  const who = 'end-reader';
  const {
    playthrough: { id },
  } = await start(who);
  await choose(id, s1001.decisions[0].id, who);
  await choose(id, s1002.decisions[1].id, who);
  const completed = await choose(id, s1003.decisions[0].id, who);
  const unavailable = t.mock.method(clients.story, 'request', async () => {
    throw new Error('Offline');
  });
  const result = await read(id, who);
  assert.deepEqual(result.currentScene, completed.currentScene);
  assert.deepEqual(result.progress, completed.progress);
  assert.equal(unavailable.mock.callCount(), 0);
  await playthroughs().updateOne({ _id: new ObjectId(id) }, { $unset: { ending: '' } });
  t.mock.method(console, 'error', () => {});
  const legacy = await read(id, who);
  assert.equal(legacy.playthrough.state, 'finished');
  assert.deepEqual(legacy.currentScene.decisionList, []);
  assert.ok(legacy.uuAppErrorMap.sceneLoadFailed);
});

test('an abandoned playthrough returns playthroughAbandoned, the new one is readable', async () => {
  const first = await start('restarter');
  const second = await start('restarter', { restart: true });
  await expectError(await get(first.playthrough.id, 'restarter'), 409, 'playthroughAbandoned');
  assert.equal((await read(second.playthrough.id, 'restarter')).playthrough.state, 'inProgress');
});

test('reading does not change the playthrough and is not audited', async () => {
  const {
    playthrough: { id },
  } = await start('quiet');
  const before = await playthroughs().findOne({ _id: new ObjectId(id) });
  await read(id, 'quiet');
  await read(id, 'quiet');
  assert.deepEqual(await playthroughs().findOne({ _id: new ObjectId(id) }), before);
  assert.equal(await db('audit').collection('auditLog').countDocuments({ operation: 'playthrough/get' }), 0);
});

test('playthrough/get checks the session, dtoIn and the owner', async () => {
  const {
    playthrough: { id },
  } = await start('owner');
  await expectError(await get(id, null), 401, 'NOT_AUTHENTICATED');
  await expectError(await get('abc', 'owner'), 400, 'invalidDtoIn');
  await expectError(await fetch(`${gateway}/api/playthroughs/get`, { headers: headers('owner') }), 400, 'invalidDtoIn');
  assert.deepEqual((await expectError(await get(id, 'intruder'), 403, 'userNotAuthorized')).details, { id });
  const unknown = new ObjectId().toHexString();
  assert.deepEqual((await expectError(await get(unknown, 'owner'), 404, 'playthroughNotFound')).details, {
    id: unknown,
  });
});

test('a missing current scene or story returns storyUnavailable', async () => {
  const {
    playthrough: { id },
  } = await start('lost');
  const missingScene = new ObjectId();
  await playthroughs().updateOne({ _id: new ObjectId(id) }, { $set: { currentSceneId: missingScene } });
  const error = await expectError(await get(id, 'lost'), 404, 'storyUnavailable');
  assert.deepEqual(error.details, { storyId: seedStory.id, currentSceneId: missingScene.toHexString() });

  const { playthrough: other } = await start('orphan');
  await playthroughs().updateOne({ _id: new ObjectId(other.id) }, { $set: { storyId: new ObjectId() } });
  await expectError(await get(other.id, 'orphan'), 404, 'storyUnavailable');
});

test('Story Service outage maps to sceneLoadFailed', async () => {
  const {
    playthrough: { id },
  } = await start('outage');
  const deadStory = createServiceClient({ name: 'story', url: 'http://127.0.0.1:1', token, timeoutMs: 500 });
  const gameplayUrl = await serve(
    createGameplayApp({ db: db('gameplay'), token, clients: { story: deadStory, audit: clients.audit } }),
  );
  const original = console.error;
  console.error = () => {};
  try {
    const res = await fetch(`${gameplayUrl}/api/playthroughs/get?id=${id}`, {
      headers: { 'x-service-token': token, 'x-player-id': 'outage' },
    });
    await expectError(res, 503, 'sceneLoadFailed');
  } finally {
    console.error = original;
  }
});

test('the internal getScene command accepts only service calls', async () => {
  const query = new URLSearchParams({ storyId: seedStory.id, sceneId: s1001.id });
  const res = await fetch(`${storyUrl}/internal/playthrough/getScene?${query}`);
  assert.equal(res.status, 401);
});

test('a Story Service that accepts the connection and never answers ends as sceneLoadFailed through the gateway', async () => {
  // Accepts TCP connections and never sends a response.
  const sockets = new Set();
  const silent = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  silent.listen(0, '127.0.0.1');
  await once(silent, 'listening');
  try {
    const {
      playthrough: { id },
    } = await start('silent');
    // The scene lookup keeps its own shorter deadline even when the gateway waits longer.
    const hangingStory = createServiceClient({
      name: 'story',
      url: `http://127.0.0.1:${silent.address().port}`,
      token,
    });
    const gameplayUrl = await serve(
      createGameplayApp({ db: db('gameplay'), token, clients: { story: hangingStory, audit: clients.audit } }),
    );
    const gameplay = createServiceClient({ name: 'gameplay', url: gameplayUrl, token });
    const viaGateway = await serve(createApp({ clients: { ...clients, gameplay }, sessionConfig: { sessionSecret } }));

    const original = console.error;
    console.error = () => {};
    const started = Date.now();
    try {
      const res = await fetch(`${viaGateway}/api/playthroughs/get?id=${id}`, { headers: headers('silent') });
      await expectError(res, 503, 'sceneLoadFailed');
    } finally {
      console.error = original;
    }
    const elapsed = Date.now() - started;
    assert.ok(elapsed >= defaultSceneTimeoutMs - 50, `answered after ${elapsed} ms`);
    assert.ok(elapsed < 3000, `scene error took ${elapsed} ms`);
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => silent.close(resolve));
  }
});

test('a call can shorten the service timeout but never extend it', async () => {
  const sockets = new Set();
  const silent = createServer((socket) => sockets.add(socket));
  silent.listen(0, '127.0.0.1');
  await once(silent, 'listening');
  const url = `http://127.0.0.1:${silent.address().port}`;
  try {
    const short = createServiceClient({ name: 'silent', url, token, timeoutMs: 100 });
    let started = Date.now();
    await assert.rejects(short.request('/x', { timeoutMs: 5000 }), { code: 'SERVICE_TIMEOUT' });
    assert.ok(Date.now() - started < 1000);

    const long = createServiceClient({ name: 'silent', url, token, timeoutMs: 5000 });
    started = Date.now();
    await assert.rejects(long.request('/x', { timeoutMs: 100 }), { code: 'SERVICE_TIMEOUT' });
    assert.ok(Date.now() - started < 1000);

    await assert.rejects(long.request('/x', { timeoutMs: 0 }), /Invalid call timeout/);
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => silent.close(resolve));
  }
});
