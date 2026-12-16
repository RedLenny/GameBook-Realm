import {
  DuplicateKeyError,
  fromDoc,
  isDuplicateKey,
  newId,
  page,
  toObjectId,
  writeTogether,
} from '../../../shared/db.js';

// Maximální počet záznamů v history jednoho hraní (playthroughSchema, Limit List).
export const maxHistoryEntries = 10000;

// Starší záznamy ukládaly historii jako decisionHistory s časem decidedAt.
// Data Model ji pojmenovává history s časem at. migrate() data převede, fromPlaythroughDoc čte obojí.
function fromPlaythroughDoc(doc) {
  if (!doc) return null;
  const { decisionHistory, ...rest } = doc;
  const legacy = (decisionHistory ?? []).map(({ sceneId, decisionId, decidedAt }) => ({
    sceneId,
    decisionId,
    at: decidedAt,
  }));
  rest.history = [...legacy, ...(rest.history ?? [])];
  return fromDoc(rest);
}

const migrateHistory = [
  {
    $set: {
      history: {
        $concatArrays: [
          {
            $map: {
              input: '$decisionHistory',
              in: { sceneId: '$$this.sceneId', decisionId: '$$this.decisionId', at: '$$this.decidedAt' },
            },
          },
          { $ifNull: ['$history', []] },
        ],
      },
    },
  },
  { $unset: 'decisionHistory' },
];

// Playthrough DAO: hraní příběhů (kolekce `playthroughs`, databáze Gameplay Service).
// Scény a příběhy patří Story Service. U dohraného příběhu uchováme
// také závěrečný text, aby šel výsledek přečíst i při výpadku Story.
export function createPlaythroughDao(db) {
  const playthroughs = db.collection('playthroughs');
  const restarting = new Set();

  // Na samostatném MongoDB nese staré hraní dočasně id náhrady. Po přerušení
  // zápisu stačí ověřit, zda náhrada vznikla. Historie ani čas uložení se neztratí.
  async function recoverRestarts(filter) {
    const pending = playthroughs.find(
      { ...filter, state: 'abandoned', restartId: { $exists: true } },
      { projection: { restartId: 1, storyId: 1, playerId: 1 } },
    );
    for await (const { _id, restartId, storyId, playerId } of pending) {
      if (restarting.has(restartId.toHexString())) continue;
      const options = { projection: { startedAt: 1 } };
      const replacement =
        (await playthroughs.findOne({ _id: restartId }, options)) ??
        (await playthroughs.findOne({ storyId, playerId, state: 'inProgress' }, options));
      await playthroughs.updateOne(
        { _id, restartId, state: 'abandoned' },
        {
          $set: replacement ? { updatedAt: replacement.startedAt } : { state: 'inProgress' },
          $unset: { restartId: '' },
        },
      );
    }
  }

  return {
    collection: playthroughs,

    async ensureIndexes() {
      await playthroughs.createIndexes([
        { key: { playerId: 1, state: 1, updatedAt: -1 }, name: 'player_state_updated' },
        { key: { storyId: 1 }, name: 'story' },
        // Nejvýše jedno rozehrané hraní příběhu na hráče.
        {
          key: { playerId: 1, storyId: 1 },
          name: 'one_in_progress_per_story',
          unique: true,
          partialFilterExpression: { state: 'inProgress' },
        },
      ]);
    },

    // Převod starších záznamů na tvar z Data Modelu (decisionHistory/decidedAt → history/at).
    // Idempotentní, spouští ho `npm run db:init`.
    async migrate() {
      const { modifiedCount } = await playthroughs.updateMany({ decisionHistory: { $exists: true } }, migrateHistory);
      return modifiedCount;
    },

    // Start Playthrough: nové hraní začíná na úvodní scéně.
    async create({ storyId, playerId, initialSceneId, storyName }, { now = new Date(), id = newId(), session } = {}) {
      const story = toObjectId(storyId);
      const scene = toObjectId(initialSceneId);
      if (!story || !scene) throw new TypeError('Invalid storyId or initialSceneId');
      const doc = {
        storyId: story,
        storyName,
        playerId,
        state: 'inProgress',
        currentSceneId: scene,
        history: [],
        visitedSceneIds: [scene],
        startedAt: now,
        updatedAt: now,
        finishedAt: null,
      };
      try {
        const { insertedId } = await playthroughs.insertOne({ ...doc, _id: id }, { session });
        return fromPlaythroughDoc({ _id: insertedId, ...doc });
      } catch (error) {
        if (isDuplicateKey(error)) throw new DuplicateKeyError('Hráč už má tento příběh rozehraný', error);
        throw error;
      }
    },

    async restart(existing, input) {
      const now = new Date();
      const _id = toObjectId(existing.id);
      const filter = { _id, storyId: toObjectId(input.storyId), playerId: input.playerId, state: 'inProgress' };
      const conflict = () => new DuplicateKeyError('Hraní se mezitím změnilo');
      return writeTogether(
        db,
        async (session) => {
          const result = await playthroughs.updateOne(
            filter,
            { $set: { state: 'abandoned', updatedAt: now } },
            { session },
          );
          if (!result.matchedCount) throw conflict();
          return this.create(input, { now, session });
        },
        async () => {
          const restartId = newId();
          restarting.add(restartId.toHexString());
          try {
            const result = await playthroughs.updateOne(filter, { $set: { state: 'abandoned', restartId } });
            if (!result.matchedCount) throw conflict();
            return await this.create(input, { now, id: restartId });
          } finally {
            restarting.delete(restartId.toHexString());
            // Při výpadku databáze obnovu dokončí následující čtení.
            await recoverRestarts({ _id }).catch((error) =>
              console.error({ operation: 'restart/recover', error: error.name }),
            );
          }
        },
      );
    },

    // „Začít znovu“: ukončí rozehrané hraní. Vrací null, pokud už rozehrané není.
    async abandon(id, { now = new Date() } = {}) {
      const _id = toObjectId(id);
      if (!_id) return null;
      return fromPlaythroughDoc(
        await playthroughs.findOneAndUpdate(
          { _id, state: 'inProgress' },
          { $set: { state: 'abandoned', updatedAt: now } },
          { returnDocument: 'after' },
        ),
      );
    },

    async get(id) {
      const _id = toObjectId(id);
      if (!_id) return null;
      let doc = await playthroughs.findOne({ _id });
      if (doc?.restartId) {
        await recoverRestarts({ _id });
        doc = await playthroughs.findOne({ _id });
      }
      // Starší záznam se převede při prvním načtení, aby kontrola délky history v recordDecision seděla.
      if (doc?.decisionHistory) {
        await playthroughs.updateOne({ _id, decisionHistory: { $exists: true } }, migrateHistory);
        doc = await playthroughs.findOne({ _id });
      }
      return fromPlaythroughDoc(doc);
    },

    // Continue Playthrough: hraní hráče, výchozí jen rozehraná, naposledy hraná první.
    async listByPlayer(playerId, { state = 'inProgress', summaryOnly = false, ...paging } = {}) {
      const { limit, skip } = page(paging);
      if (state === 'inProgress') await recoverRestarts({ playerId });
      const filter = { playerId, ...(state && { state }) };
      // Seznam uložených her nepotřebuje texty závěrů ani tisíce kroků každého hraní.
      const options = summaryOnly
        ? { projection: { history: 0, decisionHistory: 0, visitedSceneIds: 0, ending: 0 } }
        : {};
      const [items, total] = await Promise.all([
        playthroughs.find(filter, options).sort({ updatedAt: -1, _id: -1 }).skip(skip).limit(limit).toArray(),
        playthroughs.countDocuments(filter),
      ]);
      return { items: items.map(summaryOnly ? fromDoc : fromPlaythroughDoc), total };
    },

    // Progress belongs to a player/story pair across all attempts. Legacy
    // records store each choice's origin and the current scene, newer ones
    // can also carry the model's explicit visitedSceneIds.
    async visitedCounts(playerId, storyIds) {
      const rows = await playthroughs
        .aggregate([
          { $match: { playerId, storyId: { $in: storyIds.map(toObjectId) } } },
          {
            $project: {
              storyId: 1,
              visited: {
                $setUnion: [
                  { $ifNull: ['$visitedSceneIds', []] },
                  { $ifNull: ['$decisionHistory.sceneId', []] },
                  { $ifNull: ['$history.sceneId', []] },
                  ['$currentSceneId'],
                ],
              },
            },
          },
          { $unwind: '$visited' },
          { $match: { visited: { $ne: null } } },
          { $group: { _id: { story: '$storyId', scene: { $toString: '$visited' } } } },
          { $group: { _id: '$_id.story', count: { $sum: 1 } } },
        ])
        .toArray();
      return new Map(rows.map((row) => [row._id.toHexString(), row.count]));
    },

    async findInProgress(storyId, playerId) {
      const story = toObjectId(storyId);
      if (!story) return null;
      await recoverRestarts({ storyId: story, playerId });
      return fromPlaythroughDoc(
        await playthroughs.findOne({ storyId: story, playerId, state: 'inProgress' }, { sort: { updatedAt: -1 } }),
      );
    },

    // Zapíše rozhodnutí a posune hráče do cílové scény. `finished: true` = cíl je koncová scéna.
    // Kontrola délky historie chrání i při souběhu s průchodem cyklem zpět do stejné scény.
    // historyLength je délka history, kterou volající načetl; starší záznam s decisionHistory má 0.
    async recordDecision(
      id,
      { sceneId, decisionId, targetSceneId, finished = false, historyLength, ending },
      { now = new Date() } = {},
    ) {
      const _id = toObjectId(id);
      const scene = toObjectId(sceneId);
      const decision = toObjectId(decisionId);
      const target = toObjectId(targetSceneId);
      if (!_id || !scene || !decision || !target) return null;
      const $set = { currentSceneId: target, updatedAt: now };
      if (finished) Object.assign($set, { state: 'finished', finishedAt: now, ...(ending && { ending }) });
      if (historyLength !== undefined && historyLength >= maxHistoryEntries) return null;
      return fromPlaythroughDoc(
        await playthroughs.findOneAndUpdate(
          {
            _id,
            state: 'inProgress',
            currentSceneId: scene,
            ...(historyLength !== undefined && { [`history.${historyLength}`]: { $exists: false } }),
          },
          {
            $push: { history: { sceneId: scene, decisionId: decision, at: now } },
            $addToSet: { visitedSceneIds: { $each: [scene, target] } },
            $set,
          },
          { returnDocument: 'after' },
        ),
      );
    },

    async deleteByStory(storyId) {
      const story = toObjectId(storyId);
      if (!story) return 0;
      const { deletedCount } = await playthroughs.deleteMany({ storyId: story });
      return deletedCount;
    },
  };
}
