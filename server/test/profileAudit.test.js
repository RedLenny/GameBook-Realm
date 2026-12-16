import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseAuthorities } from '../src/config.js';
import { reportAuthorities } from '../src/gateway/profileAudit.js';
import { expectError, expectOk, useStack } from './helpers/stack.js';

const stack = useStack('profileAudit', { seed: false });

test('profile changes are logged once without disclosing configuration or granting access', async () => {
  const report = (value) => reportAuthorities(stack.clients.audit, parseAuthorities(value));
  assert.deepEqual(await report(''), { changed: false });
  const result = await Promise.all([report('eva@example.test, jan'), report('jan, EVA@example.test,jan')]);
  assert.equal(result.filter((item) => item.changed).length, 1);
  assert.deepEqual(await report('jan,eva@example.test'), { changed: false });
  assert.deepEqual(await report('jan,petr@example.test'), { changed: true });
  assert.deepEqual(await report(''), { changed: true });
  const path = '/api/audit/audit/list';
  const query = { entityType: 'profile' };
  await expectError(await stack.get(path, query, { as: 'jan' }), 403, 'userNotAuthorized');
  const { itemList } = await expectOk(await stack.get(path, query, { as: 'moderator' }));
  assert.deepEqual(
    itemList.map((item) => item.detail),
    [
      { previousCount: 2, count: 0 },
      { previousCount: 2, count: 2 },
      { previousCount: 0, count: 2 },
    ],
  );
  assert.ok(itemList.every((item) => item.operation === 'profile/update' && item.actorId === 'gateway'));
  assert.doesNotMatch(JSON.stringify(itemList), /@|jan|profileDigest/);
  assert.doesNotMatch(JSON.stringify(await stack.auditLog().find().toArray()), /@|jan/);
  assert.equal((await stack.post('/audit/authorities', {})).status, 404);
  assert.equal((await fetch(stack.urls.audit + '/internal/audit/authorities', { method: 'POST' })).status, 401);
});
