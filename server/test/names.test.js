import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { story as seedStory, scenes as seedScenes } from '../src/seed/ztracenyDukaz.js';
import { parsePlayerName } from '../src/shared/internalAuth.js';
import { expectError, expectOk, useStack } from './helpers/stack.js';

// Bugy z minulého týdne:
//  1) playthrough/list vrací currentSceneName (Petr vidí na Moje hraní, ve které scéně skončil),
//  2) gateway posílá službám jméno ze session a audit log ho ukládá jako actorName (povinné).
const stack = useStack('names');
const [s1001, s1002] = seedScenes;

const as = (sub, claims) => ({ cookie: stack.cookie(sub, claims) });
const post = (path, body, headers) =>
  fetch(stack.gateway + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
const list = (headers, query = {}) =>
  fetch(`${stack.gateway}/api/playthroughs/list?${new URLSearchParams(query)}`, { headers });

// ---------- playthrough/list: currentSceneName ----------

test('playthrough/list returns the name of the scene where the player stopped', async () => {
  const petr = as('petr-names', { name: 'Petr' });
  const { playthrough } = await expectOk(await post('/api/playthroughs/start', { storyId: seedStory.id }, petr), 201);
  let body = await expectOk(await list(petr));
  assert.equal(body.itemList[0].currentSceneId, s1001.id);
  assert.equal(body.itemList[0].currentSceneName, 'Příchod do kavárny');

  await expectOk(
    await post(
      '/api/playthroughs/chooseDecision',
      {
        playthroughId: playthrough.id,
        decisionId: s1001.decisions[0].id,
      },
      petr,
    ),
  );
  body = await expectOk(await list(petr));
  assert.equal(body.itemList[0].currentSceneId, s1002.id);
  assert.equal(body.itemList[0].currentSceneName, s1002.name);
});

test('playthrough/list returns currentSceneName null when the scene no longer exists', async () => {
  const player = as('ghost-scene');
  const { playthrough } = await expectOk(await post('/api/playthroughs/start', { storyId: seedStory.id }, player), 201);
  const ghost = new ObjectId();
  await stack
    .db('gameplay')
    .collection('playthroughs')
    .updateOne({ _id: new ObjectId(playthrough.id) }, { $set: { currentSceneId: ghost } });
  const body = await expectOk(await list(player));
  assert.equal(body.itemList[0].currentSceneId, ghost.toHexString());
  assert.equal(body.itemList[0].currentSceneName, null);
});

test('story/summaries returns scene names only for scenes of the requested published stories', async () => {
  const draft = (await expectOk(await stack.post('/api/stories/story/create', { name: 'Koncept' }, { as: 'jan' }), 201))
    .story;
  const draftScene = (
    await expectOk(
      await stack.post(
        '/api/stories/scene/create',
        {
          storyId: draft.id,
          name: 'Tajná scéna',
          content: 'Obsah konceptu',
          type: 'initial',
        },
        { as: 'jan' },
      ),
      201,
    )
  ).scene;
  const ask = (body) => stack.clients.story.request('/internal/story/summaries', { method: 'POST', body });

  const result = await ask({ storyIds: [seedStory.id, draft.id], sceneIds: [s1001.id, s1002.id, draftScene.id] });
  assert.deepEqual(
    result.sceneList.map(({ id, storyId, name }) => [id, storyId, name]).sort(),
    [
      [s1001.id, seedStory.id, s1001.name],
      [s1002.id, seedStory.id, s1002.name],
    ].sort(),
  );
  // Scéna publikovaného příběhu, který v požadavku není, se nevrátí.
  assert.deepEqual((await ask({ storyIds: [draft.id], sceneIds: [s1001.id] })).sceneList, []);
  // Bez sceneIds je odpověď stejná jako dřív (sceneList prázdný).
  assert.deepEqual((await ask({ storyIds: [seedStory.id] })).sceneList, []);
});

// ---------- audit log: actorName ----------

test('audit records carry the session name of the user, diacritics included', async () => {
  const jan = as('jan-names', { name: 'Jan Nováček' });
  const { story } = await expectOk(await post('/api/stories/story/create', { name: 'Ztracený důkaz 2' }, jan), 201);
  const record = await stack.auditLog().findOne({ storyId: new ObjectId(story.id), operation: 'story/create' });
  assert.equal(record.actorId, 'jan-names');
  assert.equal(record.actorName, 'Jan Nováček');

  const moderator = as('moderator', { name: 'Moderátor Věra' });
  const page = await expectOk(
    await fetch(`${stack.gateway}/api/audit/audit/list?actorId=jan-names`, { headers: moderator }),
  );
  assert.equal(page.itemList[0].actorName, 'Jan Nováček');
});

test('denied commands are audited with the name too', async () => {
  const petr = as('petr-denied', { name: 'Petr' });
  await expectError(
    await post(
      '/api/stories/scene/create',
      {
        storyId: seedStory.id,
        name: 'Cizí scéna',
        content: 'x',
        type: 'regular',
      },
      petr,
    ),
    403,
    'userNotAuthorized',
  );
  const record = await stack.auditLog().findOne({ actorId: 'petr-denied', operation: 'scene/create' });
  assert.equal(record.result, 'denied');
  assert.equal(record.actorName, 'Petr');
});

test('a session without a name falls back to the user id as actorName', async () => {
  const { story } = await expectOk(
    await post('/api/stories/story/create', { name: 'Bezejmenný' }, as('no-name', { name: undefined })),
    201,
  );
  const record = await stack.auditLog().findOne({ actorId: 'no-name', operation: 'story/create' });
  assert.ok(story.id);
  assert.equal(record.actorName, 'no-name');
});

test('the name header from a browser is ignored, only the session name counts', async () => {
  await expectOk(
    await post(
      '/api/stories/story/create',
      { name: 'Podvržené jméno' },
      {
        ...as('spoof-check', { name: 'Skutečné jméno' }),
        'x-player-name': encodeURIComponent('Administrátor'),
      },
    ),
    201,
  );
  const record = await stack.auditLog().findOne({ actorId: 'spoof-check' });
  assert.equal(record.actorName, 'Skutečné jméno');
});

test('audit/create requires actorName', async () => {
  const res = await fetch(`${stack.urls.audit}/internal/audit/create`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-service-token': stack.token },
    body: JSON.stringify({ actorId: 'jan', operation: 'story/create', entityType: 'story', result: 'success' }),
  });
  await expectError(res, 400, 'invalidDtoIn');
});

test('parsePlayerName decodes the header and falls back to the player id', () => {
  assert.equal(parsePlayerName(encodeURIComponent('Tomáš Ř.'), 'id'), 'Tomáš Ř.');
  assert.equal(parsePlayerName(undefined, 'id'), 'id');
  assert.equal(parsePlayerName('', 'id'), 'id');
  assert.equal(parsePlayerName('%E0%A4%A', 'id'), 'id');
  assert.equal(parsePlayerName(encodeURIComponent('  \n '), 'id'), 'id');
  assert.equal(parsePlayerName(encodeURIComponent('a'.repeat(300)), 'id').length, 200);
});
