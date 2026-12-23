import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expectError, expectOk, useStack } from './helpers/stack.js';

const stack = useStack('storyUpdate', { seed: false });
const draft = async () =>
  (
    await expectOk(
      await stack.post('/api/stories/story/create', {
        name: 'Koncept',
        genre: 'Detektivka',
        description: 'Popis',
      }),
      201,
    )
  ).story;

const update = (body, as = 'jan') => stack.post('/api/stories/story/update', body, { as });

test('story/update trims the header, preserves omitted fields and audits the author', async () => {
  const { id } = await draft();
  const result = await expectOk(
    await update({ id, name: '  Nový název ', genre: ' ', authorId: 'petr', state: 'published' }),
  );
  assert.equal(result.story.name, 'Nový název');
  assert.equal(result.story.genre, null);
  assert.equal(result.story.description, 'Popis');
  assert.equal(result.story.authorId, 'jan');
  assert.equal(result.story.state, 'draft');
  assert.deepEqual(result.uuAppErrorMap.unsupportedKeys.unsupportedKeyList.sort(), ['authorId', 'state']);
  const saved = await expectOk(await stack.get('/api/stories/story/get', { id }));
  assert.equal(saved.story.name, result.story.name);
  const entry = await stack.auditLog().findOne({ operation: 'story/update', entityId: id });
  assert.equal(entry.result, 'success');
  assert.equal(entry.actorId, 'jan');
});

test('story/update validates the header and prevents editing by other users, including Authorities', async () => {
  const { id } = await draft();
  const body = { id, name: 'Nový název' };
  assert.equal((await update(body, null)).status, 401);
  for (const as of ['petr', 'moderator']) await expectError(await update(body, as), 403, 'userNotAuthorized');
  for (const invalid of [
    { name: '   ' },
    { name: 'x'.repeat(101) },
    { description: 'x'.repeat(1001) },
    { genre: 'x'.repeat(51) },
  ]) {
    await expectError(await update({ ...body, ...invalid }), 400, 'invalidDtoIn');
  }
  await expectError(await update({ ...body, id: '000000000000000000000000' }), 404, 'storyNotFound');
  await stack.daos.story.stories.publish(id);
  await expectError(await update(body), 409, 'storyNotEditable');
  assert.equal((await stack.daos.story.stories.get(id)).name, 'Koncept');
  assert.equal(await stack.auditLog().countDocuments({ operation: 'story/update', entityId: id, result: 'denied' }), 5);
});

test('story/update rejects stale versions without leaking changes to other authors', async () => {
  const { id, name, updatedAt } = await draft();
  const edit = { id, name, expectedUpdatedAt: updatedAt };
  await expectError(await update({ ...edit, expectedUpdatedAt: 123 }), 400, 'invalidDtoIn');
  const { story } = await expectOk(await update({ ...edit, description: 'Nový popis.' }));
  assert.ok(story.updatedAt > updatedAt);
  await expectError(await update(edit, 'petr'), 403, 'userNotAuthorized');
  await expectError(await update({ ...edit, name: 'Jiný název', description: 'Popis' }), 409, 'storyChanged');
  assert.deepEqual(await stack.daos.story.stories.get(id), story);
  const denied = await stack.auditLog().findOne({ entityId: id, errorCode: 'storyChanged' });
  assert.equal(denied.result, 'denied');
  assert.deepEqual(denied.detail.fields.sort(), ['description', 'name']);
  await stack.daos.story.stories.publish(id);
  await expectError(await update(edit), 409, 'storyNotEditable');
});

test('story/update preserves long legacy fields only when they are unchanged', async () => {
  const name = 'N'.repeat(119) + ' ';
  const description = 'Ž'.repeat(1999) + '\n';
  const { id } = await stack.daos.story.stories.create({ authorId: 'jan', name, description });
  const result = await expectOk(await update({ id, name, description, genre: 'Fantasy' }));
  assert.equal(result.story.name, name);
  assert.equal(result.story.description, description);
  assert.equal(result.story.genre, 'Fantasy');
  await expectError(await update({ id, name: name.slice(1) }), 400, 'invalidDtoIn');
  await expectError(await update({ id, name, description: description.slice(1) }), 400, 'invalidDtoIn');
  await expectOk(await update({ id, name: 'Kratší', description: 'Popis' }));
  await expectError(await update({ id, name, description }), 400, 'invalidDtoIn');
});
