import { z } from 'zod';
import { storyLimits } from '../limits.js';
import { expectedUpdatedAtInput } from '../version.js';
import { commandInput, objectIdInput } from '../../../shared/commandInput.js';
import { AppError, asyncHandler } from '../../../shared/errors.js';
import { gatewayPlayer } from '../../../shared/internalAuth.js';
import { storyCreateSchema } from './storyCreate.js';

const OPERATION = 'story/update';
const storyUpdateSchema = storyCreateSchema.omit({ requestKey: true }).extend({
  id: objectIdInput,
  name: z.string().refine((value) => value.trim().length > 0),
  description: z.string().optional(),
  expectedUpdatedAt: expectedUpdatedAtInput,
});

// Starší koncept může mít delší název nebo popis. Při změně jiných polí ho nezkracujeme.
function normalizeHeader(current, patch) {
  const invalidValueKeyMap = {};
  const limits = { name: storyLimits.maxNameLength, description: storyLimits.maxDescriptionLength };
  for (const [field, max] of Object.entries(limits)) {
    if (patch[field] === undefined || patch[field] === current[field]) continue;
    patch[field] = patch[field].trim();
    if (patch[field].length > max && patch[field] !== current[field]) {
      invalidValueKeyMap[field] = `Maximální délka je ${max} znaků.`;
    }
  }
  if (Object.keys(invalidValueKeyMap).length) {
    throw new AppError(400, 'invalidDtoIn', 'DtoIn není platný.', {
      invalidValueKeyMap,
      invalidTypeKeyMap: {},
      missingKeyMap: {},
    });
  }
}

// Úprava hlavičky konceptu. Při souběhu s publikací nesmí dojít ke změně publikovaného příběhu.
export function mountStoryUpdate(router, { stories, audit, token, writeStory }) {
  router.post(
    '/story/update',
    gatewayPlayer(token),
    commandInput(storyUpdateSchema, 'body'),
    asyncHandler((req, res) =>
      writeStory(req.dtoIn.id, async () => {
        const { id, expectedUpdatedAt, ...patch } = req.dtoIn;
        const { requestId } = req;
        if (patch.genre === '') patch.genre = null;
        const record = {
          actorId: req.playerId,
          actorName: req.playerName,
          actorProfiles: req.playerProfiles,
          operation: OPERATION,
          entityType: 'story',
          entityId: id,
          storyId: id,
          detail: { fields: Object.keys(patch) },
        };
        const locked = () =>
          new AppError(409, 'storyNotEditable', 'Publikovaný příběh nelze upravovat.', { storyId: id });
        const changed = () =>
          new AppError(409, 'storyChanged', 'Příběh se mezitím změnil. Vaše úpravy nebyly uloženy.', { storyId: id });
        let story;
        try {
          const current = await stories.get(id);
          if (!current) throw new AppError(404, 'storyNotFound', 'Příběh nebyl nalezen.', { storyId: id });
          if (current.authorId !== req.playerId) {
            throw new AppError(403, 'userNotAuthorized', 'Tento příběh nemůžete upravovat.', { storyId: id });
          }
          if (current.state !== 'draft') throw locked();
          if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== current.updatedAt) throw changed();
          normalizeHeader(current, patch);
          story = await stories.update(id, patch, { expectedUpdatedAt: current.updatedAt });
          if (!story) {
            const latest = await stories.get(id);
            if (!latest) throw new AppError(404, 'storyNotFound', 'Příběh nebyl nalezen.', { storyId: id });
            if (latest.state !== 'draft') throw locked();
            throw changed();
          }
        } catch (error) {
          let failure = error;
          if (!(error instanceof AppError)) {
            console.error({ requestId, operation: OPERATION, error: error.message });
            failure = new AppError(500, 'storyUpdateFailed', 'Příběh se nepodařilo uložit.', { storyId: id });
          }
          await audit.tryCreate(
            { ...record, result: failure.status < 500 ? 'denied' : 'error', errorCode: failure.code },
            { requestId },
          );
          throw failure;
        }
        await audit.tryCreate({ ...record, result: 'success' }, { requestId });
        res.json({ story, uuAppErrorMap: req.uuAppErrorMap });
      }),
    ),
  );
}
