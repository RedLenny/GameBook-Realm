import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, beforeEach, test } from 'node:test';
import { createTestServer } from '../vite.testing.mjs';
import { createApp } from '../../server/src/app.js';

// FE API client: requests through the gateway, error contract, 401 handling and the mock.
let backend;
let vite;
let client;
let httpApi;
let mockApi;
let calls;
const realFetch = globalThis.fetch;

before(async () => {
  backend = createApp().listen(0);
  await once(backend, 'listening');
  process.env.VITE_API_URL = `http://127.0.0.1:${backend.address().port}`;
  vite = await createTestServer();
  client = await vite.ssrLoadModule('/src/api/apiClient.js');
  httpApi = await vite.ssrLoadModule('/src/api/httpApi.js');
  mockApi = await vite.ssrLoadModule('/src/api/mockApi.js');
});

after(async () => {
  globalThis.fetch = realFetch;
  await vite.close();
  backend.close();
});

beforeEach(() => {
  globalThis.fetch = realFetch;
  calls = [];
});

// Replaces fetch with one that records the call and answers with the given response.
function respond(status, body, { raw } = {}) {
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(raw ?? (body === undefined ? null : JSON.stringify(body)), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  };
}
const caught = (promise) =>
  promise.then(
    () => assert.fail('the call should fail'),
    (error) => error,
  );

test('GET sends the session cookie and builds the query without empty values', async () => {
  respond(200, { itemList: [] });
  await httpApi.storyList({ state: 'draft', pageIndex: 0, pageSize: undefined });
  const [{ url, init }] = calls;
  assert.equal(url, `${process.env.VITE_API_URL}/api/stories/story/list?state=draft&pageIndex=0`);
  assert.equal(init.method, 'GET');
  assert.equal(init.credentials, 'include');
  assert.equal(init.body, undefined);
  assert.equal(init.headers['content-type'], undefined);
});

test('storyGet combines all scene pages and refuses a partial or changing graph', async () => {
  const story = { id: '6720a1f0c2b5a1d3e4f50001', sceneCount: 3, state: 'draft', updatedAt: '2026-12-01T18:00:00Z' };
  const sceneList = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const first = { story, sceneList: sceneList.slice(0, 2), nextSceneOffset: 2, uuAppErrorMap: {} };
  const last = { story, sceneList: sceneList.slice(2) };
  const request = async (second) => {
    const pages = [first, second];
    const id = story.id.toUpperCase();
    globalThis.fetch = async (url) => {
      const expected = pages.length === 2 ? `?id=${id}` : `?id=${id}&sceneOffset=2`;
      assert.equal(new URL(url).search, expected);
      return Response.json(pages.shift());
    };
    return httpApi.storyGet(id);
  };
  assert.deepEqual(await request(last), { story, sceneList, uuAppErrorMap: {} });
  for (const change of [
    { story: { ...story, id: '6720a1f0c2b5a1d3e4f50002' } },
    { story: { ...story, state: 'published' } },
    { story: { ...story, sceneCount: 4 } },
    { story: { ...story, updatedAt: '2026-12-01T18:01:00Z' } },
    { sceneList: [] },
    { sceneList: [sceneList[0]] },
    { sceneList: [sceneList[0], sceneList[2]] },
    { nextSceneOffset: 2 },
  ]) {
    await assert.rejects(request({ ...last, ...change }), { status: 409, code: 'storyChanged' });
  }
});

test('POST sends JSON with only the command fields', async () => {
  respond(201, { scene: {} });
  await httpApi.decisionCreate({ sceneId: 's', text: 'Jít', targetSceneId: 't', extra: 'x' });
  const [{ url, init }] = calls;
  assert.ok(url.endsWith('/api/stories/decision/create'));
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['content-type'], 'application/json');
  assert.deepEqual(JSON.parse(init.body), { sceneId: 's', text: 'Jít', targetSceneId: 't' });
});

test('the gateway error contract becomes ApiError', async () => {
  respond(409, {
    error: 'Hráč už má tento příběh rozehraný.',
    code: 'playthroughInProgress',
    details: { playthroughId: 'p1' },
    requestId: 'r1',
  });
  const error = await caught(httpApi.playthroughStart({ storyId: 'abc' }));
  assert.ok(error instanceof client.ApiError);
  assert.ok(client.isApiError(error));
  assert.deepEqual(
    {
      status: error.status,
      code: error.code,
      message: error.message,
      details: error.details,
      requestId: error.requestId,
    },
    {
      status: 409,
      code: 'playthroughInProgress',
      message: 'Hráč už má tento příběh rozehraný.',
      details: { playthroughId: 'p1' },
      requestId: 'r1',
    },
  );
  assert.deepEqual(JSON.parse(calls[0].init.body), { storyId: 'abc', restart: false });
});

test('unreachable backend, 5xx without a body and invalid JSON have clear errors', async () => {
  globalThis.fetch = async () => {
    throw new TypeError('fetch failed');
  };
  let error = await caught(httpApi.storyGet('x'));
  assert.deepEqual([error.status, error.code, error.message], [0, 'NETWORK_ERROR', 'Backend není dostupný']);

  respond(502, undefined, { raw: '<html>Bad gateway</html>' });
  error = await caught(httpApi.storyGet('x'));
  assert.deepEqual([error.status, error.code, error.message], [502, 'SERVICE_UNAVAILABLE', 'Backend není dostupný']);

  respond(200, undefined, { raw: 'not json' });
  error = await caught(httpApi.storyGet('x'));
  assert.equal(error.code, 'INVALID_RESPONSE');

  respond(204);
  assert.equal(await httpApi.logout(), null);
});

test('a cancelled request is not reported as a backend failure', async () => {
  globalThis.fetch = async (_url, init) => {
    await new Promise((resolve) => init.signal.addEventListener('abort', resolve));
    throw new DOMException('The operation was aborted.', 'AbortError');
  };
  const controller = new AbortController();
  const pending = caught(httpApi.playthroughGet('x', { signal: controller.signal }));
  controller.abort();
  assert.equal((await pending).name, 'AbortError');
});

test('401 notifies onUnauthorized listeners, getMe returns null without notifying', async () => {
  const seen = [];
  const unsubscribe = client.onUnauthorized((error) => seen.push(error.code));
  try {
    respond(401, { error: 'Nejste přihlášen.', code: 'NOT_AUTHENTICATED' });
    assert.equal(await httpApi.getMe(), null);
    assert.deepEqual(seen, []);

    await caught(httpApi.playthroughList());
    assert.deepEqual(seen, ['NOT_AUTHENTICATED']);
  } finally {
    unsubscribe();
  }
  await caught(httpApi.playthroughList());
  assert.equal(seen.length, 1, 'no call after unsubscribe');
});

test('through the real gateway: a command without a session is 401 NOT_AUTHENTICATED', async () => {
  const seen = [];
  const unsubscribe = client.onUnauthorized((error) => seen.push(error.status));
  try {
    const error = await caught(httpApi.storyGet('6720a1f0c2b5a1d3e4f50001'));
    assert.equal(error.status, 401);
    assert.equal(error.code, 'NOT_AUTHENTICATED');
    assert.deepEqual(seen, [401]);
  } finally {
    unsubscribe();
  }
  assert.equal(httpApi.loginUrl(), `${process.env.VITE_API_URL}/api/auth/google`);
});

test('mock: search, play to the end, read the playthrough and rate', async () => {
  const me = await mockApi.getMe();
  assert.equal(me.name, 'Petr');
  assert.deepEqual(me.profileList, ['Users', 'Authorities']);

  const found = await mockApi.storySearch({ query: 'důkaz' });
  assert.equal(found.pageInfo.total, 1);
  const [{ id: storyId }] = found.itemList;

  const started = await mockApi.playthroughStart({ storyId });
  const { id } = started.playthrough;
  assert.equal(started.currentScene.decisionList.length, 2);
  assert.ok(started.currentScene.decisionList.every((decision) => !('targetSceneId' in decision)));
  const again = await caught(mockApi.playthroughStart({ storyId }));
  assert.deepEqual([again.status, again.code, again.details], [409, 'playthroughInProgress', { playthroughId: id }]);

  const read = await mockApi.playthroughGet(id);
  assert.deepEqual(read.currentScene, started.currentScene);
  const listed = await mockApi.playthroughList();
  assert.equal(listed.pageInfo.total, 1);
  assert.equal(listed.pageInfo.pageSize, 50);
  assert.equal(listed.itemList[0].currentSceneName, started.currentScene.name);

  const early = await caught(mockApi.ratingCreate({ playthroughId: id, stars: 4 }));
  assert.equal(early.code, 'playthroughNotFinished');

  let step = started;
  while (step.playthrough.state === 'inProgress') {
    step = await mockApi.playthroughChooseDecision({
      playthroughId: id,
      decisionId: step.currentScene.decisionList[0].id,
    });
  }
  assert.equal(step.currentScene.type, 'final');
  assert.deepEqual(step.currentScene.decisionList, []);
  assert.equal((await mockApi.playthroughGet(id)).playthrough.state, 'finished');

  const rated = await mockApi.ratingCreate({ playthroughId: id, stars: 4 });
  assert.deepEqual([rated.rating.stars, rated.averageRating, rated.ratingCount], [4, 4, 1]);
  assert.equal((await caught(mockApi.ratingCreate({ playthroughId: id, stars: 5 }))).code, 'ratingAlreadyExists');
  assert.equal((await mockApi.ratingGetStats(storyId)).ratingCount, 1);
  assert.equal((await mockApi.ratingGetMine(storyId)).stars, rated.rating.stars);
});

test('mock: create a story, publish it and the author cannot rate it', async () => {
  const { story } = await mockApi.storyCreate({ name: '  Nový příběh  ' });
  assert.equal(story.name, 'Nový příběh');
  const check = await caught(mockApi.storyPublish(story.id));
  assert.equal(check.code, 'publishCheckFailed');
  assert.deepEqual(
    check.details.issueList.map(({ code }) => code),
    ['missingInitialScene', 'missingFinalScene'],
  );

  const { scene: start } = await mockApi.sceneCreate({
    storyId: story.id,
    name: 'Začátek',
    content: 'Text',
    type: 'initial',
  });
  const { scene: end } = await mockApi.sceneCreate({
    storyId: story.id,
    name: 'Konec',
    content: 'Text',
    type: 'final',
  });
  assert.equal(
    (await caught(mockApi.sceneCreate({ storyId: story.id, name: 'Druhý', content: 'Text', type: 'initial' }))).code,
    'initialSceneAlreadyExists',
  );
  assert.equal(
    (await caught(mockApi.decisionCreate({ sceneId: start.id, text: 'Zpět', targetSceneId: start.id }))).code,
    'targetSceneSameAsSource',
  );
  assert.equal(
    (await caught(mockApi.decisionCreate({ sceneId: end.id, text: 'Zpět', targetSceneId: start.id }))).code,
    'finalSceneDecisionForbidden',
  );
  await mockApi.decisionCreate({ sceneId: start.id, text: 'Dál', targetSceneId: end.id });
  assert.equal(
    (await caught(mockApi.sceneUpdate({ id: start.id, name: 'Z', content: 'T', type: 'final' }))).code,
    'finalSceneHasDecisions',
  );
  assert.equal((await caught(mockApi.sceneDelete({ id: start.id }))).code, 'sceneIsInitial');

  const draft = await mockApi.storyGet(story.id);
  assert.equal(draft.sceneList.length, 2);
  assert.equal((await mockApi.storyList({ state: 'draft' })).pageInfo.total, 1);

  const published = await mockApi.storyPublish(story.id);
  assert.equal(published.story.state, 'published');
  assert.equal(published.story.sceneCount, draft.sceneList.length);
  const catalogue = await mockApi.storySearch();
  const dates = catalogue.itemList.map((item) => Date.parse(item.publishedAt));
  assert.deepEqual(
    dates,
    [...dates].sort((a, b) => b - a),
  );
  const notEditable = await caught(
    mockApi.sceneCreate({ storyId: story.id, name: 'X', content: 'Y', type: 'regular' }),
  );
  assert.deepEqual([notEditable.status, notEditable.code], [409, 'storyNotEditable']);

  const { playthrough } = await mockApi.playthroughStart({ storyId: story.id });
  await mockApi.playthroughChooseDecision({
    playthroughId: playthrough.id,
    decisionId: (await mockApi.playthroughGet(playthrough.id)).currentScene.decisionList[0].id,
  });
  assert.equal(
    (await caught(mockApi.ratingCreate({ playthroughId: playthrough.id, stars: 5 }))).code,
    'ownStoryRatingForbidden',
  );
});

test('mock: invalid input, unknown ids and logout behave like the backend', async () => {
  const invalid = await caught(mockApi.storyGet('abc'));
  assert.deepEqual([invalid.status, invalid.code, invalid.message], [400, 'invalidDtoIn', 'DtoIn není platný.']);
  const missing = await caught(mockApi.playthroughGet('aaaaaaaaaaaaaaaaaaaaaaaa'));
  assert.deepEqual([missing.status, missing.code, missing.message], [404, 'playthroughNotFound', 'Hraní neexistuje.']);
  assert.ok(missing instanceof client.ApiError);

  await mockApi.logout();
  assert.equal(await mockApi.getMe(), null);
  const signedOut = await caught(mockApi.storyList());
  assert.deepEqual([signedOut.status, signedOut.code], [401, 'NOT_AUTHENTICATED']);
  mockApi.loginUrl();
  assert.equal((await mockApi.getMe()).name, 'Petr');
});

test('mock: scene/delete refuses legacy confirmation when decisions lead to the scene, like the backend', async () => {
  const { story } = await mockApi.storyCreate({ name: 'Mazání scén' });
  const { scene: start } = await mockApi.sceneCreate({
    storyId: story.id,
    name: 'Začátek',
    content: 'Text',
    type: 'initial',
  });
  const { scene: kitchen } = await mockApi.sceneCreate({
    storyId: story.id,
    name: 'Kuchyně',
    content: 'Text',
    type: 'regular',
  });
  await mockApi.decisionCreate({ sceneId: start.id, text: 'Do kuchyně', targetSceneId: kitchen.id });

  const blocked = await caught(mockApi.sceneDelete({ id: kitchen.id }));
  assert.deepEqual(
    [blocked.status, blocked.code, blocked.details.incomingDecisionCount],
    [409, 'sceneHasIncomingDecisions', 1],
  );
  const confirmed = await caught(mockApi.sceneDelete({ id: kitchen.id, removeIncomingDecisions: true }));
  assert.equal(confirmed.code, 'sceneHasIncomingDecisions');
  const [{ decisionId }] = confirmed.details.incomingDecisionList;
  const updated = await mockApi.decisionUpdate({
    sceneId: start.id,
    decisionId,
    text: 'Do druhé místnosti',
    targetSceneId: kitchen.id,
  });
  assert.equal(updated.scene.decisions[0].text, 'Do druhé místnosti');
  await mockApi.decisionDelete({ sceneId: start.id, decisionId });
  const deleted = await mockApi.sceneDelete({ id: kitchen.id });
  assert.deepEqual(deleted, {
    deletedSceneId: kitchen.id,
    storyId: story.id,
    removedIncomingDecisionCount: 0,
    uuAppErrorMap: {},
  });
  assert.deepEqual((await mockApi.storyGet(story.id)).sceneList.find(({ id }) => id === start.id).decisions, []);
  const check = await caught(mockApi.storyPublish(story.id));
  assert.deepEqual(check.details.issueList, [
    { code: 'missingFinalScene', sceneId: null },
    { code: 'deadEndScene', sceneId: start.id },
  ]);
});

test('mock: playthrough/get returns history and rejects an abandoned playthrough, like the backend', async () => {
  const [{ id: storyId }] = (await mockApi.storySearch({ query: 'důkaz' })).itemList;
  const first = await mockApi.playthroughStart({ storyId, restart: true });
  const step = await mockApi.playthroughChooseDecision({
    playthroughId: first.playthrough.id,
    decisionId: first.currentScene.decisionList[0].id,
  });
  const read = await mockApi.playthroughGet(first.playthrough.id);
  assert.deepEqual(
    read.playthrough.history.map(({ sceneId }) => sceneId),
    [first.currentScene.id],
  );
  assert.equal(read.currentScene.id, step.currentScene.id);

  await mockApi.playthroughStart({ storyId, restart: true });
  const abandoned = await caught(mockApi.playthroughGet(first.playthrough.id));
  assert.deepEqual([abandoned.status, abandoned.code], [409, 'playthroughAbandoned']);
});

test('mock: a late create request cannot undo a deletion', async () => {
  const options = { requestKey: 'b'.repeat(32) };
  const draft = { name: 'Opakované odeslání' };
  const { story } = await mockApi.storyCreate(draft, options);
  const input = { storyId: story.id, name: 'Úvod', content: 'Text', type: 'initial' };
  const { scene: start } = await mockApi.sceneCreate(input);
  const ending = { ...input, type: 'final', name: 'Konec' };
  const { scene: end } = await mockApi.sceneCreate(ending, options);
  const choice = { sceneId: start.id, text: 'Dál', targetSceneId: end.id };
  const { scene } = await mockApi.decisionCreate(choice, options);
  await mockApi.decisionDelete({ sceneId: start.id, decisionId: scene.decisions[0].id });
  await assert.rejects(mockApi.decisionCreate(choice, options), { code: 'requestKeyConflict' });
  await mockApi.sceneDelete({ id: end.id });
  await assert.rejects(mockApi.sceneCreate(ending, options), { code: 'requestKeyConflict' });
  await mockApi.storyDeleteDraft(story.id);
  await assert.rejects(mockApi.storyCreate(draft, options), { code: 'requestKeyConflict' });
});
