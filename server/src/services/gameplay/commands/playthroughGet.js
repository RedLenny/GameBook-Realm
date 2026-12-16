import { z } from 'zod';
import { serviceTimeoutMs } from '../../../config.js';
import { commandInput, objectIdInput } from '../../../shared/commandInput.js';
import { AppError, asyncHandler } from '../../../shared/errors.js';
import { gatewayPlayer } from '../../../shared/internalAuth.js';
import { currentSceneDto, playableScene } from './playthroughStart.js';

const OPERATION = 'playthrough/get';

export const playthroughGetSchema = z.object({ id: objectIdInput });
const sceneResult = z.object({ scene: playableScene, sceneCount: z.number().int().positive() });
// Rejections from Story Service: the story was deleted or unpublished, or the saved scene is gone.
// The player gets storyUnavailable (Application Model, Command getPlaythrough).
const unavailableSceneCodes = new Set(['storyNotFound', 'storyNotPublished', 'sceneNotFound']);

// Keep the two-second scene lookup limit and leave Gameplay time to return sceneLoadFailed.
export const defaultSceneTimeoutMs = Math.max(1, Math.min(2000, Math.floor((serviceTimeoutMs * 2) / 3)));

// GET /api/playthroughs/get?id= (via gateway), profiles Users and Authorities.
// Returns the player's playthrough with its current scene and decisions, the same shape as
// playthrough/start and playthrough/chooseDecision, so the play screen can be reloaded
// (Continue Playthrough). A finished playthrough returns its final scene without decisions,
// so the frontend can offer a new one. An abandoned playthrough (replaced by a restart) returns
// playthroughAbandoned. Reading does not change the playthrough and is not audited.
export function mountPlaythroughGet(
  router,
  { playthroughs, storyClient, token, sceneTimeoutMs = defaultSceneTimeoutMs },
) {
  router.get(
    '/get',
    gatewayPlayer(token),
    commandInput(playthroughGetSchema, 'query'),
    asyncHandler(async (req, res) => {
      const { id } = req.dtoIn;
      const { requestId, playerId } = req;
      const logError = (error) => console.error({ requestId, operation: OPERATION, error: error.message });

      let run;
      try {
        run = await playthroughs.get(id);
      } catch (error) {
        logError(error);
        throw new AppError(500, 'playthroughLoadFailed', 'Uložený postup se nepodařilo načíst.', { id });
      }
      if (!run) throw new AppError(404, 'playthroughNotFound', 'Hraní neexistuje.', { id });
      if (run.playerId !== playerId) {
        throw new AppError(403, 'userNotAuthorized', 'Uživatel nemá oprávnění pokračovat v tomto hraní.', { id });
      }
      if (run.state === 'abandoned') {
        throw new AppError(409, 'playthroughAbandoned', 'Hraní bylo ukončeno zahájením nového hraní.', { id });
      }

      const uuAppErrorMap = { ...req.uuAppErrorMap };
      let current;
      if (run.state === 'finished' && run.ending) {
        const { name, content, sceneCount } = run.ending;
        current = { scene: { id: run.currentSceneId, type: 'final', name, content, decisions: [] }, sceneCount };
      } else {
        try {
          const query = new URLSearchParams({ storyId: run.storyId, sceneId: run.currentSceneId });
          current = sceneResult.parse(
            await storyClient.request('/internal/playthrough/getScene?' + query, {
              requestId,
              timeoutMs: sceneTimeoutMs,
            }),
          );
        } catch (error) {
          if (error instanceof AppError && unavailableSceneCodes.has(error.code)) {
            throw new AppError(404, 'storyUnavailable', 'Příběh nebo uložená scéna již nejsou dostupné.', {
              storyId: run.storyId,
              currentSceneId: run.currentSceneId,
            });
          }
          logError(error);
          if (run.state !== 'finished') {
            throw new AppError(503, 'sceneLoadFailed', 'Scénu se nepodařilo načíst.', { id });
          }
          // Starší dohraná hraní bez uloženého závěru zůstanou přístupná i při dočasném výpadku.
          uuAppErrorMap.sceneLoadFailed = { id };
          current = {
            scene: {
              id: run.currentSceneId,
              type: 'final',
              name: 'Dokončený příběh',
              decisions: [],
              content: 'Tento příběh jste již dokončili. Můžete začít nové hraní.',
            },
          };
        }
      }
      let progress = null;
      try {
        if (current.sceneCount) {
          const visitedSceneCount = (await playthroughs.visitedCounts(playerId, [run.storyId])).get(run.storyId) ?? 0;
          progress = {
            visitedSceneCount,
            totalSceneCount: current.sceneCount,
            percent: Math.min(100, Math.round((100 * visitedSceneCount) / current.sceneCount)),
          };
        }
      } catch (error) {
        logError(error);
        uuAppErrorMap.progressLoadFailed = { id };
      }

      const { storyId, storyName, state, currentSceneId, history, startedAt, updatedAt, finishedAt } = run;
      res.json({
        playthrough: {
          id: run.id,
          storyId,
          storyName,
          state,
          currentSceneId,
          history,
          startedAt,
          updatedAt,
          finishedAt: finishedAt ?? null,
        },
        currentScene: currentSceneDto(current.scene),
        progress,
        uuAppErrorMap,
      });
    }),
  );
}
