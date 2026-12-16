import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MongoClient, ObjectId } from 'mongodb';
import { MongoMemoryReplSet, MongoMemoryServer } from 'mongodb-memory-server';
import { createPlaythroughDao } from '../src/services/gameplay/dao/playthroughDao.js';

for (const replica of [false, true]) {
  test(
    'a failed restart preserves the exact saved game on ' + (replica ? 'a replica set' : 'standalone MongoDB'),
    async (t) => {
      const mongo = replica
        ? await MongoMemoryReplSet.create({ replSet: { count: 1 } })
        : await MongoMemoryServer.create();
      const client = new MongoClient(mongo.getUri());
      t.after(async () => {
        await client.close();
        await mongo.stop();
      });
      await client.connect();
      const db = client.db('restart_checks');
      const dao = createPlaythroughDao(db);
      await dao.ensureIndexes();
      const id = () => new ObjectId().toHexString();
      const input = { storyId: id(), playerId: 'petr', initialSceneId: id(), storyName: 'Kavárna' };
      const first = await dao.create(input);
      const saved = await dao.recordDecision(first.id, {
        sceneId: input.initialSceneId,
        decisionId: id(),
        targetSceneId: id(),
        historyLength: 0,
      });
      // Přechod do abandoned je povolený, vložení náhradního hraní selže.
      await db.command({ collMod: 'playthroughs', validator: { state: { $ne: 'inProgress' } } });
      const log = t.mock.method(console, 'error', () => {});
      await assert.rejects(dao.restart(saved, input));
      // Na samostatném serveru validátor zabrání i okamžité obnově, v replice vše vrátí transakce.
      assert.deepEqual(
        log.mock.calls.map(({ arguments: [entry] }) => entry.operation),
        replica ? [] : ['restart/recover'],
      );
      log.mock.restore();
      await db.command({ collMod: 'playthroughs', validator: {} });
      const afterRestart = createPlaythroughDao(db);
      assert.deepEqual(await afterRestart.findInProgress(input.storyId, input.playerId), saved);
      assert.deepEqual(await afterRestart.get(first.id), saved);
      const next = await afterRestart.restart(saved, input);
      assert.equal((await dao.get(first.id)).state, 'abandoned');
      assert.equal((await dao.findInProgress(input.storyId, input.playerId)).id, next.id);
      assert.equal(await dao.collection.countDocuments({ state: 'inProgress' }), 1);
    },
  );
}
