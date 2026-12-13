import { z } from 'zod';
import { commandInput, objectIdInput } from '../../../shared/commandInput.js';
import { AppError, asyncHandler } from '../../../shared/errors.js';
import { gatewayPlayer } from '../../../shared/internalAuth.js';

const OPERATION = 'scene/delete';

// dtoIn podle Application Modelu (Command deleteScene).
export const sceneDeleteSchema = z.object({
  id: objectIdInput,
  removeIncomingDecisions: z.boolean().default(false),
});

// POST /api/stories/scene/delete (přes gateway), profily Users a Authorities.
// Scénu smí smazat jen autor příběhu (Authorities cizí obsah neupravují) a jen v konceptu.
// Úvodní scénu smazat nelze. Vedou-li do scény rozhodnutí z jiných scén, smazání vyžaduje
// potvrzení removeIncomingDecisions: true a ta rozhodnutí se odstraní spolu se scénou
// (rozhodnutí týmu 5. 12. 2026: varianta A podle Command deleteScene).
export function mountSceneDelete(router, { stories, scenes, audit, token, writeStory }) {
  router.post('/scene/delete', gatewayPlayer(token), commandInput(sceneDeleteSchema, 'body'),
    asyncHandler(async (req, res) => {
      const { id, removeIncomingDecisions } = req.dtoIn;
      const { requestId, playerId } = req;
      const record = {
        actorId: playerId, actorName: req.playerName, actorProfiles: req.playerProfiles, operation: OPERATION,
        entityType: 'scene', entityId: id, storyId: null,
        detail: { incomingDecisionCount: 0, removedIncomingDecisionCount: 0 },
      };
      const missingScene = () => new AppError(404, 'sceneNotFound', 'Vybraná scéna nebyla nalezena.', { id });

      let storyId;
      try {
        const scene = await scenes.get(id);
        if (!scene) throw missingScene();
        storyId = scene.storyId;
        record.storyId = storyId;
        await writeStory(storyId, async () => {
          const story = await stories.get(storyId);
          if (!story) throw new AppError(404, 'storyNotFound', 'Příběh nebyl nalezen.', { storyId });
          if (story.authorId !== playerId) {
            throw new AppError(403, 'userNotAuthorized', 'Uživatel nemá oprávnění odstranit tuto scénu.', { id });
          }
          if (story.state !== 'draft') {
            throw new AppError(409, 'storyNotEditable', 'Scény publikovaného příběhu nelze odstraňovat.',
              { storyId, state: story.state });
          }
          const current = await scenes.getInStory(storyId, id);
          if (!current) throw missingScene();
          if (current.type === 'initial') {
            throw new AppError(409, 'sceneIsInitial', 'Úvodní scénu nelze odstranit.', { id });
          }

          const incoming = await scenes.listIncomingDecisions(storyId, id);
          record.detail.incomingDecisionCount = incoming.length;
          if (incoming.length && !removeIncomingDecisions) {
            throw new AppError(409, 'sceneHasIncomingDecisions',
              'Na tuto scénu vedou rozhodnutí z jiných scén. Potvrďte také jejich odstranění.',
              { id, incomingDecisionCount: incoming.length, incomingDecisionList: incoming });
          }
          // Nejdřív rozhodnutí, pak scéna: když smazání scény selže, nezůstane žádný odkaz do prázdna
          // a autor může smazání zopakovat.
          if (incoming.length) {
            record.detail.removedIncomingDecisionCount = await scenes.removeIncomingDecisions(storyId, id);
          }
          if (!await scenes.delete(id)) throw missingScene();
        });
      } catch (error) {
        let failure = error;
        if (!(error instanceof AppError)) {
          console.error({ requestId, operation: OPERATION, error: error.message });
          failure = new AppError(500, 'sceneDeleteFailed', 'Scénu se nepodařilo odstranit. Zkuste to prosím znovu.', { id });
        }
        await audit.tryCreate({
          ...record, result: failure.status < 500 ? 'denied' : 'error', errorCode: failure.code,
        }, { requestId });
        throw failure;
      }

      const { removedIncomingDecisionCount } = record.detail;
      const uuAppErrorMap = { ...req.uuAppErrorMap };
      if (removedIncomingDecisionCount) {
        uuAppErrorMap.incomingDecisionsRemoved = { storyId, removedIncomingDecisionCount };
      }
      await audit.tryCreate({ ...record, result: 'success' }, { requestId });
      res.json({ deletedSceneId: id, storyId, removedIncomingDecisionCount, uuAppErrorMap });
    }));
}
