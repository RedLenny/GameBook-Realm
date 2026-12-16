import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createAuditClient } from '../src/shared/auditClient.js';
import { expectError, expectOk, useStack } from './helpers/stack.js';

const stack = useStack('auditRecovery', { seed: false });

test('an invalid command is recorded without retaining the rejected text', async () => {
  await expectError(
    await stack.post('/api/stories/story/create', { name: '', description: 'Neukládat' }),
    400,
    'invalidDtoIn',
  );
  const record = await stack.auditLog().findOne({ operation: 'story/create', errorCode: 'invalidDtoIn' });
  assert.equal(record.actorId, 'jan');
  assert.equal(record.result, 'denied');
  assert.deepEqual(record.detail, {});
  assert.equal(JSON.stringify(record).includes('Neukládat'), false);
});

test('a saved story survives an audit outage and is logged once even after a lost reply', async () => {
  const pending = stack.db('story').collection('pendingAudit');
  const original = stack.clients.audit.request;
  let calls = 0;
  stack.clients.audit.request = async (path, options) => {
    calls++;
    if (calls === 1) throw new Error('Offline');
    const result = await original(path, options);
    if (calls === 2) throw new Error('Saved but no reply');
    return result;
  };
  try {
    await stack.quietly(async () => {
      const { story } = await expectOk(await stack.post('/api/stories/story/create', { name: 'Koncept' }), 201);
      const entry = await pending.findOne({ 'record.entityId': story.id });
      assert.equal(entry.record.result, 'success');
      assert.equal(await stack.auditLog().countDocuments({ entityId: story.id }), 0);
      for (let i = 0; i < 140 && (await pending.countDocuments()); i++) await delay(50);
      assert.equal(await pending.countDocuments(), 0);
      assert.equal(calls, 3);
      const records = await stack.auditLog().find({ entityId: story.id }).toArray();
      assert.equal(records.length, 1);
      assert.equal(records[0]._id.toHexString(), entry.record.id);
      assert.equal(records[0].at.toISOString(), entry.record.at);
      assert.equal(records[0].requestId, entry.requestId);
    });
  } finally {
    stack.clients.audit.request = original;
  }
});

test('a fresh service can resume pending audit writes from its own database', async () => {
  const db = stack.db('discovery');
  const offline = createAuditClient(
    {
      request: async () => {
        throw new Error('Offline');
      },
    },
    'discovery',
    db,
  );
  await stack.quietly(() =>
    offline.tryCreate(
      {
        actorId: 'petr',
        actorName: 'Petr',
        actorProfiles: ['Users'],
        operation: 'rating/create',
        entityType: 'rating',
        result: 'success',
      },
      { requestId: 'recovery-test' },
    ),
  );
  offline.retries.stop();
  assert.equal(await db.collection('pendingAudit').countDocuments(), 1);
  const restarted = createAuditClient(stack.clients.audit, 'discovery', db);
  restarted.retries.schedule(0);
  try {
    for (let i = 0; i < 100 && (await db.collection('pendingAudit').countDocuments()); i++) await delay(20);
    assert.equal(await db.collection('pendingAudit').countDocuments(), 0);
    assert.equal(await stack.auditLog().countDocuments({ requestId: 'recovery-test' }), 1);
  } finally {
    restarted.retries.stop();
  }
});

test('a permanently rejected audit write is retained without blocking the next record', async () => {
  const db = stack.db('gameplay');
  const pending = db.collection('pendingAudit');
  const input = {
    actorId: 'petr',
    actorName: 'Petr',
    actorProfiles: ['Users'],
    operation: 'playthrough/start',
    entityType: 'playthrough',
    result: 'success',
  };
  await pending.insertMany([
    { _id: 'bad', record: { ...input, operation: '' }, requestId: 'bad-record' },
    { _id: 'good', record: input, requestId: 'next-record' },
  ]);
  const audit = createAuditClient(stack.clients.audit, 'gameplay', db);
  try {
    await stack.quietly(async () => {
      audit.retries.schedule(0);
      for (let i = 0; i < 100 && (await pending.findOne({ _id: 'good' })); i++) await delay(20);
    });
    assert.equal((await pending.findOne({ _id: 'bad' })).rejected, 'invalidDtoIn');
    assert.equal(await pending.countDocuments(), 1);
    assert.equal(await stack.auditLog().countDocuments({ requestId: 'next-record' }), 1);
  } finally {
    audit.retries.stop();
  }
});
