import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { story as seedStory, scenes as seedScenes, AUTHOR_ID } from '../src/seed/ztracenyDukaz.js';
import { maxHistoryEntries } from '../src/services/gameplay/dao/playthroughDao.js';
import { expectError, expectOk, MODERATOR, useStack } from './helpers/stack.js';

// Supporting endpoints – testing (BE): story/get, story/list, playthrough/chooseDecision,
// playthrough/list a ochrana všech veřejných příkazů session v gateway.
const stack = useStack('supporting');
const JAN = AUTHOR_ID;
const PETR = 'petr';
const [s1001, s1002, s1003, , s1005] = seedScenes;

const storyGet = (id, as) => stack.get('/api/stories/story/get', { id }, { as });
const start = (as, body = {}) => stack.post('/api/playthroughs/start', { storyId: seedStory.id, ...body }, { as });
const choose = (playthroughId, decisionId, as) =>
  stack.post('/api/playthroughs/chooseDecision', { playthroughId, decisionId }, { as });
const started = async (as) => (await expectOk(await start(as), 201)).playthrough;
const playthroughs = () => stack.db('gameplay').collection('playthroughs');

// ---------- story/get ----------

test('story/get: Authorities read a foreign draft with its scenes (moderation), other players do not see it', async () => {
  const draft = await stack.daos.story.stories.create({ name: 'Rozepsaný příběh', authorId: JAN });
  await stack.daos.story.scenes.create({ storyId: draft.id, name: 'Začátek', content: 'Text', type: 'initial' });

  const moderated = await expectOk(await storyGet(draft.id, MODERATOR));
  assert.equal(moderated.story.state, 'draft');
  assert.equal(moderated.story.sceneCount, 1);
  assert.deepEqual(
    moderated.sceneList.map(({ name }) => name),
    ['Začátek'],
  );
  await expectError(await storyGet(draft.id, PETR), 404, 'storyNotFound', { storyId: draft.id });
});

test('story/get: the author and Authorities get scenes of a published story, players only their count', async () => {
  const player = await expectOk(await storyGet(seedStory.id, PETR));
  assert.equal(player.sceneList, undefined);
  assert.equal(player.story.sceneCount, seedScenes.length);
  for (const reader of [JAN, MODERATOR]) {
    const full = await expectOk(await storyGet(seedStory.id, reader));
    assert.equal(full.sceneList.length, seedScenes.length);
  }
});

test('story/get and story/list are read-only and not audited', async () => {
  const before = await stack.auditLog().countDocuments();
  await expectOk(await storyGet(seedStory.id, PETR));
  await expectOk(await stack.get('/api/stories/story/list', {}, { as: JAN }));
  assert.equal(await stack.auditLog().countDocuments(), before);
});

// ---------- story/list ----------

test("story/list returns only the caller's stories, also for Authorities", async () => {
  const own = await stack.daos.story.stories.create({ name: 'Moderátorův příběh', authorId: MODERATOR });
  const list = await expectOk(await stack.get('/api/stories/story/list', {}, { as: MODERATOR }));
  assert.deepEqual(
    list.itemList.map(({ id }) => id),
    [own.id],
  );
  assert.equal(list.pageInfo.total, 1);
  const empty = await expectOk(await stack.get('/api/stories/story/list', {}, { as: 'nobody' }));
  assert.deepEqual(empty, { itemList: [], pageInfo: { pageIndex: 0, pageSize: 20, total: 0 }, uuAppErrorMap: {} });
});

// ---------- playthrough/chooseDecision ----------

test('chooseDecision saves progress without an audit record per step and audits playthrough/finish', async () => {
  const { id } = await started('petr-finish');
  const step = await expectOk(await choose(id, s1001.decisions[1].id, 'petr-finish'));
  assert.equal(step.playthrough.currentSceneId, s1003.id);
  assert.equal(step.playthrough.state, 'inProgress');
  assert.equal(await stack.auditLog().countDocuments({ entityId: id, operation: 'playthrough/chooseDecision' }), 0);

  const done = await expectOk(await choose(id, s1003.decisions[0].id, 'petr-finish'));
  assert.equal(done.playthrough.state, 'finished');
  assert.equal(done.currentScene.id, s1005.id);
  const finish = await stack.auditLog().findOne({ entityId: id, operation: 'playthrough/finish' });
  assert.equal(finish.result, 'success');
  assert.equal(finish.entityType, 'playthrough');
  assert.equal(finish.storyId.toHexString(), seedStory.id);
  assert.deepEqual(finish.detail, { finalSceneId: s1005.id, decisionCount: 2 });

  const stored = await stack.daos.gameplay.playthroughs.get(id);
  assert.deepEqual(
    stored.history.map(({ sceneId, decisionId }) => [sceneId, decisionId]),
    [
      [s1001.id, s1001.decisions[1].id],
      [s1003.id, s1003.decisions[0].id],
    ],
  );
});

test('chooseDecision rejects foreign, finished, abandoned and unknown playthroughs and decisions', async () => {
  const { id } = await started('karel');
  const denied = await expectError(await choose(id, s1001.decisions[0].id, PETR), 403, 'userNotAuthorized', {
    playthroughId: id,
  });
  assert.ok(denied);
  const record = await stack.auditLog().findOne({ entityId: id, actorId: PETR });
  assert.equal(record.result, 'denied');

  await expectError(await choose(id, s1002.decisions[0].id, 'karel'), 404, 'decisionNotFound');
  const unknown = new ObjectId().toHexString();
  await expectError(await choose(unknown, s1001.decisions[0].id, 'karel'), 404, 'playthroughNotFound', {
    playthroughId: unknown,
  });

  await expectOk(await start('karel', { restart: true }), 201);
  await expectError(await choose(id, s1001.decisions[0].id, 'karel'), 409, 'playthroughNotInProgress', {
    playthroughId: id,
    state: 'abandoned',
  });
});

test('chooseDecision stops at the history limit of the data model', async () => {
  const { id } = await started('looper');
  const entry = { sceneId: new ObjectId(s1001.id), decisionId: new ObjectId(s1001.decisions[0].id), at: new Date() };
  await playthroughs().updateOne(
    { _id: new ObjectId(id) },
    { $set: { history: Array(maxHistoryEntries).fill(entry) } },
  );
  await expectError(await choose(id, s1001.decisions[0].id, 'looper'), 409, 'historyLimitExceeded', {
    playthroughId: id,
    maxHistoryEntries,
  });
});

test('chooseDecision validates dtoIn and requires a session', async () => {
  const { id } = await started('validator');
  await expectError(
    await stack.post('/api/playthroughs/chooseDecision', { playthroughId: id }, { as: 'validator' }),
    400,
    'invalidDtoIn',
  );
  await expectError(await choose('abc', s1001.decisions[0].id, 'validator'), 400, 'invalidDtoIn');
  await expectError(await choose(id, s1001.decisions[0].id, null), 401, 'NOT_AUTHENTICATED');
});

test('a playthrough saved in the old format (decisionHistory) continues and is migrated', async () => {
  const { id } = await started('legacy');
  const _id = new ObjectId(id);
  await playthroughs().updateOne(
    { _id },
    {
      $set: {
        currentSceneId: new ObjectId(s1002.id),
        decisionHistory: [
          { sceneId: new ObjectId(s1001.id), decisionId: new ObjectId(s1001.decisions[0].id), decidedAt: new Date() },
        ],
      },
      $unset: { history: '' },
    },
  );
  const read = await expectOk(await stack.get('/api/playthroughs/get', { id }, { as: 'legacy' }));
  assert.equal(read.playthrough.history.length, 1);
  await expectOk(await choose(id, s1002.decisions[0].id, 'legacy'));
  const stored = await playthroughs().findOne({ _id });
  assert.equal(stored.decisionHistory, undefined);
  assert.deepEqual(
    stored.history.map(({ sceneId }) => sceneId.toHexString()),
    [s1001.id, s1002.id],
  );
  assert.ok(stored.history.every(({ at }) => at instanceof Date));
});

// ---------- playthrough/list ----------

test('playthrough/list hides abandoned playthroughs and filters finished ones', async () => {
  const player = 'lister';
  const first = await started(player);
  const second = (await expectOk(await start(player, { restart: true }), 201)).playthrough;
  const list = await expectOk(await stack.get('/api/playthroughs/list', {}, { as: player }));
  assert.deepEqual(
    list.itemList.map(({ id }) => id),
    [second.id],
  );
  assert.ok(!list.itemList.some(({ id }) => id === first.id));
  const finished = await expectOk(await stack.get('/api/playthroughs/list', { state: 'finished' }, { as: player }));
  assert.deepEqual(finished.itemList, []);
  await expectError(
    await stack.get('/api/playthroughs/list', { state: 'abandoned' }, { as: player }),
    400,
    'invalidDtoIn',
  );
});

// ---------- gateway ----------

// Regression for the merge of PR #2 and #3: a public command missing from the gateway's session
// list answered 401 for every user (no x-player-id reached the service). Every command the services
// mount on their public router has to require a session at the gateway, and work with one.
test('every public command of the services requires a session at the gateway', async () => {
  const prefixes = { story: '/api/stories', gameplay: '/api/playthroughs', discovery: '/api/discovery' };
  const routes = [];
  for (const [service, prefix] of Object.entries(prefixes)) {
    const dir = new URL(`../src/services/${service}/`, import.meta.url);
    const app = await readFile(new URL('app.js', dir), 'utf8');
    const sources = [app];
    for (const file of await readdir(new URL('commands/', dir))) {
      const source = await readFile(new URL(`commands/${file}`, dir), 'utf8');
      // Commands mounted on the internal router (mountX(internal, …)) are not public.
      const [, mount] = source.match(/export function (mount\w+)\(/) ?? [];
      if (mount && new RegExp(`${mount}\\(internal\\b`).test(app)) continue;
      sources.push(source);
    }
    for (const source of sources) {
      for (const [, method, path] of source.matchAll(/\brouter\.(get|post)\(\s*['"]([^'"]+)['"]/g)) {
        routes.push({ method: method.toUpperCase(), url: prefix + path });
      }
    }
  }
  assert.ok(routes.length >= 21, `found ${routes.length} public commands`);
  for (const { method, url } of routes) {
    const anonymous = await fetch(stack.gateway + url, {
      method,
      ...(method === 'POST' && { headers: { 'content-type': 'application/json' }, body: '{}' }),
    });
    assert.equal(anonymous.status, 401, `${method} ${url} without a session`);
    const signedIn = await fetch(stack.gateway + url, {
      method,
      headers: { cookie: stack.cookie(PETR), ...(method === 'POST' && { 'content-type': 'application/json' }) },
      ...(method === 'POST' && { body: '{}' }),
    });
    assert.notEqual(signedIn.status, 401, `${method} ${url} with a session`);
    const alias = url
      .replace('/api/stories/', '/')
      .replace('/api/discovery/', '/')
      .replace('/api/playthroughs/', '/playthrough/');
    const guest = await fetch(stack.gateway + alias, { method });
    assert.equal(guest.status, 401, `${method} ${alias} without a session`);
    const authenticated = await fetch(stack.gateway + alias, {
      method,
      headers: { cookie: stack.cookie(PETR), ...(method === 'POST' && { 'content-type': 'application/json' }) },
      ...(method === 'POST' && { body: '{}' }),
    });
    assert.equal(authenticated.status, signedIn.status, `${method} ${alias} with a session`);
  }
});
