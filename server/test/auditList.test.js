import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expectError, expectOk, MODERATOR, useStack } from './helpers/stack.js';

// Audit log – audit/list (BE, profil Authorities).
// Jan vytváří příběh „Ztracený důkaz“, Petr hodnotí; moderátor (Authorities) čte audit log.
const stack = useStack('auditList', { seed: false });
const JAN = 'jan';
const PETR = 'petr';
const STORY = '6720a1f0c2b5a1d3e4f50001';
const OTHER_STORY = '6720a1f0c2b5a1d3e4f50002';

const list = (query = {}, { as = MODERATOR } = {}) => stack.get('/api/audit/audit/list', query, { as });
const record = (attributes) =>
  stack.daos.audit.records.create(
    {
      actorId: JAN,
      actorName: 'Jan',
      actorProfiles: ['Users'],
      operation: 'story/create',
      entityType: 'story',
      entityId: STORY,
      storyId: STORY,
      result: 'success',
      errorCode: null,
      detail: {},
      ...attributes,
    },
    'test-request',
  );

let seeded;
async function seed() {
  if (seeded) return seeded;
  await stack.auditLog().deleteMany({});
  seeded = [
    await record({ at: '2026-11-13T10:00:00Z' }),
    await record({ operation: 'scene/create', entityType: 'scene', entityId: 'scene-1', at: '2026-11-13T10:05:00Z' }),
    await record({
      operation: 'story/publish',
      result: 'error',
      errorCode: 'publishCheckFailed',
      detail: { errorCount: 3 },
      at: '2026-11-13T10:10:00Z',
    }),
    await record({
      actorId: PETR,
      actorName: 'Petr',
      operation: 'rating/create',
      entityType: 'rating',
      entityId: null,
      storyId: OTHER_STORY,
      result: 'denied',
      errorCode: 'ownStoryRatingForbidden',
      at: '2026-11-13T10:15:00Z',
    }),
  ].map(({ record: item }) => item);
  return seeded;
}

test('audit/list returns the newest records first with pageInfo for Authorities', async () => {
  const records = await seed();
  const body = await expectOk(await list());
  assert.deepEqual(
    body.itemList.map((item) => item.operation),
    ['rating/create', 'story/publish', 'scene/create', 'story/create'],
  );
  assert.deepEqual(body.pageInfo, { pageIndex: 0, pageSize: 20, total: 4 });
  assert.deepEqual(body.uuAppErrorMap, {});
  // Záznam má tvar auditLogSchema včetně id, requestId a času v ISO 8601.
  assert.deepEqual(body.itemList[1], { ...records[2], requestId: 'test-request' });
  assert.equal(body.itemList[1].at, '2026-11-13T10:10:00.000Z');
});

test('audit/list filters by actorId, storyId, entityType and result', async () => {
  await seed();
  const ops = async (query) => (await expectOk(await list(query))).itemList.map((item) => item.operation);
  assert.deepEqual(await ops({ actorId: PETR }), ['rating/create']);
  assert.deepEqual(await ops({ storyId: STORY }), ['story/publish', 'scene/create', 'story/create']);
  assert.deepEqual(await ops({ entityType: 'scene' }), ['scene/create']);
  assert.deepEqual(await ops({ result: 'error' }), ['story/publish']);
  assert.deepEqual(await ops({ actorId: JAN, entityType: 'story', result: 'success' }), ['story/create']);
  const empty = await expectOk(await list({ actorId: 'nikdo' }));
  assert.deepEqual(empty.itemList, []);
  assert.equal(empty.pageInfo.total, 0);
});

test('audit/list pages through the records (flat and nested pageInfo)', async () => {
  await seed();
  const second = await expectOk(await list({ pageIndex: '1', pageSize: '3' }));
  assert.deepEqual(
    second.itemList.map((item) => item.operation),
    ['story/create'],
  );
  assert.deepEqual(second.pageInfo, { pageIndex: 1, pageSize: 3, total: 4 });
  const nested = await expectOk(await list({ 'pageInfo[pageIndex]': '0', 'pageInfo[pageSize]': '2' }));
  assert.deepEqual(nested.pageInfo, { pageIndex: 0, pageSize: 2, total: 4 });
  assert.equal(nested.itemList.length, 2);
});

test('audit/list is only for the Authorities profile', async () => {
  await expectError(await list({}, { as: JAN }), 403, 'userNotAuthorized', { requiredProfile: 'Authorities' });
  await expectError(await list({}, { as: null }), 401, 'NOT_AUTHENTICATED');
  // Služba profil ověřuje i sama, kdyby ji někdo volal mimo gateway bez Authorities.
  const res = await fetch(`${stack.urls.audit}/api/audit/audit/list`, {
    headers: { 'x-service-token': stack.token, 'x-player-id': JAN, 'x-player-profiles': 'Users' },
  });
  await expectError(res, 403, 'userNotAuthorized');
  const anonymous = await fetch(`${stack.urls.audit}/api/audit/audit/list`, { headers: { 'x-player-id': MODERATOR } });
  assert.equal(anonymous.status, 401);
});

test('audit/list validates dtoIn and warns about unsupported keys', async () => {
  await expectError(await list({ pageSize: '101' }), 400, 'invalidDtoIn');
  await expectError(await list({ pageIndex: '-1' }), 400, 'invalidDtoIn');
  await expectError(await list({ storyId: 'neni-id' }), 400, 'invalidDtoIn');
  await expectError(await list({ entityType: 'user' }), 400, 'invalidDtoIn');
  await expectError(await list({ result: 'ok' }), 400, 'invalidDtoIn');
  const body = await expectOk(await list({ sort: 'asc' }));
  assert.deepEqual(body.uuAppErrorMap, { unsupportedKeys: { unsupportedKeyList: ['sort'] } });
});

test('audit/list itself is not audited and other audit paths stay hidden', async () => {
  await seed();
  const before = await stack.auditLog().countDocuments();
  await expectOk(await list());
  assert.equal(await stack.auditLog().countDocuments(), before);
  for (const path of ['/api/audit/events', '/api/audit/audit/create', '/api/audit/health']) {
    assert.equal((await stack.get(path, {}, { as: MODERATOR })).status, 404);
  }
});

test('audit/list shows records written by real commands (Jan creates a story)', async () => {
  await stack.auditLog().deleteMany({});
  seeded = null;
  const { story } = await expectOk(
    await stack.post(
      '/api/stories/story/create',
      {
        name: 'Ztracený důkaz',
        description: 'Detektivka v kavárně',
        genre: 'Detektivka',
      },
      { as: JAN },
    ),
    201,
  );
  const body = await expectOk(await list({ storyId: story.id }));
  assert.equal(body.itemList.length, 1);
  assert.equal(body.itemList[0].operation, 'story/create');
  assert.equal(body.itemList[0].actorId, JAN);
  assert.equal(body.itemList[0].result, 'success');
});
