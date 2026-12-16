import { z } from 'zod';
import { commandInput, objectIdInput } from '../../../shared/commandInput.js';
import { AppError, asyncHandler } from '../../../shared/errors.js';
import { gatewayPlayer } from '../../../shared/internalAuth.js';
import { maxHistoryEntries } from '../dao/playthroughDao.js';
import { currentSceneDto, playableScene } from './playthroughStart.js';

const OPERATION = 'playthrough/chooseDecision';
export const playthroughChooseDecisionSchema = z.object({ playthroughId: objectIdInput, decisionId: objectIdInput });
const transition = z.object({ scene: playableScene, sceneCount: z.number().int().positive() });
const rejectedTransitionCodes = new Set(['storyNotFound', 'storyNotPublished', 'sceneNotFound', 'decisionNotFound']);

// POST /api/playthroughs/chooseDecision (přes gateway), profily Users a Authorities.
// Hráč zvolí rozhodnutí v aktuální scéně, postup se uloží (history, visitedSceneIds, currentSceneId).
// Dosažením koncové scény se hraní dokončí (finished).
// Audit podle Application Modelu: jednotlivé kroky se nezapisují (jsou v playthrough.history),
// zapisuje se dokončení hraní (playthrough/finish) a zamítnuté nebo neúspěšné pokusy.
export function mountPlaythroughChooseDecision(router, { playthroughs, storyClient, audit, token }) {
  router.post(
    '/chooseDecision',
    gatewayPlayer(token),
    commandInput(playthroughChooseDecisionSchema, 'body'),
    asyncHandler(async (req, res) => {
      const { playthroughId, decisionId } = req.dtoIn;
      const { requestId, playerId } = req;
      const record = {
        actorId: playerId,
        actorName: req.playerName,
        actorProfiles: req.playerProfiles,
        operation: OPERATION,
        entityType: 'playthrough',
        entityId: playthroughId,
        storyId: null,
        detail: { decisionId },
      };

      let updated, next;
      try {
        const run = await playthroughs.get(playthroughId);
        if (!run) throw new AppError(404, 'playthroughNotFound', 'Hraní nebylo nalezeno.', { playthroughId });
        if (run.playerId !== playerId) {
          throw new AppError(403, 'userNotAuthorized', 'Toto hraní patří jinému hráči.', { playthroughId });
        }
        record.storyId = run.storyId;
        if (run.state !== 'inProgress') {
          throw new AppError(409, 'playthroughNotInProgress', 'V tomto hraní už nelze pokračovat.', {
            playthroughId,
            state: run.state,
          });
        }
        if (run.history.length >= maxHistoryEntries) {
          throw new AppError(409, 'historyLimitExceeded', 'Hraní dosáhlo maximálního počtu kroků.', {
            playthroughId,
            maxHistoryEntries,
          });
        }

        const query = new URLSearchParams({ storyId: run.storyId, sceneId: run.currentSceneId, decisionId });
        try {
          next = transition.parse(
            await storyClient.request('/internal/playthrough/resolveDecision?' + query, { requestId }),
          );
        } catch (error) {
          if (error instanceof AppError && rejectedTransitionCodes.has(error.code)) throw error;
          console.error({ requestId, operation: OPERATION, error: error.message });
          throw new AppError(503, 'sceneLoadFailed', 'Následující scénu se nepodařilo načíst.', { playthroughId });
        }
        updated = await playthroughs.recordDecision(run.id, {
          sceneId: run.currentSceneId,
          decisionId,
          targetSceneId: next.scene.id,
          finished: next.scene.type === 'final',
          historyLength: run.history.length,
          ending:
            next.scene.type === 'final'
              ? {
                  name: next.scene.name,
                  content: next.scene.content,
                  sceneCount: next.sceneCount,
                }
              : undefined,
        });
        if (!updated) {
          throw new AppError(409, 'playthroughChanged', 'Hraní se mezitím změnilo. Načtěte jeho aktuální stav.', {
            playthroughId,
          });
        }
      } catch (error) {
        let failure = error;
        if (!(error instanceof AppError)) {
          console.error({ requestId, operation: OPERATION, error: error.message });
          failure = new AppError(500, 'decisionSaveFailed', 'Volbu se nepodařilo uložit.', { playthroughId });
        }
        await audit.tryCreate(
          {
            ...record,
            result: failure.status < 500 ? 'denied' : 'error',
            errorCode: failure.code,
          },
          { requestId },
        );
        throw failure;
      }

      const { id, storyId, storyName, state, currentSceneId, history, startedAt, updatedAt, finishedAt } = updated;
      if (state === 'finished') {
        await audit.tryCreate(
          {
            ...record,
            operation: 'playthrough/finish',
            result: 'success',
            detail: { finalSceneId: currentSceneId, decisionCount: history.length },
          },
          { requestId },
        );
      }
      const uuAppErrorMap = { ...req.uuAppErrorMap };
      let progress = null;
      try {
        const counts = await playthroughs.visitedCounts(playerId, [storyId]);
        const visitedSceneCount = counts.get(storyId) ?? 0;
        progress = {
          visitedSceneCount,
          totalSceneCount: next.sceneCount,
          percent: Math.min(100, Math.round((100 * visitedSceneCount) / next.sceneCount)),
        };
      } catch (error) {
        console.error({ requestId, operation: OPERATION, error: error.message });
        uuAppErrorMap.progressLoadFailed = { playthroughId };
      }
      res.json({
        playthrough: { id, storyId, storyName, state, currentSceneId, startedAt, updatedAt, finishedAt },
        currentScene: currentSceneDto(next.scene),
        progress,
        uuAppErrorMap,
      });
    }),
  );
}
