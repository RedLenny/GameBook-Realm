import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { useStack } from '../../server/test/helpers/stack.js';
import { createApp } from '../../server/src/app.js';
import { story as seedStory, scenes as seedScenes } from '../../server/src/seed/ztracenyDukaz.js';
import { createServiceClient } from '../../server/src/shared/serviceClient.js';

// Start / Continue Playthrough FE/BE integration: the frontend's own API calls (httpApi) against the real
// backend (gateway, four services, MongoDB in memory with the seed story), the way the screens use them.
// Checks that the answers have what the components read, and that every error the backend sends for these
// commands, including a service that is down, gets its message from the BUCs (messages.js), not a generic one.

const PREFIX = 'feplaythrough';
// eslint-disable-next-line react-hooks/rules-of-hooks
const stack = useStack(PREFIX);
const PETR = '100000000000000000002';
const OTHER = '100000000000000000003';
const [initial, regular] = seedScenes;

let vite;
let api;
let messages;
let outageGateway;
let target; // gateway the calls go to, when not the stack's own
let as = PETR; // user whose session cookie the calls carry
const realFetch = globalThis.fetch;

// The browser sends the session cookie itself (credentials: 'include'); in Node the test adds it.
before(async () => {
  process.env.VITE_API_URL = 'http://backend.test';
  globalThis.fetch = (url, init = {}) =>
    realFetch(String(url).replace('http://backend.test', target ?? stack.gateway), {
      ...init,
      headers: { ...init.headers, cookie: stack.cookie(as) },
    });

  vite = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    appType: 'custom',
    logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  api = await vite.ssrLoadModule('/src/api/httpApi.js');
  messages = await vite.ssrLoadModule('/src/playthrough/messages.js');
});

after(async () => {
  globalThis.fetch = realFetch;
  if (outageGateway) await new Promise((resolve) => outageGateway.close(resolve));
  await vite.close();
});

// A second gateway over the same services, except that its Gameplay Service is not running (closed port).
async function startOutageGateway() {
  const dead = createApp().listen(0, '127.0.0.1');
  await once(dead, 'listening');
  const deadUrl = `http://127.0.0.1:${dead.address().port}`;
  await new Promise((resolve) => dead.close(resolve));
  const clients = {
    ...stack.clients,
    gameplay: createServiceClient({ name: 'gameplay', url: deadUrl, token: stack.token }),
  };
  outageGateway = createApp({ clients, sessionConfig: { sessionSecret: stack.sessionSecret } }).listen(0, '127.0.0.1');
  await once(outageGateway, 'listening');
  return `http://127.0.0.1:${outageGateway.address().port}`;
}

// Runs fn with the session of another user, then switches back to Petr.
async function asUser(sub, fn) {
  as = sub;
  try {
    return await fn();
  } finally {
    as = PETR;
  }
}

const failure = (promise) =>
  promise.then(
    () => assert.fail('the call should fail'),
    (error) => error,
  );
const bucText = (error, map) => messages.describeError(error, map).text;
const sceneShape = (scene) => {
  assert.equal(typeof scene.id, 'string');
  assert.equal(typeof scene.name, 'string');
  assert.equal(typeof scene.content, 'string');
  assert.ok(['initial', 'regular', 'final'].includes(scene.type), scene.type);
  for (const decision of scene.decisionList) assert.deepEqual(Object.keys(decision).sort(), ['id', 'text']);
};
const progressShape = (progress) => {
  for (const key of ['visitedSceneCount', 'totalSceneCount', 'percent'])
    assert.equal(typeof progress[key], 'number', key);
};

test('start: the detail and the start give what the story detail and SceneCard show', async () => {
  const { story } = await api.storyGet(seedStory.id);
  assert.equal(story.name, seedStory.name);
  assert.equal(story.state, 'published');
  const stats = await api.ratingGetStats(seedStory.id);
  assert.ok('averageRating' in stats && 'ratingCount' in stats);

  const started = await api.playthroughStart({ storyId: seedStory.id });
  assert.equal(started.playthrough.storyName, seedStory.name);
  assert.equal(started.playthrough.state, 'inProgress');
  sceneShape(started.currentScene);
  assert.equal(started.currentScene.id, initial.id);
  assert.equal(started.currentScene.type, 'initial');
  assert.ok(started.currentScene.decisionList.length > 0);
  assert.ok(
    !('targetSceneId' in started.currentScene.decisionList[0]),
    'the player does not see where a decision leads',
  );
  progressShape(started.progress);
});

test('start again: 409 with the playthrough to continue (in-progress dialog), restart abandons it', async () => {
  const conflict = await failure(api.playthroughStart({ storyId: seedStory.id }));
  assert.equal(conflict.status, 409);
  assert.equal(conflict.code, 'playthroughInProgress');
  const oldId = conflict.details.playthroughId;
  assert.equal((await api.playthroughGet(oldId)).playthrough.id, oldId, '"Pokračovat" opens a playthrough that exists');

  const restarted = await api.playthroughStart({ storyId: seedStory.id, restart: true });
  assert.notEqual(restarted.playthrough.id, oldId);
  const abandoned = await failure(api.playthroughGet(oldId));
  assert.equal(abandoned.code, 'playthroughAbandoned');
  assert.equal(messages.describeError(abandoned, messages.CONTINUE_ERRORS).title, 'Hraní bylo ukončeno');
});

test('continue: the list card, "Pokračovat" and decisions work on the saved playthrough until the end', async () => {
  const { itemList } = await api.playthroughList({ state: 'inProgress', pageSize: 50 });
  assert.equal(itemList.length, 1);
  const [item] = itemList;
  assert.equal(item.storyName, seedStory.name);
  assert.equal(typeof item.progressPercent, 'number');
  assert.ok(!Number.isNaN(Date.parse(item.updatedAt)), 'Naposledy hráno');

  const resumed = await api.playthroughGet(item.id);
  assert.equal(resumed.currentScene.id, initial.id);
  progressShape(resumed.progress);

  const toRegular = initial.decisions.find((decision) => decision.targetSceneId === regular.id);
  const next = await api.playthroughChooseDecision({ playthroughId: item.id, decisionId: toRegular.id });
  sceneShape(next.currentScene);
  assert.equal(next.currentScene.id, regular.id);
  assert.ok(next.progress.visitedSceneCount > resumed.progress.visitedSceneCount);
  assert.equal((await api.playthroughGet(item.id)).currentScene.id, regular.id, 'saved by the decision itself');

  // Play on until the story ends (first decision each time).
  let state = next;
  for (let step = 0; step < 10 && state.playthrough.state === 'inProgress'; step += 1) {
    state = await api.playthroughChooseDecision({
      playthroughId: item.id,
      decisionId: state.currentScene.decisionList[0].id,
    });
  }
  assert.equal(state.playthrough.state, 'finished');
  assert.equal(state.currentScene.type, 'final');
  assert.deepEqual(state.currentScene.decisionList, []);
  assert.deepEqual((await api.playthroughList({ state: 'inProgress' })).itemList, []);

  const late = await failure(
    api.playthroughChooseDecision({ playthroughId: item.id, decisionId: initial.decisions[0].id }),
  );
  assert.equal(late.code, 'playthroughNotInProgress');
  assert.match(bucText(late, messages.CHOOSE_ERRORS), /dokončené/);
});

test('errors of the real backend get the BUC messages', async () => {
  const unknown = await failure(api.playthroughStart({ storyId: '6720a1f0c2b5a1d3e4f5ffff' }));
  assert.equal(unknown.code, 'storyNotFound');
  assert.equal(bucText(unknown, messages.START_ERRORS), 'Příběh nebyl nalezen.');

  // A draft of another author cannot be played (A2).
  const { story: draft } = await asUser(OTHER, () =>
    api.storyCreate({ name: 'Rozepsaný příběh', description: 'Koncept', genre: 'Test' }),
  );
  const notPublished = await failure(api.playthroughStart({ storyId: draft.id }));
  assert.equal(notPublished.code, 'storyNotPublished');
  assert.equal(bucText(notPublished, messages.START_ERRORS), 'Tento příběh momentálně není dostupný pro hraní.');

  // Somebody else's playthrough (Continue A2).
  const { playthrough } = await api.playthroughStart({ storyId: seedStory.id, restart: true });
  const foreign = await asUser(OTHER, () => failure(api.playthroughGet(playthrough.id)));
  assert.equal(foreign.code, 'userNotAuthorized');
  assert.equal(bucText(foreign, messages.CONTINUE_ERRORS), 'Nemáte oprávnění pokračovat v tomto hraní.');
});

test('Gameplay Service down: start, continue and a decision show A4, A5 and A6 of the BUCs with retry', async () => {
  const { playthrough } = await api.playthroughStart({ storyId: seedStory.id, restart: true });
  target = await startOutageGateway();
  try {
    await stack.quietly(async () => {
      const start = await failure(api.playthroughStart({ storyId: seedStory.id }));
      assert.ok(start.status >= 500, `${start.status} ${start.code}`);
      assert.deepEqual(
        messages.describeError(start, messages.START_ERRORS),
        messages.START_ERRORS.playthroughCreateFailed,
      );

      const resume = await failure(api.playthroughGet(playthrough.id));
      assert.deepEqual(
        messages.describeError(resume, messages.CONTINUE_ERRORS),
        messages.CONTINUE_ERRORS.playthroughLoadFailed,
      );

      const choose = await failure(
        api.playthroughChooseDecision({ playthroughId: playthrough.id, decisionId: initial.decisions[0].id }),
      );
      const shown = messages.describeError(choose, messages.CHOOSE_ERRORS);
      assert.equal(shown.text, 'Nepodařilo se uložit váš postup. Zkuste to prosím znovu.');
      assert.equal(shown.retry, true);
    });
  } finally {
    target = undefined;
  }
  // Nothing was lost: the playthrough is still at its initial scene.
  assert.equal((await api.playthroughGet(playthrough.id)).currentScene.id, initial.id);
});
