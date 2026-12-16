import { isDeepStrictEqual } from 'node:util';
import { AppError } from '../../../shared/errors.js';
import { isDuplicateKey, newId, toObjectId } from '../../../shared/db.js';

function toRecord({ _id, storyId, at, profileDigest: _profileDigest, ...attributes }) {
  return { id: _id.toHexString(), ...attributes, storyId: storyId?.toHexString() ?? null, at: at.toISOString() };
}

// Domain audit records are append-only. An optional caller-generated id lets
// a service repeat a timed-out write without merging unrelated operations.
export function createAuditRecordDao(db) {
  const records = db.collection('auditLog');
  return {
    // Indexy podle Persistence Layer (auditLogSchema): historie příběhu, filtr podle uživatele, nejnovější záznamy.
    ensureIndexes: () =>
      records.createIndexes([
        { key: { storyId: 1, at: -1 } },
        { key: { actorId: 1, at: -1 } },
        { key: { at: -1, _id: -1 } },
      ]),
    async create({ id, at, storyId, ...attributes }, requestId) {
      const doc = {
        _id: id ? toObjectId(id) : newId(),
        ...attributes,
        storyId: storyId ? toObjectId(storyId) : null,
        at: at ? new Date(at) : new Date(),
        requestId,
      };
      try {
        await records.insertOne(doc);
        return { created: true, record: toRecord(doc) };
      } catch (err) {
        if (!id || !isDuplicateKey(err)) throw err;
        const existing = await records.findOne({ _id: doc._id });
        if (!existing) throw err;
        const retry = { ...doc, requestId: existing.requestId, at: at ? doc.at : existing.at };
        if (!isDeepStrictEqual(toRecord(existing), toRecord(retry))) {
          throw new AppError(409, 'auditIdConflict', 'Záznam s tímto id již existuje.');
        }
        return { created: false, record: toRecord(existing) };
      }
    },
    async recordAuthorities({ digest, count }, requestId) {
      const match = { actorId: 'gateway', operation: 'profile/update', entityType: 'profile', entityId: 'Authorities' };
      const last = await records.findOne(match, { sort: { at: -1, _id: -1 } });
      if (last?.profileDigest === digest || (!last && !count)) return false;
      await this.create(
        {
          ...match,
          actorName: 'Nastavení gateway',
          actorProfiles: [],
          result: 'success',
          errorCode: null,
          profileDigest: digest,
          detail: { previousCount: last?.detail.count ?? 0, count },
        },
        requestId,
      );
      return true;
    },
    async get(id) {
      const _id = toObjectId(id);
      const record = _id && (await records.findOne({ _id }));
      return record ? toRecord(record) : null;
    },
    listByStory(storyId, pageInfo) {
      if (!toObjectId(storyId)) throw new TypeError('Invalid storyId');
      return this.list({ storyId }, pageInfo);
    },
    // Stránkovaný seznam od nejnovějších záznamů (audit/list). Filtr: actorId, storyId, entityType, result.
    // Při stejném čase rozhoduje _id (ObjectId roste s časem vytvoření), aby bylo stránkování stabilní.
    async list({ actorId, storyId, entityType, result } = {}, { pageIndex = 0, pageSize = 20 } = {}) {
      const filter = {
        ...(actorId && { actorId }),
        ...(storyId && { storyId: toObjectId(storyId) }),
        ...(entityType && { entityType }),
        ...(result && { result }),
      };
      const [docs, total] = await Promise.all([
        records
          .find(filter)
          .sort({ at: -1, _id: -1 })
          .skip(pageIndex * pageSize)
          .limit(pageSize)
          .toArray(),
        records.countDocuments(filter),
      ]);
      return { items: docs.map(toRecord), total };
    },
  };
}
