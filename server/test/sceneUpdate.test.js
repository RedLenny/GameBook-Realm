import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import jwt from 'jsonwebtoken';
import { MongoClient, ObjectId } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { parseAuthorities } from '../src/config.js';
import { createAuditApp } from '../src/services/audit/app.js';
import { createStoryApp } from '../src/services/story/app.js';
import { createSceneDao } from '../src/services/story/dao/sceneDao.js';
import { createStoryDao } from '../src/services/story/dao/storyDao.js';
import { createServiceClient } from '../src/shared/serviceClient.js';

// scene/update (UC Edit Scene): Jan opravuje scénu „Rozhovor v kavárně“ ve svém konceptu.
const token = 'scene-update-test-service';
const sessionSecret = 'scene-update-test-session-secret';
const servers = [];
const clients = {};
let mongo, client, gateway, stories, scenes;

async function serve(app) {
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}
async function service(name, factory) {
  const url = await serve(factory({ db: client.db('sceneUpdate_' + name), token, clients }));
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
function update(body, { as = 'jan' } = {}) {
  return fetch(gateway + '/api/stories/scene/update', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(as && { cookie: cookie(as) }) },
    body: JSON.stringify(body),
  });
}
// Test posílá všechna povinná pole a mění jen to, co potřebuje.
const full = (scene, changes = {}) => ({
  id: scene.id,
  name: scene.name,
  content: scene.content,
  type: scene.type,
  ...changes,
});
const draft = (authorId = 'jan') => stories.create({ name: 'Ztracený důkaz', genre: 'Detektivka', authorId });
const addScene = (storyId, overrides = {}) =>
  scenes.create({
    storyId,
    name: 'Rozhovor v kavárně',
    content: 'Číšník je nervózní a vyhýbá se odpovědím.',
    type: 'regular',
    ...overrides,
  });
const auditLog = () => client.db('sceneUpdate_audit').collection('auditLog');
async function expectError(res, status, code, details) {
  assert.equal(res.status, status);
  const error = await res.json();
  assert.equal(error.code, code);
  if (details) assert.deepEqual(error.details, details);
  return error;
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  client = await new MongoClient(mongo.getUri()).connect();
  stories = createStoryDao(client.db('sceneUpdate_story'));
  scenes = createSceneDao(client.db('sceneUpdate_story'));
  await scenes.ensureIndexes();
  await service('audit', createAuditApp);
  await service('story', createStoryApp);
  gateway = await serve(
    createApp({ clients, sessionConfig: { sessionSecret }, authorities: parseAuthorities('moderator') }),
  );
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

test("scene/update changes name, content and type of the author's draft scene and audits it", async () => {
  const story = await draft();
  const original = await addScene(story.id);
  const res = await update(
    full(original, { name: '  Rozhovor v hospodě ', content: 'Nový text scény.', type: 'initial' }),
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.uuAppErrorMap, {});
  assert.equal(body.scene.id, original.id);
  assert.equal(body.scene.name, 'Rozhovor v hospodě');
  assert.equal(body.scene.content, 'Nový text scény.');
  assert.equal(body.scene.type, 'initial');
  assert.equal(body.scene.createdAt, original.createdAt);
  assert.ok(body.scene.updatedAt >= original.updatedAt);

  const record = await auditLog().findOne({ entityId: original.id, result: 'success' });
  assert.equal(record.operation, 'scene/update');
  assert.equal(record.entityType, 'scene');
  assert.equal(record.storyId.toHexString(), story.id);
  assert.equal(record.actorId, 'jan');
  assert.deepEqual(record.detail, {
    changedFields: ['name', 'content', 'type'],
    previousType: 'regular',
    newType: 'initial',
  });
});

test('scene/update keeps decisions and lists only the really changed fields in the audit', async () => {
  const story = await draft();
  const source = await addScene(story.id);
  const target = await addScene(story.id, { name: 'Odchod' });
  await scenes.addDecision(source.id, { text: 'Odejít', targetSceneId: target.id });

  const res = await update(full(source, { content: 'Jen opravený text.' }));
  assert.equal(res.status, 200);
  const { scene } = await res.json();
  assert.equal(scene.name, 'Rozhovor v kavárně');
  assert.equal(scene.content, 'Jen opravený text.');
  assert.equal(scene.type, 'regular');
  assert.equal(scene.decisions.length, 1);
  const record = await auditLog().findOne({ entityId: source.id, result: 'success' });
  assert.deepEqual(record.detail, { changedFields: ['content'], previousType: 'regular', newType: 'regular' });
});

test('scene/update validates dtoIn', async () => {
  const story = await draft();
  const scene = await addScene(story.id);
  const invalid = [
    {},
    { id: scene.id },
    { name: scene.name, content: scene.content, type: scene.type },
    full(scene, { id: 'nope' }),
    full(scene, { name: '   ' }),
    full(scene, { name: 'x'.repeat(121) }),
    full(scene, { content: '' }),
    full(scene, { content: '   ' }),
    full(scene, { content: 'x'.repeat(10001) }),
    full(scene, { type: 'epilogue' }),
    full(scene, { expectedUpdatedAt: 'včera' }),
    { id: scene.id, name: scene.name, content: scene.content },
  ];
  for (const body of invalid) {
    await expectError(await update(body), 400, 'invalidDtoIn');
  }
  assert.equal((await scenes.get(scene.id)).name, 'Rozhovor v kavárně');
});

test('scene/update reports unsupported keys as a warning', async () => {
  const story = await draft();
  const scene = await addScene(story.id);
  const res = await update({ ...full(scene, { name: 'Nový název' }), storyId: story.id });
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).uuAppErrorMap, { unsupportedKeys: { unsupportedKeyList: ['storyId'] } });
});

test('scene/update requires a session', async () => {
  const story = await draft();
  const scene = await addScene(story.id);
  await expectError(await update(full(scene, { name: 'X' }), { as: null }), 401, 'NOT_AUTHENTICATED');
});

test('scene/update rejects other users, published stories and unknown scenes with an audit record', async () => {
  const story = await draft();
  const scene = await addScene(story.id);
  await expectError(await update(full(scene, { name: 'Cizí zásah' }), { as: 'petr' }), 403, 'userNotAuthorized', {
    id: scene.id,
  });
  const denied = await auditLog().findOne({ entityId: scene.id, actorId: 'petr' });
  assert.equal(denied.result, 'denied');
  assert.equal(denied.errorCode, 'userNotAuthorized');
  assert.equal((await scenes.get(scene.id)).name, 'Rozhovor v kavárně');

  await stories.publish(story.id);
  await expectError(await update(full(scene, { name: 'Pozdě' })), 409, 'storyNotEditable', {
    storyId: story.id,
    state: 'published',
  });
  assert.equal((await scenes.get(scene.id)).name, 'Rozhovor v kavárně');

  const missing = new ObjectId().toHexString();
  await expectError(await update(full(scene, { id: missing })), 404, 'sceneNotFound', { id: missing });
  const record = await auditLog().findOne({ entityId: missing });
  assert.equal(record.result, 'denied');
  assert.equal(record.errorCode, 'sceneNotFound');
});

test('scene/update reports a story that disappeared', async () => {
  const orphan = await addScene(new ObjectId().toHexString());
  await expectError(await update(full(orphan, { name: 'Sirotek' })), 404, 'storyNotFound', { storyId: orphan.storyId });
});

test('scene/update allows a second initial scene only after the first one stops being initial', async () => {
  const story = await draft();
  const first = await addScene(story.id, { name: 'Příchod', type: 'initial' });
  const other = await addScene(story.id, { name: 'Jiný začátek' });

  const denied = await update(full(other, { type: 'initial' }));
  await expectError(denied, 409, 'initialSceneAlreadyExists', { storyId: story.id, existingSceneId: first.id });
  assert.equal((await scenes.get(other.id)).type, 'regular');

  // Úvodní scéna se smí upravovat dál, když zůstane úvodní.
  assert.equal((await update(full(first, { name: 'Příchod do kavárny' }))).status, 200);

  assert.equal((await update(full(first, { type: 'regular' }))).status, 200);
  assert.equal((await update(full(other, { type: 'initial' }))).status, 200);
  assert.equal((await scenes.getInitial(story.id)).id, other.id);
});

test('scene/update does not turn a scene with decisions into a final scene', async () => {
  const story = await draft();
  const source = await addScene(story.id);
  const target = await addScene(story.id, { name: 'Odchod', type: 'final' });
  await scenes.addDecision(source.id, { text: 'Odejít', targetSceneId: target.id });

  await expectError(await update(full(source, { type: 'final' })), 409, 'finalSceneHasDecisions', {
    id: source.id,
    decisionCount: 1,
  });
  assert.equal((await scenes.get(source.id)).type, 'regular');
  const record = await auditLog().findOne({ entityId: source.id, errorCode: 'finalSceneHasDecisions' });
  assert.equal(record.result, 'denied');

  // Koncová scéna bez rozhodnutí jde změnit na běžnou i zpět.
  assert.equal((await update(full(target, { type: 'regular' }))).status, 200);
  assert.equal((await update(full(target, { type: 'final' }))).status, 200);
});

test('scene/update accepts only one of two edits based on the same scene version', async () => {
  const story = await draft();
  const scene = await addScene(story.id);
  const edit = (content) => full(scene, { content, expectedUpdatedAt: scene.updatedAt });
  const replies = await Promise.all([update(edit('První text.')), update(edit('Druhý text.'))]);
  const [accepted, denied] = replies.sort((a, b) => a.status - b.status);
  assert.equal(accepted.status, 200);
  await expectError(denied, 409, 'sceneChanged', { id: scene.id });
  const { scene: saved } = await accepted.json();
  assert.ok(saved.updatedAt > scene.updatedAt);
  assert.deepEqual(await scenes.get(scene.id), saved);
  const record = await auditLog().findOne({ entityId: scene.id, errorCode: 'sceneChanged' });
  assert.equal(record.result, 'denied');

  // Cizí uživatel se nedozví, zda je jeho verze aktuální.
  await expectError(await update(edit('Cizí text.'), { as: 'petr' }), 403, 'userNotAuthorized');
  await stories.publish(story.id);
  await expectError(await update(edit('Pozdní změna.')), 409, 'storyNotEditable');
});

test('scene/update checks the version in the database even for writes in the same millisecond', async () => {
  const story = await draft();
  const scene = await addScene(story.id);
  const options = { now: new Date(scene.updatedAt), expectedUpdatedAt: scene.updatedAt };
  const saved = await scenes.update(scene.id, { content: 'Nový text.' }, options);
  assert.ok(saved.updatedAt > scene.updatedAt);
  assert.equal(await scenes.update(scene.id, { content: 'Zastaralý text.' }, options), null);
  assert.deepEqual(await scenes.get(scene.id), saved);
});

test('scene/update turns a scene into final only if no decision appears in between', async () => {
  const story = await draft();
  const source = await addScene(story.id);
  const target = await addScene(story.id, { name: 'Odchod' });
  // Simulace souběhu: DAO zamítne změnu na „final“, když rozhodnutí přibylo po kontrole v příkazu.
  await scenes.addDecision(source.id, { text: 'Odejít', targetSceneId: target.id });
  assert.equal(await scenes.update(source.id, { type: 'final' }), null);
  assert.equal((await scenes.get(source.id)).type, 'regular');
});

// ---------- Sprint 2 testing: profiles in the audit log and database failures ----------

test('scene/update: Authorities do not edit foreign drafts and the audit records their real profiles', async () => {
  const story = await draft();
  const scene = await addScene(story.id);
  await expectError(await update(full(scene, { name: 'Moderace' }), { as: 'moderator' }), 403, 'userNotAuthorized', {
    id: scene.id,
  });
  const denied = await auditLog().findOne({ entityId: scene.id, actorId: 'moderator' });
  assert.deepEqual(denied.actorProfiles, ['Users', 'Authorities']);
  assert.equal((await scenes.get(scene.id)).name, 'Rozhovor v kavárně');
});

test('scene/update maps a database failure to sceneUpdateFailed and audits the error', async () => {
  const story = await draft();
  const scene = await addScene(story.id);
  const real = client.db('sceneUpdate_story');
  const failingScenes = new Proxy(real.collection('scenes'), {
    get: (target, key) =>
      key === 'findOneAndUpdate'
        ? async () => {
            throw new Error('connection reset');
          }
        : (Reflect.get(target, key).bind?.(target) ?? Reflect.get(target, key)),
  });
  const url = await serve(
    createStoryApp({
      db: { collection: (name) => (name === 'scenes' ? failingScenes : real.collection(name)) },
      token,
      clients,
    }),
  );
  const original = console.error;
  console.error = () => {};
  let res;
  try {
    res = await fetch(url + '/api/stories/scene/update', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-service-token': token, 'x-player-id': 'jan' },
      body: JSON.stringify(full(scene, { name: 'Nový název' })),
    });
  } finally {
    console.error = original;
  }
  await expectError(res, 500, 'sceneUpdateFailed', { id: scene.id });
  const record = await auditLog().findOne({ entityId: scene.id, result: 'error' });
  assert.equal(record.errorCode, 'sceneUpdateFailed');
  assert.equal((await scenes.get(scene.id)).name, 'Rozhovor v kavárně');
});
