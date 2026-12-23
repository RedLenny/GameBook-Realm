import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { story as seedStory, AUTHOR_ID } from '../src/seed/ztracenyDukaz.js';
import { checkPublication } from '../src/services/story/commands/storyPublish.js';
import { createStoryApp } from '../src/services/story/app.js';
import { createServiceClient } from '../src/shared/serviceClient.js';
import { expectError, expectOk, MODERATOR, useStack } from './helpers/stack.js';

// Publish Story – testing (BE): story/publish (Command publishStory, US4).
// Jan publikuje koncept „Ztracený důkaz“; kontrola struktury vrací všechny problémy najednou.
const stack = useStack('storyPublish');
const JAN = AUTHOR_ID;
const PETR = 'petr';

const publish = (storyId, options) => stack.post('/api/stories/story/publish', { storyId }, { as: JAN, ...options });
const draft = (name = 'Ztracený důkaz') =>
  stack.daos.story.stories.create({ name, genre: 'Detektivka', authorId: JAN });
const addScene = (storyId, name, type = 'regular') =>
  stack.daos.story.scenes.create({
    storyId,
    name,
    content: `Text scény ${name}.`,
    type,
  });
const link = (source, target) =>
  stack.daos.story.scenes.addDecision(source.id, { text: 'Dál', targetSceneId: target.id });
const storyState = async (id) => (await stack.daos.story.stories.get(id)).state;
const lastAudit = (storyId) =>
  stack.auditLog().find({ operation: 'story/publish', entityId: storyId }).sort({ _id: -1 }).next();
const codes = (issueList) => issueList.map(({ code, sceneId }) => [code, sceneId]);

// Ilustrativní příběh: 6 scén, dva konce a cyklus „Rozhovor ↔ Kuchyně“ s cestou ke konci.
async function lostEvidence(name = 'Ztracený důkaz') {
  const story = await draft(name);
  const arrival = await addScene(story.id, 'Příchod do kavárny', 'initial');
  const talk = await addScene(story.id, 'Rozhovor v kavárně');
  const backRoom = await addScene(story.id, 'Zadní místnost');
  const kitchen = await addScene(story.id, 'Prohlídka kuchyně');
  const report = await addScene(story.id, 'Nahlášení na inspektorát', 'final');
  const hospital = await addScene(story.id, 'Odvoz do nemocnice', 'final');
  await link(arrival, talk);
  await link(arrival, backRoom);
  await link(talk, kitchen);
  await link(kitchen, talk);
  await link(backRoom, kitchen);
  await link(kitchen, report);
  await link(kitchen, hospital);
  return { story, arrival, talk, backRoom, kitchen, report, hospital };
}

test('story/publish publishes a valid draft with a cycle, audits it and puts it in the catalogue', async () => {
  const { story } = await lostEvidence('Ztracený důkaz – publikace');
  const body = await expectOk(await publish(story.id));
  assert.deepEqual(body.uuAppErrorMap, {});
  assert.equal(body.story.id, story.id);
  assert.equal(body.story.state, 'published');
  assert.equal(body.story.authorId, JAN);
  assert.equal(body.story.sceneCount, 6);
  assert.ok(body.story.publishedAt);
  assert.equal(body.story.updatedAt, body.story.publishedAt);
  assert.equal(await storyState(story.id), 'published');

  const record = await lastAudit(story.id);
  assert.equal(record.result, 'success');
  assert.equal(record.entityType, 'story');
  assert.deepEqual(record.detail, { previousState: 'draft', errorCount: 0, newState: 'published' });

  // Petr ho najde ve vyhledávání.
  const found = await expectOk(await stack.get('/api/discovery/story/search', { query: 'publikace' }, { as: PETR }));
  assert.deepEqual(
    found.itemList.map(({ id }) => id),
    [story.id],
  );
});

test('a published story is locked for further changes', async () => {
  const { story, talk } = await lostEvidence();
  await expectOk(await publish(story.id));
  await expectError(
    await stack.post(
      '/api/stories/scene/create',
      { storyId: story.id, name: 'Nová', content: 'Text', type: 'regular' },
      { as: JAN },
    ),
    409,
    'storyNotEditable',
  );
  await expectError(
    await stack.post(
      '/api/stories/scene/update',
      { id: talk.id, name: 'Jiný', content: 'Text', type: 'regular' },
      { as: JAN },
    ),
    409,
    'storyNotEditable',
  );
});

test('story/publish returns all structure problems at once and keeps the draft', async () => {
  const empty = await draft();
  const none = await expectError(await publish(empty.id), 409, 'publishCheckFailed');
  assert.deepEqual(none.details, {
    storyId: empty.id,
    errorCount: 2,
    issueList: [
      { code: 'missingInitialScene', sceneId: null },
      { code: 'missingFinalScene', sceneId: null },
    ],
  });
  assert.equal(await storyState(empty.id), 'draft');

  const record = await lastAudit(empty.id);
  assert.equal(record.result, 'error');
  assert.equal(record.errorCode, 'publishCheckFailed');
  assert.equal(record.detail.errorCount, 2);

  // Úvodní scéna je, konec chybí a „Rozhovor“ nikam nevede.
  const story = await draft();
  const arrival = await addScene(story.id, 'Příchod', 'initial');
  const talk = await addScene(story.id, 'Rozhovor');
  await link(arrival, talk);
  const error = await expectError(await publish(story.id), 409, 'publishCheckFailed');
  assert.deepEqual(codes(error.details.issueList), [
    ['missingFinalScene', null],
    ['deadEndScene', talk.id],
  ]);
  assert.equal(error.details.errorCount, 2);
});

test('story/publish reports scenes without a way to an ending, including closed cycles', async () => {
  const story = await draft();
  const arrival = await addScene(story.id, 'Příchod', 'initial');
  const talk = await addScene(story.id, 'Rozhovor');
  const kitchen = await addScene(story.id, 'Kuchyně');
  const lonely = await addScene(story.id, 'Slepá ulička');
  const ending = await addScene(story.id, 'Inspektorát', 'final');
  await link(arrival, talk);
  await link(talk, kitchen);
  await link(kitchen, talk);
  await link(arrival, lonely);

  const error = await expectError(await publish(story.id), 409, 'publishCheckFailed');
  assert.deepEqual(
    new Set(codes(error.details.issueList).map(([code, id]) => `${code}:${id}`)),
    new Set([
      `deadEndScene:${arrival.id}`,
      `deadEndScene:${talk.id}`,
      `deadEndScene:${kitchen.id}`,
      `deadEndScene:${lonely.id}`,
    ]),
  );

  // Jedno rozhodnutí ke konci opraví cyklus i úvodní scénu, slepá ulička zůstane.
  await link(kitchen, ending);
  const remaining = await expectError(await publish(story.id), 409, 'publishCheckFailed');
  assert.deepEqual(codes(remaining.details.issueList), [['deadEndScene', lonely.id]]);
  await link(lonely, ending);
  await expectOk(await publish(story.id));
});

test('story/publish reports decisions that lead nowhere or start in a final scene', async () => {
  const story = await draft();
  const arrival = await addScene(story.id, 'Příchod', 'initial');
  const ending = await addScene(story.id, 'Konec', 'final');
  await link(arrival, ending);
  // Data, která API nedovolí vytvořit (např. z doby před kontrolami), musí zastavit publikaci.
  const dangling = new ObjectId();
  const fromEnding = new ObjectId();
  const scenes = stack.db('story').collection('scenes');
  await scenes.updateOne(
    { _id: new ObjectId(arrival.id) },
    { $push: { decisions: { id: dangling, text: 'Do ztracené scény', targetSceneId: new ObjectId() } } },
  );
  await scenes.updateOne(
    { _id: new ObjectId(ending.id) },
    { $push: { decisions: { id: fromEnding, text: 'Ještě dál', targetSceneId: new ObjectId(arrival.id) } } },
  );

  const error = await expectError(await publish(story.id), 409, 'publishCheckFailed');
  assert.deepEqual(error.details.issueList, [
    { code: 'invalidDecision', sceneId: arrival.id, decisionId: dangling.toHexString() },
    { code: 'invalidDecision', sceneId: ending.id, decisionId: fromEnding.toHexString() },
  ]);
});

test('story/publish allows only the author; Authorities cannot publish foreign drafts', async () => {
  const { story } = await lostEvidence();
  await expectError(await publish(story.id, { as: PETR }), 403, 'userNotAuthorized', { storyId: story.id });
  await expectError(await publish(story.id, { as: MODERATOR }), 403, 'userNotAuthorized', { storyId: story.id });
  assert.equal(await storyState(story.id), 'draft');
  const denied = await stack.auditLog().findOne({ operation: 'story/publish', entityId: story.id, actorId: PETR });
  assert.equal(denied.result, 'denied');
  assert.equal(denied.errorCode, 'userNotAuthorized');
});

test('story/publish rejects an already published and an unknown story', async () => {
  await expectError(await publish(seedStory.id), 409, 'storyAlreadyPublished', {
    storyId: seedStory.id,
    state: 'published',
  });
  const unknown = new ObjectId().toHexString();
  await expectError(await publish(unknown), 404, 'storyNotFound', { storyId: unknown });
});

test('two concurrent publications of one draft publish it once', async () => {
  const { story } = await lostEvidence();
  const results = await Promise.all([publish(story.id), publish(story.id)]);
  assert.deepEqual(results.map((res) => res.status).sort(), [200, 409]);
  await expectError(
    results.find((res) => res.status === 409),
    409,
    'storyAlreadyPublished',
  );
  assert.equal(
    await stack.auditLog().countDocuments({ operation: 'story/publish', entityId: story.id, result: 'success' }),
    1,
  );
});

test('story/publish validates dtoIn, warns about unsupported keys and requires a session', async () => {
  await expectError(await stack.post('/api/stories/story/publish', {}, { as: JAN }), 400, 'invalidDtoIn');
  await expectError(await publish('abc'), 400, 'invalidDtoIn');
  const { story } = await lostEvidence();
  await expectError(await publish(story.id, { as: null }), 401, 'NOT_AUTHENTICATED');
  const body = await expectOk(
    await stack.post('/api/stories/story/publish', { storyId: story.id, state: 'published' }, { as: JAN }),
  );
  assert.deepEqual(body.uuAppErrorMap, { unsupportedKeys: { unsupportedKeyList: ['state'] } });
});

test('an unavailable catalogue does not stop the publication and returns storyIndexUpdateFailed', async () => {
  const { story } = await lostEvidence('Ztracený důkaz – bez katalogu');
  const deadDiscovery = createServiceClient({
    name: 'discovery',
    url: 'http://127.0.0.1:1',
    token: stack.token,
    timeoutMs: 500,
  });
  const url = await stack.serve(
    createStoryApp({
      db: stack.db('story'),
      token: stack.token,
      clients: { ...stack.clients, discovery: deadDiscovery },
    }),
  );
  const res = await stack.quietly(() =>
    fetch(url + '/api/stories/story/publish', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-service-token': stack.token, 'x-player-id': JAN },
      body: JSON.stringify({ storyId: story.id }),
    }),
  );
  const body = await expectOk(res);
  assert.equal(body.story.state, 'published');
  assert.deepEqual(body.uuAppErrorMap, { storyIndexUpdateFailed: { storyId: story.id } });
});

test('story/publish maps database failures to storyLoadFailed and sceneLoadFailed', async () => {
  const { story } = await lostEvidence();
  const real = stack.db('story');
  const failing = (name, method) =>
    new Proxy(real.collection(name), {
      get: (target, key) =>
        key === method
          ? () => {
              throw new Error('connection reset');
            }
          : (Reflect.get(target, key).bind?.(target) ?? Reflect.get(target, key)),
    });
  const call = async (db) => {
    const url = await stack.serve(createStoryApp({ db, token: stack.token, clients: stack.clients }));
    return stack.quietly(() =>
      fetch(url + '/api/stories/story/publish', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-service-token': stack.token, 'x-player-id': JAN },
        body: JSON.stringify({ storyId: story.id }),
      }),
    );
  };
  await expectError(
    await call({ collection: (name) => (name === 'stories' ? failing('stories', 'findOne') : real.collection(name)) }),
    500,
    'storyLoadFailed',
    { storyId: story.id },
  );
  await expectError(
    await call({ collection: (name) => (name === 'scenes' ? failing('scenes', 'find') : real.collection(name)) }),
    500,
    'sceneLoadFailed',
    { storyId: story.id },
  );
  assert.equal(await storyState(story.id), 'draft');
  assert.equal((await lastAudit(story.id)).result, 'error');
});

test('checkPublication: a minimal valid story has no issues', () => {
  const scene = (id, type, targets = []) => ({
    id,
    type,
    decisions: targets.map((target, i) => ({ id: `${id}-${i}`, targetSceneId: target })),
  });
  assert.deepEqual(checkPublication([scene('a', 'initial', ['b']), scene('b', 'final')]), []);
  // Only an initial scene: the ending is missing and the initial scene leads nowhere.
  assert.deepEqual(codes(checkPublication([scene('a', 'initial')])), [
    ['missingFinalScene', null],
    ['deadEndScene', 'a'],
  ]);
});
