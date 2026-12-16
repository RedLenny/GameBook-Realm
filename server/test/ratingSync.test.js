import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { story } from '../src/seed/ztracenyDukaz.js';
import { syncPublishedIndex } from '../src/services/discovery/syncIndex.js';
import { expectOk, useStack } from './helpers/stack.js';

const stack = useStack('ratingSync');
const storyId = story.id;
const update = '/internal/story/updateRating';

async function vote(as, stars) {
  let game = await expectOk(await stack.post('/playthrough/start', { storyId }, { as }), 201);
  const playthroughId = game.playthrough.id;
  while (game.playthrough.state === 'inProgress') {
    const decisionId = game.currentScene.decisionList[0].id;
    game = await expectOk(await stack.post('/playthrough/chooseDecision', { playthroughId, decisionId }, { as }));
  }
  return expectOk(await stack.post('/rating/create', { playthroughId, stars }, { as }), 201);
}

async function checkCopies(ratingCount, averageRating) {
  const saved = await stack.daos.story.stories.get(storyId);
  const indexed = await stack
    .db('discovery')
    .collection('storyIndex')
    .findOne({ _id: new ObjectId(storyId) });
  for (const copy of [saved, indexed]) {
    assert.equal(copy.ratingCount, ratingCount);
    assert.equal(copy.averageRating, averageRating);
    assert.equal(copy.state, 'published');
  }
  assert.equal(saved.updatedAt, new Date(story.updatedAt).toISOString());
  const mine = await expectOk(await stack.get('/story/list', {}, { as: story.authorId }));
  assert.equal(mine.itemList.find((item) => item.id === storyId).averageRating, averageRating);
}

test('published totals follow votes, recover after an outage and ignore older replies', async (t) => {
  const { storyIndex } = stack.daos.discovery;
  const { clients } = stack;
  const first = await vote('vera', 4);
  assert.deepEqual(first.uuAppErrorMap, {});
  await checkCopies(1, 4);
  const original = clients.story.request;
  const failed = t.mock.method(clients.story, 'request', (path, options) => {
    if (path === update) throw new Error('Ztracené oznámení');
    return original(path, options);
  });
  const second = await stack.quietly(() => vote('petr', 5));
  failed.mock.restore();
  assert.equal(second.averageRating, 4.5);
  assert.deepEqual(second.uuAppErrorMap.storyIndexUpdateFailed, { storyId });
  assert.equal((await stack.daos.story.stories.get(storyId)).ratingCount, 1);
  assert.equal((await expectOk(await stack.get('/story/search'))).itemList[0].averageRating, 4.5);
  await syncPublishedIndex(storyIndex, clients.story);
  await checkCopies(2, 4.5);

  const old = { storyId, averageRating: 4, ratingCount: 1 };
  const reply = await clients.story.request(update, { method: 'POST', body: old });
  assert.equal(reply.updated, false);
  await storyIndex.updateRating(old);
  await storyIndex.put(story);
  await checkCopies(2, 4.5);
  assert.equal((await stack.post('/story/updateRating', old)).status, 404);
  assert.equal((await fetch(stack.urls.story + update, { method: 'POST' })).status, 401);
});

test('rating refresh never changes the author or content and cannot target a draft', async () => {
  const draft = await stack.daos.story.stories.create({ name: 'Koncept', authorId: 'jan' });
  const post = (body) => stack.clients.story.request(update, { method: 'POST', body });
  await assert.rejects(post({ storyId: draft.id, ratingCount: 1, averageRating: 3 }), { code: 'storyNotPublished' });
  await assert.rejects(post({ storyId, ratingCount: -1, averageRating: 6 }), { code: 'invalidDtoIn' });
  assert.deepEqual(await stack.daos.story.stories.get(draft.id), draft);
});
