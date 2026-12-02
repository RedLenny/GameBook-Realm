import { z } from 'zod';
import { serviceTimeoutMs } from '../../../config.js';
import { commandInput, objectIdInput } from '../../../shared/commandInput.js';
import { AppError, asyncHandler } from '../../../shared/errors.js';
import { gatewayPlayer } from '../../../shared/internalAuth.js';
import { currentSceneDto, playableScene } from './playthroughStart.js';

const OPERATION = 'playthrough/get';

export const playthroughGetSchema = z.object({ id: objectIdInput });
const sceneResult = z.object({ scene: playableScene, sceneCount: z.number().int().positive() });
// Rejections from Story Service that are passed to the player unchanged.
const rejectedSceneCodes = new Set(['storyNotFound', 'storyNotPublished', 'sceneNotFound']);

// The gateway waits serviceTimeoutMs for Gameplay. Story Service gets two thirds of it, so a
// hanging Story Service ends as sceneLoadFailed from Gameplay, not as SERVICE_TIMEOUT from the gateway.
export const defaultSceneTimeoutMs = Math.max(1, Math.floor((serviceTimeoutMs * 2) / 3));

// GET /api/playthroughs/get?id= (via gateway), profiles Users and Authorities.
// Returns the player's playthrough with its current scene and decisions, the same shape as
// playthrough/start and playthrough/chooseDecision, so the play screen can be reloaded
// (Continue Playthrough). A finished playthrough returns its final scene without decisions.
// Reading does not change the playthrough and is not audited.
export function mountPlaythroughGet(router, {
  playthroughs, storyClient, token, sceneTimeoutMs = defaultSceneTimeoutMs,
}) {
  router.get('/get', gatewayPlayer(token), commandInput(playthroughGetSchema, 'query'),
    asyncHandler(async (req, res) => {
      const { id } = req.dtoIn;
      const { requestId, playerId } = req;
      const logError = (error) => console.error({ requestId, operation: OPERATION, error: error.message });

      let run;
      try {
        run = await playthroughs.get(id);
      } catch (error) {
        logError(error);
        throw new AppError(500, 'playthroughLoadFailed', 'Hraní se nepodařilo načíst.', { playthroughId: id });
      }
      if (!run) throw new AppError(404, 'playthroughNotFound', 'Hraní nebylo nalezeno.', { playthroughId: id });
      if (run.playerId !== playerId) {
        throw new AppError(403, 'userNotAuthorized', 'Toto hraní patří jinému hráči.', { playthroughId: id });
      }

      let current;
      try {
        const query = new URLSearchParams({ storyId: run.storyId, sceneId: run.currentSceneId });
        current = sceneResult.parse(await storyClient.request('/internal/playthrough/getScene?' + query, {
          requestId, timeoutMs: sceneTimeoutMs,
        }));
      } catch (error) {
        if (error instanceof AppError && rejectedSceneCodes.has(error.code)) throw error;
        logError(error);
        throw new AppError(503, 'sceneLoadFailed', 'Scénu se nepodařilo načíst.', { playthroughId: id });
      }

      const uuAppErrorMap = { ...req.uuAppErrorMap };
      let progress = null;
      try {
        const visitedSceneCount = (await playthroughs.visitedCounts(playerId, [run.storyId])).get(run.storyId) ?? 0;
        progress = {
          visitedSceneCount, totalSceneCount: current.sceneCount,
          percent: Math.min(100, Math.round(100 * visitedSceneCount / current.sceneCount)),
        };
      } catch (error) {
        logError(error);
        uuAppErrorMap.progressLoadFailed = { playthroughId: id };
      }

      const { storyId, storyName, state, currentSceneId, startedAt, updatedAt, finishedAt } = run;
      res.json({
        playthrough: { id: run.id, storyId, storyName, state, currentSceneId, startedAt, updatedAt, finishedAt: finishedAt ?? null },
        currentScene: currentSceneDto(current.scene),
        progress,
        uuAppErrorMap,
      });
    }));
}
