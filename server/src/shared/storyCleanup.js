import { z } from 'zod';
import { commandInput, objectIdInput } from './commandInput.js';
import { toObjectId } from './db.js';
import { AppError, asyncHandler } from './errors.js';
import { internalAuth } from './internalAuth.js';

const cleanupInput = z.object({ storyId: objectIdInput, deletionId: objectIdInput });

// Nová hraní a hodnocení mohou probíhat souběžně. Mazání musí počkat na
// všechna, která mohla načíst příběh ještě před jeho vyřazením ze hry.
export function mountStoryCleanup(router, { token, clients, dao, kind, index }) {
  const active = new Map();
  async function whilePublished(storyId, write) {
    const pending = active.get(storyId) ?? new Set();
    active.set(storyId, pending);
    const task = Promise.resolve().then(write);
    pending.add(task);
    try {
      return await task;
    } finally {
      pending.delete(task);
      if (!pending.size) active.delete(storyId);
    }
  }

  router.post(
    '/story/cleanup',
    internalAuth(token, { required: true }),
    commandInput(cleanupInput, 'body'),
    asyncHandler(async (req, res) => {
      const { storyId, deletionId } = req.dtoIn;
      await Promise.allSettled([...(active.get(storyId) ?? [])]);
      const count = await dao.collection.countDocuments({ storyId: toObjectId(storyId) });
      // Story nejprve ověří pokyn a zapíše počet ještě před smazáním.
      // Při opakování po výpadku vrátí původní počet, i když už data zmizela.
      const confirmation = await clients.story.request('/internal/story/confirmDeletion', {
        method: 'POST',
        requestId: req.requestId,
        body: { storyId, deletionId, kind, count },
      });
      if (confirmation?.deletionId !== deletionId || !Number.isSafeInteger(confirmation.count)) {
        throw new AppError(502, 'deletionNotConfirmed', 'Smazání příběhu nebylo potvrzeno.');
      }
      if (index && confirmation.published) await index.remove(storyId);
      await dao.deleteByStory(storyId);
      res.json({ deletionId, count: confirmation.count });
    }),
  );

  return whilePublished;
}
