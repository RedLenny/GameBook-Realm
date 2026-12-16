import { z } from 'zod';
import { commandInput } from '../../../shared/commandInput.js';
import { AppError, asyncHandler } from '../../../shared/errors.js';
import { gatewayPlayer } from '../../../shared/internalAuth.js';
import { creationId, requestKeyInput } from '../creationKey.js';
import { storyLimits } from '../limits.js';

const OPERATION = 'story/create';

// dtoIn podle Application Modelu (Command createStory).
// Název se ořízne, takže řetězec jen z mezer neprojde (min. 1 znak).
// Prázdný žánr se ukládá jako null, stejně jako vynechaný.
export const storyCreateSchema = z.object({
  requestKey: requestKeyInput,
  name: z.string().trim().min(1).max(storyLimits.maxNameLength),
  description: z.string().trim().max(storyLimits.maxDescriptionLength).optional(),
  genre: z.string().trim().max(storyLimits.maxGenreLength).nullable().optional(),
});

// POST /api/stories/story/create (přes gateway), profily Users a Authorities.
// Nový příběh je vždy koncept bez scén a jeho autorem je volající (authorId ze session).
export function mountStoryCreate(router, { stories, audit, token, writeStory }) {
  router.post(
    '/story/create',
    gatewayPlayer(token),
    commandInput(storyCreateSchema, 'body'),
    asyncHandler(async (req, res) => {
      const { name, description = '', genre } = req.dtoIn;
      const record = {
        actorId: req.playerId,
        actorName: req.playerName,
        // Profiles are resolved by the gateway (Users, possibly Authorities), see gateway/session.js.
        actorProfiles: req.playerProfiles,
        operation: OPERATION,
        entityType: 'story',
        detail: { name, genre: genre || null },
      };

      let story;
      try {
        const id = creationId(OPERATION, req.playerId, req.dtoIn.requestKey);
        const authorName = req.playerName !== req.playerId && !req.playerName.includes('@') ? req.playerName : null;
        const create = () =>
          stories.create({ name, description, genre: genre || null, authorId: req.playerId, authorName }, { id });
        story = id ? await writeStory(id.toHexString(), create) : await create();
      } catch (error) {
        if (error instanceof AppError) {
          await audit.tryCreate({ ...record, result: 'denied', errorCode: error.code }, { requestId: req.requestId });
          throw error;
        }
        console.error({ requestId: req.requestId, operation: OPERATION, error: error.message });
        await audit.tryCreate(
          { ...record, result: 'error', errorCode: 'storyCreateFailed' },
          { requestId: req.requestId },
        );
        throw new AppError(500, 'storyCreateFailed', 'Příběh se nepodařilo vytvořit.');
      }

      if (story.replayed) delete story.replayed;
      else
        await audit.tryCreate(
          { ...record, entityId: story.id, storyId: story.id, result: 'success' },
          { requestId: req.requestId },
        );
      res.status(201).json({ story, uuAppErrorMap: req.uuAppErrorMap });
    }),
  );
}
