import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { expectError, expectOk, useStack } from './helpers/stack.js';

const stack = useStack('authoringRetry', { seed: false });
const key = () => randomBytes(16).toString('hex');

test('each authoring form can safely resubmit after losing a successful response', async () => {
  const send = async (type, input, patch) => {
    const operation = type + '/create';
    const post = (body) => stack.post('/api/stories/' + operation, body);
    const body = { ...input, requestKey: key() };
    const [a, b] = await Promise.all([post(body), post(body)]);
    const first = await expectOk(a, 201);
    assert.deepEqual(await expectOk(b, 201), first);
    assert.deepEqual(await expectOk(await post(body), 201), first);
    await expectError(await post({ ...body, ...patch }), 409, 'requestKeyConflict');
    const entityId = type === 'decision' ? first.scene.decisions[0].id : first[type].id;
    assert.equal(await stack.auditLog().countDocuments({ operation, entityId, result: 'success' }), 1);
    return first;
  };
  const { story } = await send('story', { name: 'Kavárna' }, { name: 'Jiný' });
  assert.equal(await stack.db('story').collection('stories').countDocuments(), 1);
  const input = { storyId: story.id, content: 'Text scény', name: 'Příchod' };
  const { scene: start } = await send('scene', { ...input, type: 'initial' }, { content: 'Odlišný text' });
  const { scene: end } = await send('scene', { ...input, name: 'Konec', type: 'final' }, { name: 'Název' });
  assert.equal((await stack.daos.story.scenes.listByStory(story.id)).length, 2);
  const choice = { sceneId: start.id, text: 'Odejít', targetSceneId: end.id };
  const { scene } = await send('decision', choice, { text: 'Jiný text' });
  assert.equal(scene.decisions.length, 1);
  const added = await expectOk(await stack.post('/api/stories/decision/create', { ...choice, requestKey: key() }), 201);
  assert.equal(added.scene.decisions.length, 2);
});

test('the same submission key cannot replay another user’s draft', async () => {
  const body = { name: 'Stejný název', requestKey: key() };
  const create = async (as) => (await expectOk(await stack.post('/api/stories/story/create', body, { as }), 201)).story;
  const jan = await create('jan');
  const petr = await create('petr');
  assert.notEqual(jan.id, petr.id);
  assert.equal(petr.authorId, 'petr');
});

test('a late retry cannot restore an explicitly removed decision, scene or story', async () => {
  const post = (path, body) => stack.post('/api/stories/' + path, body);
  const draft = { name: 'Smazaný koncept', requestKey: key() };
  const { story } = await expectOk(await post('story/create', draft), 201);
  const input = { storyId: story.id, content: 'Text', name: 'Úvod', type: 'initial' };
  const { scene: start } = await expectOk(await post('scene/create', input), 201);
  const ending = { ...input, type: 'final', name: 'Závěr', requestKey: key() };
  const { scene: end } = await expectOk(await post('scene/create', ending), 201);
  const choice = { sceneId: start.id, targetSceneId: end.id, text: 'Dál', requestKey: key() };
  const { scene } = await expectOk(await post('decision/create', choice), 201);
  await expectOk(await post('decision/delete', { sceneId: start.id, decisionId: scene.decisions[0].id }));
  await expectError(await post('decision/create', choice), 409, 'requestKeyConflict');
  assert.deepEqual((await stack.daos.story.scenes.get(start.id)).decisions, []);
  await expectOk(await post('scene/delete', { id: end.id }));
  await expectError(await post('scene/create', ending), 409, 'requestKeyConflict');
  const replacement = await expectOk(await post('scene/create', { ...ending, requestKey: key() }), 201);
  assert.notEqual(replacement.scene.id, end.id);
  const deleted = stack.db('story').collection('deletedContentIds');
  assert.equal(await deleted.countDocuments({ storyId: { $exists: true } }), 2);
  await expectOk(await post('story/deleteDraft', { id: story.id }));
  await expectError(await post('story/create', draft), 409, 'requestKeyConflict');
  assert.equal(await deleted.countDocuments(), 1);
  const { _id } = await deleted.findOne();
  assert.equal(_id.toString(), story.id);
  assert.equal(
    await stack.auditLog().countDocuments({
      operation: 'scene/create',
      storyId: _id,
      errorCode: 'requestKeyConflict',
      result: 'denied',
    }),
    1,
  );
});
