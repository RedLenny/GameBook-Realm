import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { BSON, ObjectId } from 'mongodb';
import { archiveAudit } from '../scripts/archive-audit.mjs';
import { useStack } from './helpers/stack.js';

const stack = useStack('archiveAudit', { seed: false });

test('external audit maintenance checks overflow without writing and moves only verified batches', async (t) => {
  const db = stack.db('audit');
  const records = stack.auditLog();
  const output = await mkdtemp(join(tmpdir(), 'gbr-audit-'));
  t.after(() => rm(output, { recursive: true, force: true }));
  const items = Array.from({ length: 504 }, (_, i) => ({
    _id: new ObjectId(),
    storyId: new ObjectId(),
    at: new Date(1700000000000 + Math.floor(i / 2)),
    operation: 'story/create',
    actorName: 'Štěpán',
    detail: { name: 'Kavárna ' + i },
  }));
  await records.insertMany([...items].reverse());
  assert.deepEqual(await archiveAudit(db), { total: 504, surplus: 0, moved: 0 });
  assert.deepEqual(await archiveAudit(db, { output }, 3), { total: 504, surplus: 501, moved: 0 });
  await assert.rejects(archiveAudit(db, { move: true }, 3), /--output/);
  await assert.rejects(archiveAudit(db, { move: true, output: join(output, 'missing') }, 3), { code: 'ENOENT' });
  assert.equal(await records.countDocuments(), 504);
  assert.deepEqual(await readdir(output), []);

  const moving = { move: true, output };
  assert.deepEqual(await archiveAudit(db, moving, 3), { total: 504, surplus: 501, moved: 501 });
  assert.deepEqual(await records.find().sort({ at: 1, _id: 1 }).toArray(), items.slice(-3));
  assert.deepEqual(await archiveAudit(db, moving, 3), { total: 3, surplus: 0, moved: 0 });
  const files = await readdir(output);
  assert.equal(files.length, 2);
  const archived = [];
  for (const file of files) {
    const data = gunzipSync(await readFile(join(output, file)));
    assert.equal(file, 'audit-' + createHash('sha256').update(data).digest('hex') + '.jsonl.gz');
    archived.push(
      ...data
        .toString()
        .trimEnd()
        .split('\n')
        .map((line) => BSON.EJSON.parse(line)),
    );
  }
  assert.deepEqual(
    archived.sort((a, b) => String(a._id).localeCompare(String(b._id))),
    items.slice(0, -3),
  );
  // Obnovení dat po přerušeném běhu, tentokrát s poškozeným archivem.
  await records.insertMany(items.slice(0, -3));
  for (const file of files) await writeFile(join(output, file), 'poškozený obsah');
  await assert.rejects(archiveAudit(db, moving, 3));
  assert.equal(await records.countDocuments(), 504);
});
