import { z } from 'zod';
import { commandInput, objectIdInput } from '../../../shared/commandInput.js';
import { DuplicateKeyError } from '../../../shared/db.js';
import { AppError, asyncHandler } from '../../../shared/errors.js';
import { gatewayPlayer } from '../../../shared/internalAuth.js';
import { sceneLimits, sceneTypes } from '../limits.js';
import { expectedUpdatedAtInput } from '../version.js';

const OPERATION = 'scene/update';
const notBlank = (value) => value.trim().length > 0;

// Název se ořízne, text scény se ukládá tak, jak ho autor napsal, jen nesmí být prázdný.
export const sceneUpdateSchema = z.object({
  id: objectIdInput,
  name: z.string().trim().min(1).max(sceneLimits.maxNameLength),
  content: z.string().min(1).max(sceneLimits.maxContentLength).refine(notBlank, 'Nesmí obsahovat pouze mezery'),
  type: z.enum(sceneTypes),
  expectedUpdatedAt: expectedUpdatedAtInput,
});

// POST /api/stories/scene/update (přes gateway), profily Users a Authorities.
// Scénu smí upravit jen autor příběhu (Authorities cizí obsah neupravují) a jen v konceptu.
// Změna typu: „initial“ jen když příběh nemá jinou úvodní scénu, „final“ jen když ze scény nevede rozhodnutí.
export function mountSceneUpdate(router, { stories, scenes, audit, token, writeStory, touchDraft }) {
  router.post(
    '/scene/update',
    gatewayPlayer(token),
    commandInput(sceneUpdateSchema, 'body'),
    asyncHandler(async (req, res) => {
      const { id, expectedUpdatedAt, ...patch } = req.dtoIn;
      const { requestId, playerId } = req;
      const record = {
        actorId: playerId,
        actorName: req.playerName,
        actorProfiles: req.playerProfiles,
        operation: OPERATION,
        entityType: 'scene',
        entityId: id,
        storyId: null,
        detail: {},
      };
      const missingScene = () => new AppError(404, 'sceneNotFound', 'Vybraná scéna nebyla nalezena.', { id });
      const changedScene = () =>
        new AppError(409, 'sceneChanged', 'Scéna se mezitím změnila. Vaše úpravy nebyly uloženy.', { id });
      const initialExists = (storyId, existing) =>
        new AppError(
          409,
          'initialSceneAlreadyExists',
          'Tento příběh již obsahuje úvodní scénu. Nejprve změňte typ stávající úvodní scény.',
          { storyId, existingSceneId: existing?.id ?? null },
        );
      const finalHasDecisions = (decisionCount) =>
        new AppError(
          409,
          'finalSceneHasDecisions',
          'Scénu nelze označit jako koncovou, protože obsahuje rozhodnutí. Nejprve odstraňte všechna její rozhodnutí.',
          { id, decisionCount },
        );

      let updated;
      try {
        const scene = await scenes.get(id);
        if (!scene) throw missingScene();
        const { storyId } = scene;
        record.storyId = storyId;
        updated = await writeStory(storyId, async () => {
          const current = await scenes.getInStory(storyId, id);
          if (!current) throw missingScene();
          record.detail = {
            changedFields: ['name', 'content', 'type'].filter((field) => patch[field] !== current[field]),
            previousType: current.type,
            newType: patch.type,
          };
          const story = await stories.get(storyId);
          if (!story) throw new AppError(404, 'storyNotFound', 'Příběh nebyl nalezen.', { storyId });
          if (story.authorId !== playerId) {
            throw new AppError(403, 'userNotAuthorized', 'Uživatel nemá oprávnění upravit tuto scénu.', { id });
          }
          if (story.state !== 'draft') {
            throw new AppError(409, 'storyNotEditable', 'Scény publikovaného příběhu nelze upravovat.', {
              storyId,
              state: story.state,
            });
          }
          if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== current.updatedAt) throw changedScene();

          if (patch.type === 'initial' && current.type !== 'initial') {
            const existing = await scenes.getInitial(storyId);
            if (existing) throw initialExists(storyId, existing);
          }
          if (patch.type === 'final' && current.type !== 'final' && current.decisions.length) {
            throw finalHasDecisions(current.decisions.length);
          }

          try {
            const result = await scenes.update(id, patch, { expectedUpdatedAt: current.updatedAt });
            if (result) {
              await touchDraft(req, storyId);
              return result;
            }
          } catch (error) {
            // Souběžná změna na úvodní scénu zastaví unikátní index.
            if (error instanceof DuplicateKeyError) {
              throw initialExists(storyId, await scenes.getInitial(storyId).catch(() => null));
            }
            throw error;
          }
          // Mezi kontrolou a zápisem mohla scéna zmizet nebo se změnit.
          const latest = await scenes.getInStory(storyId, id);
          if (!latest) throw missingScene();
          if (patch.type === 'final' && latest.decisions.length) throw finalHasDecisions(latest.decisions.length);
          throw changedScene();
        });
      } catch (error) {
        let failure = error;
        if (!(error instanceof AppError)) {
          console.error({ requestId, operation: OPERATION, error: error.message });
          failure = new AppError(500, 'sceneUpdateFailed', 'Scénu se nepodařilo upravit. Zkuste to prosím znovu.', {
            id,
          });
        }
        // Zamítnutý (denied) i neúspěšný (error) pokus se zapíše do audit logu a vrátí chybu.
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

      await audit.tryCreate({ ...record, result: 'success' }, { requestId });
      res.json({ scene: updated, uuAppErrorMap: req.uuAppErrorMap });
    }),
  );
}
