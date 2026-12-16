import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { gzip, gunzip } from 'node:zlib';
import { BSON } from 'mongodb';
import { connectDatabase, serviceDbName } from '../src/shared/db.js';

const maxNoi = 1_000_000;
const compress = promisify(gzip);
const unpack = promisify(gunzip);

// Archivace probíhá mimo aplikaci a její DAO. Kanonický Extended JSON zachová
// i typy ObjectId a Date. Otisk v názvu souboru patří rozbalenému obsahu.
async function saveBatch(directory, documents) {
  const data = Buffer.from(documents.map((doc) => BSON.EJSON.stringify(doc, { relaxed: false }) + '\n').join(''));
  const hash = createHash('sha256').update(data).digest('hex');
  const path = join(directory, 'audit-' + hash + '.jsonl.gz');
  try {
    await writeFile(path, await compress(data), { flag: 'wx', mode: 0o600, flush: true });
  } catch (error) {
    // Po přerušení mezi zápisem souboru a přesunem z DB ověříme existující soubor.
    if (error.code !== 'EEXIST') throw error;
  }
  const saved = await unpack(await readFile(path));
  if (!saved.equals(data)) throw new Error('Obsah archivu neodpovídá záznamům v databázi.');
}

// Bez --move pouze spočítá přesah. Z příkazové řádky nelze snížit limit modelu.
export async function archiveAudit(db, { move = false, output } = {}, keep = maxNoi) {
  if (!Number.isSafeInteger(keep) || keep < 1) throw new RangeError('Neplatný limit záznamů.');
  if (move && !output) throw new Error('Pro přesun zadejte cílovou složku --output.');
  const records = db.collection('auditLog');
  const total = await records.countDocuments({});
  const surplus = Math.max(0, total - keep);
  let moved = 0;
  if (move && surplus) {
    // Pevná hranice chrání nejnovější záznamy i při souběhu dvou běhů skriptu.
    const last = await records
      .find({}, { projection: { at: 1 } })
      .sort({ at: -1, _id: -1 })
      .skip(keep)
      .limit(1)
      .next();
    if (last) {
      const filter = { $or: [{ at: { $lt: last.at } }, { at: last.at, _id: { $lte: last._id } }] };
      while (moved < surplus) {
        const batch = await records
          .find(filter)
          .sort({ at: 1, _id: 1 })
          .limit(Math.min(500, surplus - moved))
          .toArray();
        if (!batch.length) break;
        await saveBatch(output, batch);
        const result = await records.deleteMany({ _id: { $in: batch.map((doc) => doc._id) } });
        moved += result.deletedCount;
      }
    }
  }
  return { total, surplus, moved };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { move: { type: 'boolean' }, output: { type: 'string' } } });
  let connection;
  try {
    if (values.move && !values.output) throw new Error('Pro přesun zadejte cílovou složku --output.');
    connection = await connectDatabase({ dbName: serviceDbName('audit') });
    const { total, surplus, moved } = await archiveAudit(connection.db, values);
    console.log(`Celkem před archivací: ${total}. Nad limit: ${surplus}. Přesunuto: ${moved}.`);
  } catch (error) {
    console.error('Archivace selhala.', values.move && !values.output ? error.message : (error.code ?? error.name));
    process.exitCode = 1;
  } finally {
    await connection?.close();
  }
}
