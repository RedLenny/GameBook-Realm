import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { ObjectId } from 'mongodb';
import { expectError, expectOk, MODERATOR, useStack } from './helpers/stack.js';

const stack = useStack('storyDelete', { seed: false });
const draft = async (input = {}) =>
  (
    await expectOk(
      await stack.post('/api/stories/story/create', {
        name: 'Kontrola v kavárně',
        ...input,
      }),
      201,
    )
  ).story;

const remove = (id, as = MODERATOR) => stack.post('/api/stories/story/delete', { id }, { as });
const removeDraft = (id, as = 'jan') => stack.post('/api/stories/story/deleteDraft', { id }, { as });
const read = (id, as = 'jan') => stack.get('/api/stories/story/get', { id }, { as });
const createScene = (storyId, type) => stack.daos.story.scenes.create({ storyId, type, name: type, content: 'Text.' });
const play = (storyId, as) => stack.post('/api/playthroughs/start', { storyId }, { as });
const seen = async (id) => {
  const catalogue = await expectOk(await stack.get('/api/discovery/story/search'));
  return catalogue.itemList.some((item) => item.id === id);
};
async function published() {
  const story = await draft();
  const start = await createScene(story.id, 'initial');
  const end = await createScene(story.id, 'final');
  const { decision } = await stack.daos.story.scenes.addDecision(start.id, { text: 'Nahlásit', targetSceneId: end.id });
  await expectOk(await stack.post('/api/stories/story/publish', { storyId: story.id }));
  const { playthrough } = await expectOk(await play(story.id, 'petr'), 201);
  await expectOk(
    await stack.post(
      '/api/playthroughs/chooseDecision',
      {
        playthroughId: playthrough.id,
        decisionId: decision.id,
      },
      { as: 'petr' },
    ),
  );
  await expectOk(
    await stack.post(
      '/api/discovery/rating/create',
      {
        playthroughId: playthrough.id,
        stars: 4,
      },
      { as: 'petr' },
    ),
    201,
  );
  await expectOk(await play(story.id, 'petr'), 201);
  return story.id;
}

async function checkDeleted(id, counts) {
  const storyId = new ObjectId(id);
  const { story, gameplay, discovery, audit } = stack.daos;
  assert.equal(await story.stories.collection.findOne({ _id: storyId }), null);
  for (const dao of [story.scenes, gameplay.playthroughs, discovery.ratings]) {
    assert.equal(await dao.collection.countDocuments({ storyId }), 0);
  }
  assert.equal(await seen(id), false);
  await expectError(await read(id, MODERATOR), 404, 'storyNotFound');
  const { items } = await audit.records.listByStory(id);
  assert.ok(items.some((item) => item.operation === 'story/create'));
  const deletions = items.filter((item) => item.operation.startsWith('story/delete') && item.result === 'success');
  assert.equal(deletions.length, 1);
  assert.deepEqual(deletions[0].detail, counts);
  assert.deepEqual(await audit.records.get(deletions[0].id), deletions[0]);
  return deletions[0];
}

test('the author may delete only their own draft, including its initial scene', async () => {
  const requestKey = '1'.repeat(32);
  const { id } = await draft({ requestKey });
  await createScene(id, 'initial');
  await expectError(await removeDraft(id, null), 401, 'NOT_AUTHENTICATED');
  await expectError(await remove(id, null), 401, 'NOT_AUTHENTICATED');
  for (const as of ['petr', MODERATOR]) await expectError(await removeDraft(id, as), 403, 'userNotAuthorized');
  await expectError(await remove(id, 'jan'), 403, 'userNotAuthorized');
  await expectError(await removeDraft('xyz'), 400, 'invalidDtoIn');
  await expectOk(await read(id));
  await expectOk(await removeDraft(id));
  const entry = await checkDeleted(id, { sceneCount: 1, playthroughCount: 0, ratingCount: 0 });
  assert.equal(entry.actorId, 'jan');
  assert.equal(entry.operation, 'story/deleteDraft');
  await expectError(await removeDraft(id), 404, 'storyNotFound');
  await expectError(
    await stack.post('/api/stories/story/create', {
      name: 'Kontrola v kavárně',
      requestKey,
    }),
    409,
    'requestKeyConflict',
  );
});

test('Authorities remove a published story and only its related data while retaining the audit history', async () => {
  const id = await published();
  const other = await published();
  await expectError(await removeDraft(id), 409, 'storyNotEditable');
  await expectError(await remove(id, 'jan'), 403, 'userNotAuthorized');
  await expectError(await remove(id, 'petr'), 403, 'userNotAuthorized');
  assert.ok(await seen(id));
  const counts = { sceneCount: 2, playthroughCount: 2, ratingCount: 1 };
  const deleted = await expectOk(await remove(id));
  assert.deepEqual(deleted, { deletedStoryId: id, ...counts, uuAppErrorMap: {} });
  const entry = await checkDeleted(id, counts);
  assert.equal(entry.actorId, MODERATOR);
  assert.equal(entry.operation, 'story/delete');
  assert.ok(await seen(other));
  await expectOk(await read(other));
  assert.equal((await stack.daos.discovery.ratings.listByStory(other)).total, 1);
  assert.equal(await stack.daos.gameplay.playthroughs.collection.countDocuments({ storyId: new ObjectId(other) }), 2);
});

test('a forged or premature internal cleanup cannot remove a live story', async () => {
  const storyId = await published();
  for (const service of ['discovery', 'gameplay']) {
    await assert.rejects(
      stack.clients[service].request('/internal/story/cleanup', {
        method: 'POST',
        body: { storyId, deletionId: new ObjectId().toHexString() },
      }),
      { code: 'deletionNotPending' },
    );
    const direct = await fetch(stack.urls[service] + '/internal/story/cleanup', { method: 'POST' });
    assert.equal(direct.status, 401);
  }
  assert.ok(await seen(storyId));
  assert.equal((await stack.daos.discovery.ratings.listByStory(storyId)).total, 1);
});

test('a lost acknowledgement of the first write still completes the requested deletion', async (t) => {
  const { id } = await draft();
  await createScene(id, 'initial');
  const proto = Object.getPrototypeOf(stack.daos.story.stories.collection);
  const update = proto.updateOne;
  let lost = false;
  t.mock.method(proto, 'updateOne', async function (filter, patch, options) {
    const result = await update.call(this, filter, patch, options);
    if (!lost && this.collectionName === 'stories' && patch.$set?.state === 'deleting') {
      lost = true;
      throw new Error('Ztracená odpověď databáze');
    }
    return result;
  });
  await expectOk(await removeDraft(id));
  assert.equal(lost, true);
  await checkDeleted(id, { sceneCount: 1, playthroughCount: 0, ratingCount: 0 });
});

test('losing a cleanup reply hides the story and retries with the original counts', async () => {
  const id = await published();
  const original = stack.clients.gameplay.request;
  let lost = false;
  stack.clients.gameplay.request = async (path, options) => {
    const reply = await original(path, options);
    if (path === '/internal/story/cleanup' && !lost) {
      lost = true;
      throw new Error('Ztracená odpověď');
    }
    return reply;
  };
  try {
    const pending = await stack.quietly(async () => expectOk(await remove(id), 202));
    assert.equal(pending.pending, true);
    await expectError(await read(id), 404, 'storyNotFound');
    await expectError(await play(id, 'petr'), 404, 'storyNotFound');
    const list = await expectOk(await stack.get('/api/stories/story/list'));
    assert.equal(
      list.itemList.some((item) => item.id === id),
      false,
    );
    for (let i = 0; i < 80 && (await stack.daos.story.stories.pendingDeletion(id)); i++) await delay(50);
    await checkDeleted(id, { sceneCount: 2, playthroughCount: 2, ratingCount: 1 });
  } finally {
    stack.clients.gameplay.request = original;
  }
});

test('a start already reading a published story cannot leave an orphan after moderation', async () => {
  const id = await published();
  const original = stack.clients.story.request;
  const started = Promise.withResolvers();
  const resume = Promise.withResolvers();
  stack.clients.story.request = async (path, options) => {
    const reply = await original(path, options);
    if (path.startsWith('/internal/story/getPlayable')) {
      started.resolve();
      await resume.promise;
    }
    return reply;
  };
  try {
    const third = play(id, 'hana');
    await started.promise;
    const deleting = remove(id);
    for (let i = 0; i < 50 && !(await stack.daos.story.stories.pendingDeletion(id)); i++) await delay(20);
    resume.resolve();
    await expectOk(await third, 201);
    await expectOk(await deleting);
    await checkDeleted(id, { sceneCount: 2, playthroughCount: 3, ratingCount: 1 });
  } finally {
    resume.resolve();
    stack.clients.story.request = original;
  }
});
