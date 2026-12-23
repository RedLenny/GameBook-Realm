import { checkReplay, requestKeyConflict } from '../creationKey.js';
import { versionedUpdate } from '../version.js';
import { escapeRegex, fromDoc, isDuplicateKey, newId, page, toDate, toObjectId } from '../../../shared/db.js';

const ordering = {
  updated: { updatedAt: -1, _id: -1 },
  newest: { createdAt: -1, _id: -1 },
  oldest: { createdAt: 1, _id: 1 },
  name: { name: 1, _id: 1 },
};

const EDITABLE = ['name', 'description', 'genre'];

// Story DAO: příběhy (kolekce `stories`, databáze Story Service).
// Neřeší oprávnění ani validaci vstupu, to dělají endpointy. Hlídá jen pravidla,
// která musí platit atomicky (např. upravit jde jen koncept).
export function createStoryDao(db) {
  const stories = db.collection('stories');

  return {
    collection: stories,

    async ensureIndexes() {
      await db.collection('deletedContentIds').createIndex({ storyId: 1 }, { sparse: true });
      await stories.createIndexes([
        { key: { authorId: 1, updatedAt: -1 }, name: 'author_updated' },
        { key: { state: 1, publishedAt: -1 }, name: 'state_published' },
        { key: { state: 1, genre: 1 }, name: 'state_genre' },
      ]);
    },

    // Ani opožděné opakování formuláře nesmí po výslovném smazání
    // obnovit scénu nebo rozhodnutí. Neukládáme původní text ani klíč.
    async checkCreationId(id) {
      if (id && (await db.collection('deletedContentIds').findOne({ _id: toObjectId(id) }))) throw requestKeyConflict();
    },

    async markDeleted(id, storyId) {
      const _id = toObjectId(id);
      const marker = storyId ? { _id, storyId: toObjectId(storyId) } : { _id };
      await db.collection('deletedContentIds').updateOne({ _id }, { $setOnInsert: marker }, { upsert: true });
    },

    async create({ name, description = '', genre = null, authorId, authorName }, { id, now = new Date() } = {}) {
      const doc = {
        _id: id ?? newId(),
        name,
        description,
        genre,
        authorId,
        ...(authorName && { authorName }),
        state: 'draft',
        createdAt: now,
        updatedAt: now,
        publishedAt: null,
      };
      if (id) await this.checkCreationId(id);
      try {
        await stories.insertOne(doc);
        return fromDoc(doc);
      } catch (error) {
        if (!id || !isDuplicateKey(error)) throw error;
        const saved = await this.get(id);
        checkReplay(saved, { name, description, genre, authorId });
        return { ...saved, replayed: true };
      }
    },

    async get(id) {
      const _id = toObjectId(id);
      return _id ? fromDoc(await stories.findOne({ _id, state: { $ne: 'deleting' } })) : null;
    },

    // Upraví název, popis nebo žánr. Ostatní klíče ignoruje.
    // `onlyDraft` (výchozí true) zajistí, že publikovaný příběh zůstane beze změny.
    async update(id, patch, { onlyDraft = true, now = new Date(), expectedUpdatedAt } = {}) {
      const _id = toObjectId(id);
      if (!_id) return null;
      const { filter, updatedAt } = versionedUpdate(
        onlyDraft ? { _id, state: 'draft' } : { _id },
        now,
        expectedUpdatedAt,
      );
      const $set = { updatedAt };
      for (const key of EDITABLE) if (patch[key] !== undefined) $set[key] = patch[key];
      return fromDoc(await stories.findOneAndUpdate(filter, { $set }, { returnDocument: 'after' }));
    },

    // Čas poslední práce na konceptu zahrnuje i jeho scény a rozhodnutí.
    async touchDraft(id) {
      await stories.updateOne({ _id: toObjectId(id), state: 'draft' }, [
        { $set: { updatedAt: { $max: [new Date(), { $add: ['$updatedAt', 1] }] } } },
      ]);
    },

    // Koncept → publikováno. Vrací null, pokud příběh neexistuje nebo už je publikovaný.
    async publish(id, { now = new Date() } = {}) {
      const _id = toObjectId(id);
      if (!_id) return null;
      return fromDoc(
        await stories.findOneAndUpdate(
          { _id, state: 'draft' },
          { $set: { state: 'published', publishedAt: now, updatedAt: now } },
          { returnDocument: 'after' },
        ),
      );
    },

    // Dočasný stav je neveřejný. Zůstane uložený i při restartu služby.
    async beginDeletion(id, state, deletion) {
      try {
        const result = await stories.updateOne(
          { _id: toObjectId(id), state },
          {
            $set: { state: 'deleting', deletion },
          },
        );
        return result.modifiedCount === 1;
      } catch (error) {
        const saved = await this.pendingDeletion(id).catch(() => null);
        if (saved?.record.id === deletion.record.id) return true;
        throw error;
      }
    },

    async pendingDeletion(id) {
      const doc = await stories.findOne({ _id: toObjectId(id), state: 'deleting' }, { projection: { deletion: 1 } });
      return doc?.deletion;
    },

    async pendingDeletionIds(limit) {
      const rows = await stories.find({ state: 'deleting' }).project({ _id: 1 }).limit(limit).toArray();
      return rows.map(({ _id }) => _id.toHexString());
    },

    async confirmDeletion({ storyId, deletionId, kind, count }) {
      const field = kind === 'playthrough' ? 'playthroughCount' : 'ratingCount';
      const path = 'deletion.' + field;
      const saved = await stories.findOneAndUpdate(
        { _id: toObjectId(storyId), state: 'deleting', 'deletion.record.id': deletionId },
        [{ $set: { [path]: { $ifNull: ['$' + path, count] } } }],
        { returnDocument: 'after', projection: { deletion: 1 } },
      );
      return saved && { deletionId, count: saved.deletion[field], published: saved.deletion.published };
    },

    async finishDeletion(id, deletionId) {
      const _id = toObjectId(id);
      await this.markDeleted(id);
      await db.collection('deletedContentIds').deleteMany({ storyId: _id });
      const result = await stories.deleteOne({ _id, state: 'deleting', 'deletion.record.id': deletionId });
      return result.deletedCount === 1;
    },

    async delete(id) {
      const _id = toObjectId(id);
      if (!_id) return false;
      const { deletedCount } = await stories.deleteOne({ _id });
      return deletedCount === 1;
    },

    // Nabídka žánrů patří pouze přihlášenému autorovi, včetně jeho konceptů.
    async listAuthorGenres(authorId) {
      const genres = await stories.distinct('genre', {
        authorId,
        state: { $in: ['draft', 'published'] },
        genre: { $type: 'string', $ne: '' },
      });
      return genres.sort((a, b) => a.localeCompare(b, 'cs'));
    },

    // „Moje příběhy“: filtry a řazení je potřeba uplatnit před stránkováním.
    async listByAuthor(authorId, { state, name, genre, sort = 'updated', ...paging } = {}) {
      const { limit, skip } = page(paging);
      const filter = { authorId, state: state ?? { $in: ['draft', 'published'] } };
      if (name?.trim()) filter.name = { $regex: escapeRegex(name.trim()), $options: 'i' };
      if (genre) filter.genre = genre;
      const cursor = stories.find(filter).sort(ordering[sort] ?? ordering.updated);
      if (sort === 'name') cursor.collation({ locale: 'cs', strength: 2 });
      const [items, total] = await Promise.all([
        cursor.skip(skip).limit(limit).toArray(),
        stories.countDocuments(filter),
      ]);
      return { items: items.map(fromDoc), total };
    },

    // Katalog a vyhledávání (Search Stories): jen publikované příběhy,
    // název obsahuje hledaný výraz (bez ohledu na velikost písmen), volitelně podle žánru.
    async listPublished({ name, genre, ...paging } = {}) {
      const { limit, skip } = page(paging);
      const filter = { state: 'published' };
      if (name?.trim()) filter.name = { $regex: escapeRegex(name.trim()), $options: 'i' };
      if (genre) filter.genre = genre;
      const [items, total] = await Promise.all([
        stories.find(filter).sort({ publishedAt: -1, _id: -1 }).skip(skip).limit(limit).toArray(),
        stories.countDocuments(filter),
      ]);
      return { items: items.map(fromDoc), total };
    },

    // Seznam žánrů publikovaných příběhů pro filtr v katalogu.
    async listPublishedGenres() {
      const genres = await stories.distinct('genre', { state: 'published', genre: { $nin: [null, ''] } });
      return genres.sort((a, b) => a.localeCompare(b, 'cs'));
    },

    // Pro seed a testy: vloží příběh s daným id, existující přepíše.
    async upsert(story) {
      const { id, ...rest } = story;
      const doc = {
        ...rest,
        createdAt: toDate(rest.createdAt),
        updatedAt: toDate(rest.updatedAt),
        publishedAt: toDate(rest.publishedAt ?? null),
      };
      await stories.replaceOne({ _id: toObjectId(id) }, doc, { upsert: true });
      return this.get(id);
    },
  };
}
