import { z } from 'zod';
import { objectIdInput } from './commandInput.js';
import { toObjectId } from './db.js';

export const publishedRating = z.object({
  storyId: objectIdInput,
  averageRating: z.number().min(1).max(5),
  ratingCount: z.number().int().positive(),
});

// Každý hráč může přidat jediný hlas a nemůže ho změnit. Starší odpověď
// s menším počtem hlasů proto nesmí přepsat už uložený novější průměr.
export async function savePublishedRating(collection, { storyId, averageRating, ratingCount }) {
  const result = await collection.updateOne(
    {
      _id: toObjectId(storyId),
      state: 'published',
      $or: [{ ratingCount: { $exists: false } }, { ratingCount: { $lt: ratingCount } }],
    },
    { $set: { averageRating, ratingCount } },
  );
  return result.matchedCount > 0;
}

// Only catalogue fields may leave Story through these endpoints.
export const publishedStory = z.object({
  id: objectIdInput,
  state: z.literal('published'),
  name: z.string(),
  description: z.string().nullish(),
  genre: z.string().nullish(),
  authorId: z.string(),
  authorName: z.string().optional(),
  ratingCount: z.number().int().nonnegative().optional(),
  averageRating: z.number().min(1).max(5).nullish(),
  publishedAt: z.string().datetime().nullable().default(null),
});
export const publicationPageSize = 100;
export const publicationPage = z.object({ itemList: z.array(publishedStory).max(publicationPageSize) });
export const storySummaries = z.object({
  itemList: z.array(publishedStory.extend({ sceneCount: z.number().int().nonnegative() })).max(100),
  missingIds: z.array(objectIdInput).max(100),
  // Názvy scén podle sceneIds z požadavku (jen scény publikovaných příběhů).
  sceneList: z
    .array(z.object({ id: objectIdInput, storyId: objectIdInput, name: z.string() }))
    .max(100)
    .default([]),
});
