import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { story as seedStory, scenes as seedScenes, AUTHOR_ID } from '../src/seed/ztracenyDukaz.js';
import { createStoryApp } from '../src/services/story/app.js';
import { expectError, expectOk, MODERATOR, useStack } from './helpers/stack.js';

// Delete Scene – testing (BE): scene/delete (Command deleteScene, US5).
// Jan píše koncept „Ztracený důkaz“ a maže scénu „Prohlídka kuchyně“; Petr je hráč.
// Dokud do scény vedou rozhodnutí, autor ji nemůže smazat.
const stack = useStack('sceneDelete');
const JAN = AUTHOR_ID;
const PETR = 'petr';

const remove = (body, options) => stack.post('/api/stories/scene/delete', body, { as: JAN, ...options });
const draft = (authorId = JAN) =>
  stack.daos.story.stories.create({ name: 'Ztracený důkaz', genre: 'Detektivka', authorId });
const addScene = (storyId, name, type = 'regular') =>
  stack.daos.story.scenes.create({
    storyId,
    name,
    content: `Text scény ${name}.`,
    type,
  });
const link = (source, target, text = 'Dál') =>
  stack.daos.story.scenes.addDecision(source.id, { text, targetSceneId: target.id });
const getScene = (id) => stack.daos.story.scenes.get(id);
const lastAudit = (entityId) => stack.auditLog().find({ operation: 'scene/delete', entityId }).sort({ _id: -1 }).next();

// Koncept: Příchod (initial) → Kavárna → Kuchyně → Inspektorát (final), Příchod → Kuchyně.
async function cafeStory(authorId = JAN) {
  const story = await draft(authorId);
  const start = await addScene(story.id, 'Příchod do kavárny', 'initial');
  const cafe = await addScene(story.id, 'Rozhovor v kavárně');
  const kitchen = await addScene(story.id, 'Prohlídka kuchyně');
  const ending = await addScene(story.id, 'Nahlášení na inspektorát', 'final');
  const toCafe = await link(start, cafe, 'Objednat si kávu');
  const startToKitchen = await link(start, kitchen, 'Vklouznout do kuchyně');
  const cafeToKitchen = await link(cafe, kitchen, 'Nahlédnout do kuchyně');
  await link(kitchen, ending, 'Zavolat inspektorát');
  return { story, start, cafe, kitchen, ending, toCafe, startToKitchen, cafeToKitchen };
}

test("scene/delete removes an unreferenced scene of the author's draft and audits it", async () => {
  const story = await draft();
  await addScene(story.id, 'Příchod do kavárny', 'initial');
  const extra = await addScene(story.id, 'Scéna navíc');

  const body = await expectOk(await remove({ id: extra.id }));
  assert.deepEqual(body, {
    deletedSceneId: extra.id,
    storyId: story.id,
    removedIncomingDecisionCount: 0,
    uuAppErrorMap: {},
  });
  assert.equal(await getScene(extra.id), null);

  const record = await lastAudit(extra.id);
  assert.equal(record.result, 'success');
  assert.equal(record.entityType, 'scene');
  assert.equal(record.actorId, JAN);
  assert.deepEqual(record.actorProfiles, ['Users']);
  assert.equal(record.storyId.toHexString(), story.id);
  assert.deepEqual(record.detail, { incomingDecisionCount: 0, removedIncomingDecisionCount: 0 });
});

test('scene/delete deletes a final scene without incoming decisions and keeps the other scenes', async () => {
  const story = await draft();
  const start = await addScene(story.id, 'Příchod', 'initial');
  const ending = await addScene(story.id, 'Otrava jídlem', 'final');
  await expectOk(await remove({ id: ending.id }));
  assert.equal(await getScene(ending.id), null);
  assert.ok(await getScene(start.id));
});

test('scene/delete with incoming decisions is blocked and changes nothing', async () => {
  const { kitchen, start, cafe, startToKitchen, cafeToKitchen } = await cafeStory();

  const error = await expectError(await remove({ id: kitchen.id }), 409, 'sceneHasIncomingDecisions');
  assert.equal(error.details.id, kitchen.id);
  assert.equal(error.details.incomingDecisionCount, 2);
  assert.deepEqual(
    new Set(error.details.incomingDecisionList.map(({ decisionId }) => decisionId)),
    new Set([startToKitchen.decision.id, cafeToKitchen.decision.id]),
  );
  assert.ok(error.details.incomingDecisionList.every(({ sceneId, sceneName, text }) => sceneId && sceneName && text));

  // Explicit false behaves the same as the default.
  await expectError(await remove({ id: kitchen.id, removeIncomingDecisions: false }), 409, 'sceneHasIncomingDecisions');
  assert.ok(await getScene(kitchen.id));
  assert.equal((await getScene(start.id)).decisions.length, 2);
  assert.equal((await getScene(cafe.id)).decisions.length, 1);

  const record = await lastAudit(kitchen.id);
  assert.equal(record.result, 'denied');
  assert.equal(record.errorCode, 'sceneHasIncomingDecisions');
  assert.deepEqual(record.detail, { incomingDecisionCount: 2, removedIncomingDecisionCount: 0 });
});

test('scene/delete ignores a legacy confirmation until all links are retargeted or removed', async () => {
  const { story, kitchen, start, cafe, ending, toCafe, startToKitchen, cafeToKitchen } = await cafeStory();
  const body = { id: kitchen.id, removeIncomingDecisions: true };
  await expectError(await remove(body), 409, 'sceneHasIncomingDecisions');
  assert.ok(await getScene(kitchen.id));
  assert.equal((await getScene(start.id)).decisions.length, 2);
  assert.equal((await getScene(cafe.id)).decisions.length, 1);

  const changed = await expectOk(
    await stack.post(
      '/api/stories/decision/update',
      {
        sceneId: start.id,
        decisionId: startToKitchen.decision.id,
        targetSceneId: ending.id,
        text: 'Nahlásit problém',
      },
      { as: JAN },
    ),
  );
  assert.deepEqual(changed.scene.decisions, [
    toCafe.decision,
    {
      id: startToKitchen.decision.id,
      text: 'Nahlásit problém',
      targetSceneId: ending.id,
    },
  ]);
  await expectError(await remove(body), 409, 'sceneHasIncomingDecisions');
  const removed = await expectOk(
    await stack.post(
      '/api/stories/decision/delete',
      {
        sceneId: cafe.id,
        decisionId: cafeToKitchen.decision.id,
      },
      { as: JAN },
    ),
  );
  assert.deepEqual(removed.scene.decisions, []);
  const result = await expectOk(await remove(body));
  assert.deepEqual(result, {
    deletedSceneId: kitchen.id,
    storyId: story.id,
    removedIncomingDecisionCount: 0,
    uuAppErrorMap: {},
  });
  assert.equal(await getScene(kitchen.id), null);
  const all = await stack.daos.story.scenes.listByStory(story.id);
  assert.ok(all.every((scene) => scene.decisions.every(({ targetSceneId }) => targetSceneId !== kitchen.id)));
  for (const [operation, entityId] of [
    ['decision/update', startToKitchen.decision.id],
    ['decision/delete', cafeToKitchen.decision.id],
  ]) {
    const record = await stack.auditLog().findOne({ operation, entityId });
    assert.equal(record.result, 'success');
    assert.equal(record.storyId.toHexString(), story.id);
  }
});

test('scene/delete with confirmation but without incoming decisions returns no warning', async () => {
  const story = await draft();
  await addScene(story.id, 'Příchod', 'initial');
  const extra = await addScene(story.id, 'Scéna navíc');
  const body = await expectOk(await remove({ id: extra.id, removeIncomingDecisions: true }));
  assert.equal(body.removedIncomingDecisionCount, 0);
  assert.deepEqual(body.uuAppErrorMap, {});
});

test('scene/delete never deletes the initial scene', async () => {
  const { start } = await cafeStory();
  await expectError(await remove({ id: start.id }), 409, 'sceneIsInitial', { id: start.id });
  await expectError(await remove({ id: start.id, removeIncomingDecisions: true }), 409, 'sceneIsInitial', {
    id: start.id,
  });
  assert.ok(await getScene(start.id));
  assert.equal((await lastAudit(start.id)).errorCode, 'sceneIsInitial');
});

test('scene/delete allows only the author: other users and Authorities get userNotAuthorized', async () => {
  const { kitchen, cafe } = await cafeStory();
  await expectError(await remove({ id: cafe.id }, { as: PETR }), 403, 'userNotAuthorized', { id: cafe.id });
  await expectError(
    await remove({ id: kitchen.id, removeIncomingDecisions: true }, { as: MODERATOR }),
    403,
    'userNotAuthorized',
    { id: kitchen.id },
  );
  assert.ok(await getScene(cafe.id));
  assert.ok(await getScene(kitchen.id));

  const denied = await stack
    .auditLog()
    .findOne({ operation: 'scene/delete', entityId: kitchen.id, actorId: MODERATOR });
  assert.equal(denied.result, 'denied');
  assert.deepEqual(denied.actorProfiles, ['Users', 'Authorities']);
});

test('scene/delete is not possible in a published story', async () => {
  const sceneId = seedScenes.at(-1).id;
  await expectError(await remove({ id: sceneId }), 409, 'storyNotEditable', {
    storyId: seedStory.id,
    state: 'published',
  });
  assert.ok(await getScene(sceneId));
});

test('scene/delete reports an unknown or already deleted scene', async () => {
  const unknown = new ObjectId().toHexString();
  await expectError(await remove({ id: unknown }), 404, 'sceneNotFound', { id: unknown });

  const story = await draft();
  const extra = await addScene(story.id, 'Jednou a dost');
  await expectOk(await remove({ id: extra.id }));
  await expectError(await remove({ id: extra.id }), 404, 'sceneNotFound', { id: extra.id });
});

test('scene/delete validates dtoIn, warns about unsupported keys and requires a session', async () => {
  const missing = await expectError(await remove({}), 400, 'invalidDtoIn');
  assert.ok(missing.details.missingKeyMap.id);
  await expectError(await remove({ id: 'abc' }), 400, 'invalidDtoIn');
  const flag = await expectError(
    await remove({ id: new ObjectId().toHexString(), removeIncomingDecisions: 'yes' }),
    400,
    'invalidDtoIn',
  );
  assert.ok(flag.details.invalidTypeKeyMap.removeIncomingDecisions);

  const story = await draft();
  const extra = await addScene(story.id, 'Navíc');
  const body = await expectOk(await remove({ id: extra.id, force: true }));
  assert.deepEqual(body.uuAppErrorMap, { unsupportedKeys: { unsupportedKeyList: ['force'] } });

  await expectError(await remove({ id: extra.id }, { as: null }), 401, 'NOT_AUTHENTICATED');
});

test('a concurrent decision and scene deletion cannot leave a dangling reference', async () => {
  const story = await draft();
  const start = await addScene(story.id, 'Začátek', 'initial');
  const ending = await addScene(story.id, 'Výsledek', 'final');
  const [addition, deletion] = await Promise.all([
    stack.post(
      '/api/stories/decision/create',
      { sceneId: start.id, targetSceneId: ending.id, text: 'Dál' },
      { as: JAN },
    ),
    remove({ id: ending.id }),
  ]);
  if (addition.status === 201) {
    await expectError(deletion, 409, 'sceneHasIncomingDecisions');
  } else {
    assert.equal(deletion.status, 200);
    await expectError(addition, 404, 'targetSceneNotFound');
  }
  const source = await getScene(start.id);
  assert.equal(source.decisions.length === 1, Boolean(await getScene(ending.id)));
});

test('scene/delete maps a database failure to sceneDeleteFailed and audits the error', async () => {
  const { story, start } = await cafeStory();
  const kitchen = await addScene(story.id, 'Další kuchyně');
  const before = await getScene(start.id);
  // Story Service whose delete fails; everything else uses the real database.
  const real = stack.db('story');
  const failingScenes = new Proxy(real.collection('scenes'), {
    get: (target, key) =>
      key === 'deleteOne'
        ? async () => {
            throw new Error('connection reset');
          }
        : (Reflect.get(target, key).bind?.(target) ?? Reflect.get(target, key)),
  });
  const url = await stack.serve(
    createStoryApp({
      db: { collection: (name) => (name === 'scenes' ? failingScenes : real.collection(name)) },
      token: stack.token,
      clients: stack.clients,
    }),
  );
  const res = await stack.quietly(() =>
    fetch(url + '/api/stories/scene/delete', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-service-token': stack.token, 'x-player-id': JAN },
      body: JSON.stringify({ id: kitchen.id, removeIncomingDecisions: true }),
    }),
  );
  await expectError(res, 500, 'sceneDeleteFailed', { id: kitchen.id });
  assert.ok(await getScene(kitchen.id), 'scéna zůstala, autor může smazání zopakovat');
  const record = await lastAudit(kitchen.id);
  assert.equal(record.result, 'error');
  assert.equal(record.errorCode, 'sceneDeleteFailed');

  assert.deepEqual(await getScene(start.id), before);
  const retry = await expectOk(await remove({ id: kitchen.id }));
  assert.equal(retry.removedIncomingDecisionCount, 0);
});
