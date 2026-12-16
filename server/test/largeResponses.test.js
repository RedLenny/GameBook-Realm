import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { scenes as sample, story } from '../src/seed/ztracenyDukaz.js';
import { maxHistoryEntries } from '../src/services/gameplay/dao/playthroughDao.js';
import { expectError, expectOk, useStack } from './helpers/stack.js';

const stack = useStack('largeResponses');

test('an author can reopen a large draft one bounded page at a time without leaking scenes', async () => {
  const { stories, scenes } = stack.daos.story;
  const { id } = await stories.create({ name: 'Kronika', authorId: 'jan' });
  const content = 'Ž'.repeat(10000);
  const createdAt = new Date();
  const documents = Array.from({ length: 270 }, (_, i) => ({
    _id: new ObjectId(),
    storyId: new ObjectId(id),
    name: 'Scéna ' + i,
    type: i === 0 ? 'initial' : 'regular',
    content,
    decisions: [],
    createdAt,
    updatedAt: createdAt,
  }));
  await scenes.collection.insertMany(documents);
  const read = (offset, as = 'jan') => stack.get('/api/stories/story/get', { id, sceneOffset: offset }, { as });
  const ids = [];
  let offset = 0,
    requests = 0;
  do {
    const page = await expectOk(await read(offset));
    assert.equal(page.story.sceneCount, documents.length);
    assert.ok(page.sceneList.length && page.sceneList.length <= 250);
    assert.ok(Buffer.byteLength(JSON.stringify(page)) < 4 * 1024 * 1024);
    for (const scene of page.sceneList) {
      ids.push(scene.id);
      assert.equal(scene.content, content);
    }
    offset = page.nextSceneOffset;
    if (offset != null) assert.equal(offset, ids.length);
    requests++;
  } while (offset != null);
  assert.ok(requests > 1);
  assert.deepEqual(
    ids,
    documents.map((doc) => doc._id.toHexString()),
  );
  await expectError(await read(1, 'petr'), 404, 'storyNotFound');
  await expectError(await read(-1), 400, 'invalidDtoIn');
  const before = await expectOk(await read(0));
  const { id: sceneId, name, type } = before.sceneList[0];
  await expectOk(await stack.post('/api/stories/scene/update', { id: sceneId, name, content: 'Jiný text', type }));
  const after = await expectOk(await read(before.nextSceneOffset));
  assert.equal(before.story.sceneCount, after.story.sceneCount);
  assert.notEqual(before.story.updatedAt, after.story.updatedAt, 'the client can detect edits across pages');
  await stories.publish(id);
  const published = await expectOk(await read(2, 'petr'));
  assert.equal(published.story.sceneCount, documents.length);
  assert.equal(published.sceneList, undefined);
  const playable = await stack.clients.story.request('/internal/story/getPlayable?id=' + id + '&includeScenes=true');
  assert.equal(playable.sceneCount, documents.length);
  assert.equal(playable.nextSceneOffset, playable.sceneList.length);
  assert.equal(playable.sceneList[0].content, 'Jiný text');
  assert.ok(Buffer.byteLength(JSON.stringify(playable)) < 4 * 1024 * 1024);
});

test('the maximum allowed history can be read through the gateway in full', async () => {
  const { playthrough } = await expectOk(await stack.post('/api/playthroughs/start', { storyId: story.id }), 201);
  const step = {
    sceneId: new ObjectId(sample[0].id),
    decisionId: new ObjectId(sample[0].decisions[0].id),
    at: new Date(),
  };
  const id = playthrough.id;
  await stack.daos.gameplay.playthroughs.collection.updateOne(
    { _id: new ObjectId(id) },
    {
      $set: { history: Array(maxHistoryEntries).fill(step) },
    },
  );
  const body = await expectOk(await stack.get('/api/playthroughs/get', { id }));
  assert.equal(body.playthrough.history.length, maxHistoryEntries);
  assert.equal(body.playthrough.history.at(-1).decisionId, step.decisionId.toHexString());
  assert.equal(body.currentScene.id, sample[0].id);
  const { items } = await stack.daos.gameplay.playthroughs.listByPlayer('jan', { summaryOnly: true });
  assert.equal(items[0].id, id);
  assert.equal(items[0].history, undefined);
  assert.equal(items[0].visitedSceneIds, undefined);
  const list = await expectOk(await stack.get('/api/playthroughs/list'));
  assert.equal(list.itemList[0].currentSceneId, sample[0].id);
  await expectError(await stack.get('/api/playthroughs/get', { id }, { as: 'petr' }), 403, 'userNotAuthorized');
});
