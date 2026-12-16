import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expectError, expectOk, useStack } from './helpers/stack.js';

const stack = useStack('storyListFilters', { seed: false });
const list = (query, as = 'jan') => stack.get('/api/stories/story/list', query, { as });

test('story/list filters the entire personal collection before paging and keeps private genres private', async () => {
  const { stories } = stack.daos.story;
  const create = (name, genre, day, authorId = 'jan') =>
    stories.create(
      { name, genre, authorId },
      {
        now: new Date(2026, 8, day),
      },
    );
  await create('Vlak [A]', 'Fantasy', 1);
  const other = await create('Vlak [B]', 'Dobrodružný', 2);
  await create('Černý vlak', 'Fantasy', 3);
  await create('Dračí Hrad', 'Jiné', 4);
  await create('Tajný vlak', 'Cizí žánr', 5, 'petr');
  await stories.publish(other.id);
  const result = await expectOk(await list({ name: ' VLAK ', genre: 'Fantasy', pageSize: 1, includeGenres: 'true' }));
  assert.equal(result.itemList[0].name, 'Černý vlak');
  assert.equal(result.pageInfo.total, 2);
  assert.deepEqual(result.genreList, ['Dobrodružný', 'Fantasy', 'Jiné']);
  const names = async (criteria) => (await expectOk(await list(criteria))).itemList.map((item) => item.name);
  assert.deepEqual(await names({ name: '[', sort: 'oldest' }), ['Vlak [A]', 'Vlak [B]']);
  assert.deepEqual(await names({ sort: 'name', state: 'draft' }), ['Černý vlak', 'Dračí Hrad', 'Vlak [A]']);
  assert.deepEqual(await names({ state: 'published', genre: 'Fantasy' }), []);
  assert.deepEqual(await names({ sort: 'newest', pageSize: 2 }), ['Dračí Hrad', 'Černý vlak']);
  assert.deepEqual((await expectOk(await list({ includeGenres: 'true' }, 'petr'))).genreList, ['Cizí žánr']);
  await expectError(await list({ sort: 'invalid' }), 400, 'invalidDtoIn');
  await expectError(await list({ genre: 'g'.repeat(51) }), 400, 'invalidDtoIn');
});

test('only committed edits to scenes and choices move a draft to the top of My Stories', async () => {
  const { stories } = stack.daos.story;
  const authorId = 'eliska';
  const save = async (command, input, status = 200) =>
    expectOk(await stack.post('/api/stories/' + command, input, { as: authorId }), status);
  const old = await stories.create({ name: 'Rozpracováno', authorId }, { now: new Date(2025, 5, 1) });
  const other = await stories.create({ name: 'Novější', authorId }, { now: new Date(2025, 6, 1) });
  const first = async () => (await expectOk(await list({ sort: 'updated' }, authorId))).itemList[0];
  assert.equal((await first()).id, other.id);
  let previous = old.updatedAt;
  const changed = async (expected = true) => {
    const newest = await first();
    assert.equal(newest.id, old.id);
    if (expected) assert.ok(previous < newest.updatedAt);
    else assert.equal(previous, newest.updatedAt);
    previous = newest.updatedAt;
  };
  const draft = {
    storyId: old.id,
    name: 'Začátek',
    content: 'Začíná den.',
    type: 'initial',
    requestKey: 'b'.repeat(32),
  };
  const { scene: start } = await save('scene/create', draft, 201);
  await changed();
  await save('scene/create', draft, 201);
  await changed(false);
  const { scene: end } = await save(
    'scene/create',
    {
      storyId: old.id,
      name: 'Konec',
      content: 'Západ slunce',
      type: 'final',
    },
    201,
  );
  await changed();
  await save('scene/update', { id: end.id, type: 'final', name: 'Konec dne', content: 'Je tma.' });
  await changed();
  const choice = { sceneId: start.id, text: 'Pokračovat', targetSceneId: end.id };
  const { scene } = await save('decision/create', choice, 201);
  await changed();
  const decisionId = scene.decisions[0].id;
  await save('decision/update', { ...choice, decisionId, text: 'Přejít na konec' });
  await changed();
  await expectError(
    await stack.post('/api/stories/scene/delete', { id: end.id }, { as: authorId }),
    409,
    'sceneHasIncomingDecisions',
  );
  await changed(false);
  await save('decision/delete', { sceneId: start.id, decisionId });
  await changed();
  await save('scene/delete', { id: end.id });
  await changed();
});

test('a failed last-edit timestamp does not make the user repeat a saved scene', async (t) => {
  const story = await stack.daos.story.stories.create({ name: 'Deník', authorId: 'jan' });
  const database = stack.db('story');
  const validate = (validator) => database.command({ collMod: 'stories', validator });
  t.after(() => validate({}));
  await validate({ updatedAt: { $exists: false } });
  t.mock.method(console, 'error', () => {});
  const result = await expectOk(
    await stack.post('/api/stories/scene/create', {
      storyId: story.id,
      name: 'Kapitola',
      content: 'První řádek',
      type: 'initial',
    }),
    201,
  );
  assert.deepEqual(result.uuAppErrorMap.storyTimeUpdateFailed, { storyId: story.id });
  assert.equal((await stack.daos.story.scenes.getInitial(story.id)).id, result.scene.id);
});
