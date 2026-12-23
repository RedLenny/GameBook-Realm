import { z } from 'zod';
import { commandInput, objectIdInput } from '../../../shared/commandInput.js';
import { AppError, asyncHandler } from '../../../shared/errors.js';
import { gatewayPlayer } from '../../../shared/internalAuth.js';
import { checkReplay, creationId, requestKeyInput } from '../creationKey.js';
import { sceneLimits } from '../limits.js';
import { expectedUpdatedAtInput } from '../version.js';

const decisionInput = z.object({
  sceneId: objectIdInput,
  text: z.string().trim().min(1).max(sceneLimits.maxDecisionTextLength),
  targetSceneId: objectIdInput,
});

export const decisionCreateSchema = decisionInput.extend({ requestKey: requestKeyInput });
const decisionUpdateSchema = decisionInput.extend({
  decisionId: objectIdInput,
  expectedUpdatedAt: expectedUpdatedAtInput,
});
const decisionDeleteSchema = z.object({ sceneId: objectIdInput, decisionId: objectIdInput });

async function checkTarget(scenes, scene, targetSceneId) {
  const { id: sceneId } = scene;
  if (scene.type === 'final') {
    throw new AppError(
      409,
      'finalSceneDecisionForbidden',
      'Z koncové scény nelze přidat rozhodnutí. Změňte typ scény na běžnou.',
      { sceneId, type: 'final' },
    );
  }
  if (sceneId === targetSceneId) {
    throw new AppError(400, 'targetSceneSameAsSource', 'Rozhodnutí musí vést do jiné scény příběhu.', {
      sceneId,
      targetSceneId,
    });
  }
  const target = await scenes.get(targetSceneId);
  if (!target) throw new AppError(404, 'targetSceneNotFound', 'Cílová scéna nebyla nalezena.', { targetSceneId });
  if (target.storyId !== scene.storyId) {
    throw new AppError(400, 'targetSceneDifferentStory', 'Cílová scéna musí patřit do stejného příběhu.', {
      sceneId,
      targetSceneId,
    });
  }
}

// Rozhodnutí patří výchozí scéně. Všechny tři příkazy sdílejí kontrolu autora,
// uzamčení při publikaci i ochranu před souběžným smazáním cílové scény.
export function mountDecisions(router, { stories, scenes, audit, token, writeStory, touchDraft }) {
  function handlers(action, schema, errorCode) {
    const operation = 'decision/' + action;
    return [
      gatewayPlayer(token),
      commandInput(schema, 'body'),
      asyncHandler(async (req, res) => {
        const { sceneId, decisionId, text, targetSceneId, requestKey, expectedUpdatedAt } = req.dtoIn;
        const { requestId, playerId } = req;
        const record = {
          actorId: playerId,
          actorName: req.playerName,
          actorProfiles: req.playerProfiles,
          operation,
          entityType: 'decision',
          entityId: decisionId,
          storyId: null,
          detail: { sceneId, targetSceneId },
        };
        const missing = () => new AppError(404, 'sceneNotFound', 'Výchozí scéna nebyla nalezena.', { sceneId });
        const missingDecision = () =>
          new AppError(404, 'decisionNotFound', 'Rozhodnutí nebylo nalezeno.', { sceneId, decisionId });
        const changed = () =>
          new AppError(409, 'decisionChanged', 'Rozhodnutí se mezitím změnilo. Vaše úpravy nebyly uloženy.', {
            sceneId,
            decisionId,
          });

        let updated,
          replayed = false;
        try {
          const source = await scenes.get(sceneId);
          if (!source) throw missing();
          const { storyId } = source;
          record.storyId = storyId;
          updated = await writeStory(storyId, async () => {
            const scene = await scenes.getInStory(storyId, sceneId);
            if (!scene) throw missing();
            const story = await stories.get(storyId);
            if (!story) throw new AppError(404, 'storyNotFound', 'Příběh nebyl nalezen.', { storyId });
            if (story.authorId !== playerId) {
              throw new AppError(403, 'userNotAuthorized', 'Rozhodnutí může upravovat jen autor příběhu.', { sceneId });
            }
            if (story.state !== 'draft') {
              throw new AppError(409, 'storyNotEditable', 'Rozhodnutí publikovaného příběhu nelze měnit.', {
                storyId,
                state: story.state,
              });
            }
            const saved = async (result) => {
              if (result) await touchDraft(req, storyId);
              return result;
            };
            if (decisionId) {
              const previous = scene.decisions.find((item) => item.id === decisionId);
              if (!previous) throw missingDecision();
              if (action === 'delete') {
                record.detail.targetSceneId = previous.targetSceneId;
                await stories.markDeleted(decisionId, storyId);
                return saved(await scenes.removeDecision(sceneId, decisionId));
              }
              record.detail.previousTargetSceneId = previous.targetSceneId;
              if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== scene.updatedAt) throw changed();
            }

            await checkTarget(scenes, scene, targetSceneId);
            const input = { text, targetSceneId };
            if (action === 'update') {
              const result = await scenes.updateDecision(sceneId, decisionId, input, {
                expectedUpdatedAt: scene.updatedAt,
              });
              if (result) return saved(result);
              const latest = await scenes.getInStory(storyId, sceneId);
              if (!latest) throw missing();
              if (!latest.decisions.some((item) => item.id === decisionId)) throw missingDecision();
              throw changed();
            }

            const id = creationId(operation, playerId, requestKey, sceneId);
            const existing = id && scene.decisions.find((item) => item.id === id.toHexString());
            if (existing) {
              checkReplay(existing, input);
              replayed = true;
              return scene;
            }
            if (id) await stories.checkCreationId(id);
            const result = await scenes.addDecision(sceneId, input, { id });
            if (!result) {
              throw new AppError(409, 'decisionLimitExceeded', 'Scéna již obsahuje maximální počet rozhodnutí.', {
                sceneId,
                maxDecisionsPerScene: sceneLimits.maxDecisionsPerScene,
              });
            }
            record.entityId = result.decision.id;
            return saved(result.scene);
          });
          if (!updated) throw missingDecision();
        } catch (error) {
          let failure = error;
          if (!(error instanceof AppError)) {
            console.error({ requestId, operation, error: error.message });
            failure = new AppError(500, errorCode, 'Změnu rozhodnutí se nepodařilo uložit. Zkuste to znovu.', {
              sceneId,
            });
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
        if (!replayed) await audit.tryCreate({ ...record, result: 'success' }, { requestId });
        res.status(action === 'create' ? 201 : 200).json({ scene: updated, uuAppErrorMap: req.uuAppErrorMap });
      }),
    ];
  }

  router.post('/decision/create', ...handlers('create', decisionCreateSchema, 'decisionCreateFailed'));
  router.post('/decision/update', ...handlers('update', decisionUpdateSchema, 'decisionUpdateFailed'));
  router.post('/decision/delete', ...handlers('delete', decisionDeleteSchema, 'decisionDeleteFailed'));
}
