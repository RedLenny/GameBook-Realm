import { z } from 'zod';
import { commandInput, objectIdInput } from '../../../shared/commandInput.js';
import { newId } from '../../../shared/db.js';
import { AppError, asyncHandler } from '../../../shared/errors.js';
import { gatewayPlayer, internalAuth } from '../../../shared/internalAuth.js';
import { retryWork } from '../../../shared/retryWork.js';

const deleteInput = z.object({ id: objectIdInput });
const confirmation = z.object({
  storyId: objectIdInput,
  deletionId: objectIdInput,
  kind: z.enum(['playthrough', 'rating']),
  count: z.number().int().nonnegative(),
});

// Příběh přestane být dostupný hned po potvrzení. Každá služba maže
// vlastní data. Stav „deleting“ zmizí až po uložení záznamu do auditu.
export function mountStoryDelete(router, internal, { stories, scenes, audit, token, writeStory, clients }) {
  internal.post(
    '/story/confirmDeletion',
    internalAuth(token, { required: true }),
    commandInput(confirmation, 'body'),
    asyncHandler(async (req, res) => {
      const result = await stories.confirmDeletion(req.dtoIn);
      if (!result) throw new AppError(409, 'deletionNotPending', 'Příběh není označen ke smazání.');
      res.json(result);
    }),
  );

  async function finish(id, { record, requestId, sceneCount }) {
    const cleanup = async (client) => {
      const result = await client.request('/internal/story/cleanup', {
        method: 'POST',
        requestId,
        body: { storyId: id, deletionId: record.id },
      });
      if (result?.deletionId !== record.id || !Number.isSafeInteger(result.count)) {
        throw new AppError(502, 'invalidCleanupResult', 'Chybí výsledek smazání příběhu.');
      }
      return result.count;
    };
    const results = await Promise.allSettled([cleanup(clients.gameplay), cleanup(clients.discovery)]);
    const failure = results.find((result) => result.status === 'rejected');
    if (failure) throw failure.reason;
    const [playthroughCount, ratingCount] = results.map((result) => result.value);
    await scenes.deleteByStory(id);
    const detail = { sceneCount, playthroughCount, ratingCount };
    await audit.create({ ...record, detail, result: 'success' }, { requestId });
    await stories.finishDeletion(id, record.id);
    return detail;
  }

  const retries = retryWork('story/retryDeletion', async () => {
    const ids = await stories.pendingDeletionIds(20);
    const results = await Promise.allSettled(
      ids.map((id) =>
        writeStory(id, async () => {
          const pending = await stories.pendingDeletion(id);
          if (pending) await finish(id, pending);
        }),
      ),
    );
    const failure = results.find((result) => result.status === 'rejected');
    if (failure) throw failure.reason;
    return ids.length === 20;
  });

  function handlers(draftOnly) {
    const operation = draftOnly ? 'story/deleteDraft' : 'story/delete';
    return [
      gatewayPlayer(token),
      commandInput(deleteInput, 'body'),
      asyncHandler((req, res) =>
        writeStory(req.dtoIn.id, async () => {
          const { id } = req.dtoIn;
          const { requestId, playerId, playerProfiles } = req;
          const record = {
            id: newId().toHexString(),
            at: new Date().toISOString(),
            actorId: playerId,
            actorName: req.playerName,
            actorProfiles: playerProfiles,
            operation,
            entityType: 'story',
            entityId: id,
            storyId: id,
          };
          let deletion;
          try {
            if (!draftOnly && !playerProfiles.includes('Authorities')) {
              throw new AppError(403, 'userNotAuthorized', 'Příběhy smí odstraňovat pouze moderátor.', { storyId: id });
            }
            const story = await stories.get(id);
            if (!story) {
              deletion = await stories.pendingDeletion(id);
              if (!deletion || (draftOnly && (deletion.published || deletion.record.actorId !== playerId))) {
                throw new AppError(404, 'storyNotFound', 'Příběh nebyl nalezen.', { storyId: id });
              }
            } else {
              if (draftOnly && story.authorId !== playerId) {
                throw new AppError(403, 'userNotAuthorized', 'Cizí koncept nemůžete smazat.', { storyId: id });
              }
              if (draftOnly && story.state !== 'draft') {
                throw new AppError(409, 'storyNotEditable', 'Publikovaný příběh nemůžete smazat.', { storyId: id });
              }
              const sceneCount = (await scenes.countByStories([id])).get(id);
              deletion = { record, requestId, sceneCount, published: story.state === 'published' };
              if (!(await stories.beginDeletion(id, story.state, deletion))) {
                throw new AppError(409, 'storyChanged', 'Příběh se změnil. Obnovte stránku.', { storyId: id });
              }
            }
          } catch (error) {
            // Po ztrátě potvrzení databáze mohl být stav „deleting“ již uložen.
            if (deletion && !(error instanceof AppError)) retries.schedule();
            const failure =
              error instanceof AppError
                ? error
                : new AppError(500, 'storyDeleteFailed', 'Příběh se nepodařilo smazat.', { storyId: id });
            await audit.tryCreate(
              {
                ...record,
                id: newId().toHexString(),
                result: failure.status < 500 ? 'denied' : 'error',
                errorCode: failure.code,
              },
              { requestId },
            );
            throw failure;
          }
          try {
            const counts = await finish(id, deletion);
            res.json({ deletedStoryId: id, ...counts, uuAppErrorMap: req.uuAppErrorMap });
          } catch (error) {
            console.error({ operation, requestId, code: error.code ?? error.name });
            retries.schedule();
            res.status(202).json({
              storyId: id,
              pending: true,
              uuAppErrorMap: { ...req.uuAppErrorMap, deletionPending: { storyId: id } },
            });
          }
        }),
      ),
    ];
  }

  router.post('/story/deleteDraft', ...handlers(true));
  router.post('/story/delete', ...handlers(false));
  return retries;
}
