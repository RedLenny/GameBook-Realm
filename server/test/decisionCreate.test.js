import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { story as seedStory, scenes as seedScenes, AUTHOR_ID } from '../src/seed/ztracenyDukaz.js';
import { createStoryApp } from '../src/services/story/app.js';
import { sceneLimits } from '../src/services/story/limits.js';
import { expectError, expectOk, MODERATOR, useStack } from './helpers/stack.js';

// Add Decision – testing (BE): decision/create (Command addDecision, US3).
// Jan propojuje scény konceptu „Ztracený důkaz“ (např. „Prohlídka kuchyně“ → „Zkontrolovat lednici“).
const stack = useStack('decisionCreate');
const JAN = AUTHOR_ID;
const PETR = 'petr';

const addDecision = (body, { as = JAN } = {}) => stack.post('/api/stories/decision/create', body, { as });
const auditLog = () => stack.auditLog();
const daos = new Proxy({}, { get: (_target, key) => stack.daos[key] });
async function draft({ authorId = JAN, name = 'Ztracený důkaz' } = {}) {
  return stack.daos.story.stories.create({ name, genre: 'Detektivka', authorId });
}
const addScene = (storyId, name, type = 'regular') =>
  stack.daos.story.scenes.create({
    storyId,
    name,
    content: `Text scény ${name}.`,
    type,
  });

test("decision/create links two scenes of the author's draft and audits it", async () => {
  const story = await draft();
  const cafe = await addScene(story.id, 'Rozhovor v kavárně');
  const kitchen = await addScene(story.id, 'Prohlídka kuchyně');

  const res = await addDecision({
    sceneId: cafe.id,
    text: '  Nenápadně nahlédnout do kuchyně ',
    targetSceneId: kitchen.id,
  });
  assert.equal(res.status, 201);
  const { scene, uuAppErrorMap } = await res.json();
  assert.deepEqual(uuAppErrorMap, {});
  assert.equal(scene.id, cafe.id);
  assert.equal(scene.decisions.length, 1);
  const [decision] = scene.decisions;
  assert.match(decision.id, /^[0-9a-f]{24}$/);
  assert.equal(decision.text, 'Nenápadně nahlédnout do kuchyně');
  assert.equal(decision.targetSceneId, kitchen.id);
  assert.ok(new Date(scene.updatedAt) >= new Date(cafe.updatedAt));

  const stored = await daos.story.scenes.get(cafe.id);
  assert.deepEqual(stored.decisions, scene.decisions);
  const record = await auditLog().findOne({ operation: 'decision/create', entityId: decision.id });
  assert.equal(record.result, 'success');
  assert.equal(record.entityType, 'decision');
  assert.equal(record.actorId, JAN);
  assert.equal(record.storyId.toHexString(), story.id);
  assert.deepEqual(record.detail, { sceneId: cafe.id, targetSceneId: kitchen.id });
});

test('decision/create enforces the story structure rules', async () => {
  const story = await draft();
  const start = await addScene(story.id, 'Příchod', 'initial');
  const end = await addScene(story.id, 'Konec', 'final');
  const other = await addScene((await draft({ name: 'Jiný příběh' })).id, 'Cizí scéna');
  const missing = new ObjectId().toHexString();
  const text = 'Pokračovat';

  await expectError(
    await addDecision({ sceneId: end.id, text, targetSceneId: start.id }),
    409,
    'finalSceneDecisionForbidden',
    { sceneId: end.id, type: 'final' },
  );
  await expectError(
    await addDecision({ sceneId: start.id, text, targetSceneId: start.id }),
    400,
    'targetSceneSameAsSource',
    { sceneId: start.id, targetSceneId: start.id },
  );
  await expectError(
    await addDecision({ sceneId: start.id, text, targetSceneId: other.id }),
    400,
    'targetSceneDifferentStory',
    { sceneId: start.id, targetSceneId: other.id },
  );
  await expectError(
    await addDecision({ sceneId: start.id, text, targetSceneId: missing }),
    404,
    'targetSceneNotFound',
    { targetSceneId: missing },
  );
  await expectError(await addDecision({ sceneId: missing, text, targetSceneId: start.id }), 404, 'sceneNotFound', {
    sceneId: missing,
  });
  assert.deepEqual((await daos.story.scenes.get(start.id)).decisions, []);

  // Rozhodnutí do koncové scény je v pořádku.
  assert.equal((await addDecision({ sceneId: start.id, text, targetSceneId: end.id })).status, 201);
  const denied = await auditLog().countDocuments({
    operation: 'decision/create',
    storyId: new ObjectId(story.id),
    result: 'denied',
  });
  assert.equal(denied, 4, 'každé zamítnutí s nalezenou scénou má záznam v audit logu');
});

test('decision/create allows only the author and only in a draft', async () => {
  const story = await draft();
  const a = await addScene(story.id, 'A');
  const b = await addScene(story.id, 'B');
  const body = { sceneId: a.id, text: 'Dál', targetSceneId: b.id };

  await expectError(await addDecision(body, { as: PETR }), 403, 'userNotAuthorized', { sceneId: a.id });
  await daos.story.stories.publish(story.id);
  await expectError(await addDecision(body), 409, 'storyNotEditable', { storyId: story.id, state: 'published' });
  assert.deepEqual((await daos.story.scenes.get(a.id)).decisions, []);
});

test('decision/create keeps at most 20 decisions per scene, also under concurrent requests', async () => {
  const story = await draft();
  const source = await addScene(story.id, 'Rozcestí');
  const target = await addScene(story.id, 'Cíl');
  const max = sceneLimits.maxDecisionsPerScene;
  for (let i = 0; i < max - 1; i++) {
    await daos.story.scenes.addDecision(source.id, { text: 'Volba ' + i, targetSceneId: target.id });
  }
  const body = (text) => ({ sceneId: source.id, text, targetSceneId: target.id });
  const results = await Promise.all([addDecision(body('Souběžná 1')), addDecision(body('Souběžná 2'))]);
  const statuses = results.map((res) => res.status).sort();
  assert.deepEqual(statuses, [201, 409]);
  const rejected = results.find((res) => res.status === 409);
  await expectError(rejected, 409, 'decisionLimitExceeded', { sceneId: source.id, maxDecisionsPerScene: max });
  assert.equal((await daos.story.scenes.get(source.id)).decisions.length, max);
});

test('decision/create validates dtoIn, warns about unsupported keys and requires a session', async () => {
  const story = await draft();
  const a = await addScene(story.id, 'A');
  const b = await addScene(story.id, 'B');

  const blank = await expectError(
    await addDecision({ sceneId: a.id, text: '   ', targetSceneId: b.id }),
    400,
    'invalidDtoIn',
  );
  assert.ok(blank.details.invalidValueKeyMap.text);
  const missing = await expectError(await addDecision({ sceneId: a.id }), 400, 'invalidDtoIn');
  assert.deepEqual(Object.keys(missing.details.missingKeyMap).sort(), ['targetSceneId', 'text']);
  await expectError(
    await addDecision({ sceneId: a.id, text: 'x'.repeat(256), targetSceneId: b.id }),
    400,
    'invalidDtoIn',
  );

  const res = await addDecision({ sceneId: a.id, text: 'Dál', targetSceneId: b.id, color: 'red' });
  assert.equal(res.status, 201);
  assert.deepEqual((await res.json()).uuAppErrorMap, { unsupportedKeys: { unsupportedKeyList: ['color'] } });

  await expectError(
    await addDecision({ sceneId: a.id, text: 'Dál', targetSceneId: b.id }, { as: null }),
    401,
    'NOT_AUTHENTICATED',
  );
});

test('decision/create lets only the author add decisions, not Authorities', async () => {
  const story = await draft();
  const kitchen = await addScene(story.id, 'Prohlídka kuchyně');
  const fridge = await addScene(story.id, 'Lednice', 'final');
  const body = { sceneId: kitchen.id, text: 'Zkontrolovat lednici', targetSceneId: fridge.id };
  await expectError(await addDecision(body, { as: MODERATOR }), 403, 'userNotAuthorized', { sceneId: kitchen.id });
  const denied = await auditLog().findOne({ operation: 'decision/create', actorId: MODERATOR });
  assert.equal(denied.result, 'denied');
  assert.deepEqual(denied.actorProfiles, ['Users', 'Authorities']);
  assert.equal(denied.storyId.toHexString(), story.id);
  assert.deepEqual((await daos.story.scenes.get(kitchen.id)).decisions, []);
});

test('decision/create allows several decisions to the same target and decisions back to an earlier scene', async () => {
  const story = await draft();
  const arrival = await addScene(story.id, 'Příchod', 'initial');
  const talk = await addScene(story.id, 'Rozhovor');
  await expectOk(await addDecision({ sceneId: arrival.id, text: 'Objednat si kávu', targetSceneId: talk.id }), 201);
  await expectOk(await addDecision({ sceneId: arrival.id, text: 'Zeptat se číšníka', targetSceneId: talk.id }), 201);
  const back = await expectOk(
    await addDecision({ sceneId: talk.id, text: 'Vrátit se ke dveřím', targetSceneId: arrival.id }),
    201,
  );
  assert.equal(back.scene.decisions[0].targetSceneId, arrival.id);
  assert.equal((await daos.story.scenes.get(arrival.id)).decisions.length, 2);
});

test('decision/create accepts the maximum text length and a target in uppercase hex', async () => {
  const story = await draft();
  const a = await addScene(story.id, 'A');
  const b = await addScene(story.id, 'B');
  const body = await expectOk(
    await addDecision({ sceneId: a.id, text: 'x'.repeat(255), targetSceneId: b.id.toUpperCase() }),
    201,
  );
  assert.equal(body.scene.decisions[0].targetSceneId, b.id);
  assert.equal(body.scene.decisions[0].text.length, 255);
});

test('decision/create maps a database failure to decisionCreateFailed and audits the error', async () => {
  const story = await draft();
  const a = await addScene(story.id, 'A');
  const b = await addScene(story.id, 'B');
  const real = stack.db('story');
  const failingScenes = new Proxy(real.collection('scenes'), {
    get: (target, key) =>
      key === 'findOneAndUpdate'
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
    fetch(url + '/api/stories/decision/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-service-token': stack.token, 'x-player-id': JAN },
      body: JSON.stringify({ sceneId: a.id, text: 'Dál', targetSceneId: b.id }),
    }),
  );
  await expectError(res, 500, 'decisionCreateFailed', { sceneId: a.id });
  const record = await auditLog().findOne({
    operation: 'decision/create',
    result: 'error',
    storyId: new ObjectId(story.id),
  });
  assert.equal(record.errorCode, 'decisionCreateFailed');
  assert.deepEqual((await daos.story.scenes.get(a.id)).decisions, []);
});

test('decision/create cannot change the published sample story', async () => {
  const [arrival, , , , ending] = seedScenes;
  await expectError(
    await addDecision({ sceneId: arrival.id, text: 'Odejít', targetSceneId: ending.id }),
    409,
    'storyNotEditable',
    { storyId: seedStory.id, state: 'published' },
  );
});
test('decision/update checks the source version before retargeting a renamed decision', async () => {
  const story = await draft();
  const source = await addScene(story.id, 'A');
  const target = await addScene(story.id, 'B');
  const other = await addScene(story.id, 'C');
  const input = { sceneId: source.id, targetSceneId: target.id, text: 'Dál' };
  const { scene } = await expectOk(await addDecision(input), 201);
  const decisionId = scene.decisions[0].id;
  const update = (patch, as = JAN) =>
    stack.post(
      '/api/stories/decision/update',
      { ...input, decisionId, expectedUpdatedAt: scene.updatedAt, ...patch },
      { as },
    );
  await expectError(await update({ expectedUpdatedAt: 'včera' }), 400, 'invalidDtoIn');
  const { scene: saved } = await expectOk(await update({ text: 'Nová volba' }));
  assert.ok(saved.updatedAt > scene.updatedAt);
  await expectError(await update({}, PETR), 403, 'userNotAuthorized');
  await expectError(await update({ targetSceneId: other.id }), 409, 'decisionChanged');
  assert.deepEqual(await daos.story.scenes.get(source.id), saved);
  const denied = await auditLog().findOne({ entityId: decisionId, errorCode: 'decisionChanged' });
  assert.equal(denied.result, 'denied');
  await daos.story.stories.publish(story.id);
  await expectError(await update({}), 409, 'storyNotEditable');
});

test('decision/update and decision/delete require the draft owner and an existing decision in the source', async () => {
  const story = await draft();
  const source = await addScene(story.id, 'A');
  const target = await addScene(story.id, 'B');
  const other = await addScene((await draft()).id, 'C');
  const input = { sceneId: source.id, targetSceneId: target.id, text: 'Dál' };
  const { scene } = await expectOk(await addDecision(input), 201);
  const decisionId = scene.decisions[0].id;
  const update = (patch, as = JAN) =>
    stack.post('/api/stories/decision/update', { ...input, decisionId, ...patch }, { as });
  const remove = (patch, as = JAN) =>
    stack.post('/api/stories/decision/delete', { sceneId: source.id, decisionId, ...patch }, { as });
  for (const command of [update, remove]) {
    await expectError(await command({}, null), 401, 'NOT_AUTHENTICATED');
    for (const as of [PETR, MODERATOR]) await expectError(await command({}, as), 403, 'userNotAuthorized');
    await expectError(await command({ sceneId: target.id }), 404, 'decisionNotFound');
    await expectError(await command({ decisionId: 'x' }), 400, 'invalidDtoIn');
  }
  await expectError(await update({ text: '   ' }), 400, 'invalidDtoIn');
  await expectError(await update({ targetSceneId: other.id }), 400, 'targetSceneDifferentStory');
  await expectError(await update({ targetSceneId: source.id }), 400, 'targetSceneSameAsSource');
  await daos.story.stories.publish(story.id);
  for (const command of [update, remove]) await expectError(await command({}), 409, 'storyNotEditable');
  assert.deepEqual((await daos.story.scenes.get(source.id)).decisions, scene.decisions);
});
