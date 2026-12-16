import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { newId } from './db.js';
import { retryWork } from './retryWork.js';

const eventRetryDelays = [500, 1500, 4000, 8000];
const transientErrors = new Set(['DATABASE_UNAVAILABLE', 'SERVICE_UNAVAILABLE', 'SERVICE_TIMEOUT']);

export function createAuditClient(client, source, db) {
  const create = (record, { requestId } = {}) =>
    client.request('/internal/audit/create', { method: 'POST', requestId, body: record });
  // Audit je samostatná služba. Při výpadku uchová původní služba záznam
  // i s id a časem, aby se po ztrátě odpovědi v auditním logu neobjevil dvakrát.
  const retries = retryWork(source + '/retryAudit', async () => {
    const pending = db.collection('pendingAudit');
    const batch = await pending
      .find({ rejected: { $exists: false } })
      .sort({ _id: 1 })
      .limit(25)
      .toArray();
    for (const { _id, record, requestId } of batch) {
      try {
        await create(record, { requestId });
        await pending.deleteOne({ _id });
      } catch (error) {
        // Vadný záznam zůstane uložený pro kontrolu, ale nezastaví zbytek fronty.
        if (!['invalidDtoIn', 'auditIdConflict'].includes(error.code)) throw error;
        await pending.updateOne({ _id }, { $set: { rejected: error.code } });
        console.error({ operation: source + '/retryAudit', requestId, code: error.code });
      }
    }
    return batch.length === 25;
  });
  async function tryCreate(input, { requestId } = {}) {
    const record = { id: newId().toHexString(), at: new Date().toISOString(), ...input };
    try {
      return await create(record, { requestId });
    } catch (error) {
      console.error({ requestId, message: 'audit record failed', operation: record.operation, code: error.code });
      if (db) {
        try {
          // Stejná serializace jako u HTTP, včetně vynechání nepovinných polí.
          await db.collection('pendingAudit').updateOne(
            { _id: record.id },
            {
              $setOnInsert: { record: JSON.parse(JSON.stringify(record)), requestId },
            },
            { upsert: true },
          );
          retries.schedule();
        } catch (queueError) {
          console.error({ requestId, message: 'audit queue failed', code: queueError.code ?? queueError.name });
        }
      }
      return null;
    }
  }

  // Neplatné dtoIn se k obsluze příkazu nedostane. Neukládáme hodnoty
  // neověřených polí ani jejich obsah, jen jméno příkazu a kód zamítnutí.
  function auditInvalidInput(error, req, _res, next) {
    if (req.method !== 'POST' || !req.playerId || req.dtoIn || error.code !== 'invalidDtoIn') return next(error);
    const path = req.route.path.slice(1);
    const operation = source === 'gameplay' ? 'playthrough/' + path : path;
    return tryCreate(
      {
        actorId: req.playerId,
        actorName: req.playerName,
        actorProfiles: req.playerProfiles,
        operation,
        entityType: operation.split('/')[0],
        result: 'denied',
        errorCode: error.code,
      },
      { requestId: req.requestId },
    ).then(() => next(error));
  }

  return {
    create,
    tryCreate,
    retries,
    auditInvalidInput,
    async record(
      { id = randomUUID(), type, entityId, data = {}, occurredAt = new Date().toISOString() },
      { requestId } = {},
    ) {
      // I po ztrátě odpovědi posíláme stejné UUID a čas. Audit vrátí již uloženou událost.
      const body = { id, source, type, occurredAt, ...(entityId !== undefined && { entityId }), data };
      for (let attempt = 0; ; attempt++) {
        try {
          return await client.request('/internal/events', { method: 'POST', requestId, body });
        } catch (error) {
          const waitMs = eventRetryDelays[attempt];
          if (waitMs === undefined || !transientErrors.has(error.code)) throw error;
          await delay(waitMs, undefined, { ref: false });
        }
      }
    },
  };
}
