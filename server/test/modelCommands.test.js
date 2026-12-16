import assert from 'node:assert/strict';
import { test } from 'node:test';
import { story, scenes, AUTHOR_ID } from '../src/seed/ztracenyDukaz.js';
import { expectError, expectOk, MODERATOR, useStack } from './helpers/stack.js';

const stack = useStack('modelCommands');

test('model commands use the same sessions, roles, data and audit history as the existing application', async () => {
  await expectError(await stack.get('/story/search', {}, { as: null }), 401, 'NOT_AUTHENTICATED');
  await expectError(
    await stack.post('/playthrough/start', { storyId: story.id }, { as: null }),
    401,
    'NOT_AUTHENTICATED',
  );
  await expectError(await stack.get('/audit/list'), 403, 'userNotAuthorized');
  await expectError(await stack.post('/story/delete', { id: story.id }), 403, 'userNotAuthorized');
  const results = await expectOk(await stack.get('/story/search', { query: 'důkaz' }));
  assert.equal(results.itemList[0].id, story.id);
  const started = await expectOk(await stack.post('/playthrough/start', { storyId: story.id }), 201);
  const id = started.playthrough.id;
  const listed = await expectOk(await stack.get('/playthrough/list'));
  assert.equal(listed.itemList[0].id, id);
  const resumed = await expectOk(await stack.get('/playthrough/get', { id }));
  assert.deepEqual(resumed, await expectOk(await stack.get('/api/playthroughs/get', { id })));
  await expectError(await stack.post('/rating/create', { playthroughId: id, stars: 4 }), 409, 'playthroughNotFinished');
  const audit = await expectOk(await stack.get('/audit/list', { storyId: story.id }, { as: MODERATOR }));
  assert.ok(audit.itemList.some((item) => item.operation === 'playthrough/start'));
  await expectError(
    await stack.post('/story/publish', { storyId: story.id }, { as: AUTHOR_ID }),
    409,
    'storyNotConcept',
  );
  await expectError(await stack.post('/scene/delete', { id: scenes[1].id }, { as: AUTHOR_ID }), 409, 'storyPublished');
  await expectError(
    await stack.post('/api/stories/scene/delete', { id: scenes[1].id }, { as: AUTHOR_ID }),
    409,
    'storyNotEditable',
  );
  assert.equal((await stack.post('/story/confirmDeletion', {})).status, 404);
  assert.equal((await stack.post('/audit/create', {})).status, 404);
});

test('the model load error keeps the same HTTP status and the saved game', async (t) => {
  const started = await expectOk(await stack.post('/playthrough/start', { storyId: story.id }, { as: 'eva' }), 201);
  const id = started.playthrough.id;
  t.mock.method(stack.clients.story, 'request', async () => {
    throw new Error('Offline');
  });
  await stack.quietly(async () => {
    await expectError(await stack.get('/playthrough/get', { id }, { as: 'eva' }), 503, 'playthroughLoadFailed');
    await expectError(await stack.get('/api/playthroughs/get', { id }, { as: 'eva' }), 503, 'sceneLoadFailed');
  });
  assert.equal((await stack.daos.gameplay.playthroughs.get(id)).currentSceneId, started.currentScene.id);
});

test('database readiness is optional and detects a failed read without exposing records or internal errors', async (t) => {
  const endpoint = stack.gateway + '/api/ready?database=true';
  const healthy = await expectOk(await fetch(endpoint));
  assert.deepEqual(Object.keys(healthy.services).sort(), ['audit', 'discovery', 'gameplay', 'story']);
  const db = stack.daos.story.stories.collection;
  const original = Object.getPrototypeOf(db).findOne;
  t.mock.method(Object.getPrototypeOf(db), 'findOne', function (filter, options) {
    if (this.collectionName === 'stories') throw new Error('Private connection detail');
    return original.call(this, filter, options);
  });
  const result = await expectError(await fetch(endpoint), 503, 'DEPENDENCY_UNAVAILABLE');
  assert.deepEqual(result.details.story, { status: 'unavailable', code: 'DATABASE_UNAVAILABLE' });
  assert.equal(JSON.stringify(result).includes('Private connection detail'), false);
  await expectOk(await fetch(stack.gateway + '/api/ready'));
  assert.equal((await fetch(stack.urls.story + '/internal/database')).status, 401);
});
