import { z } from 'zod';
import { commandInput, objectIdInput } from '../../../shared/commandInput.js';
import { AppError, asyncHandler } from '../../../shared/errors.js';
import { gatewayPlayer } from '../../../shared/internalAuth.js';

const OPERATION = 'story/publish';

// dtoIn podle Application Modelu (Command publishStory).
export const storyPublishSchema = z.object({ storyId: objectIdInput });

/**
 * Kontrola struktury před publikací. Vrací všechny problémy najednou (issueList):
 *   missingInitialScene  příběh nemá úvodní scénu (sceneId: null)
 *   missingFinalScene    příběh nemá žádnou koncovou scénu (sceneId: null)
 *   invalidDecision      rozhodnutí vede do neexistující scény, nebo vede z koncové scény
 *   deadEndScene         z nekoncové scény se nedá dojít do žádného konce
 * Cykly jsou povolené, pokud z nich vede cesta ke konci.
 */
export function checkPublication(scenes) {
  const issueList = [];
  if (!scenes.some((scene) => scene.type === 'initial')) issueList.push({ code: 'missingInitialScene', sceneId: null });
  const endings = scenes.filter((scene) => scene.type === 'final');
  if (!endings.length) issueList.push({ code: 'missingFinalScene', sceneId: null });

  // Hrany proti směru rozhodnutí: cílová scéna → scény, ze kterých do ní vede platné rozhodnutí.
  const predecessors = new Map(scenes.map(({ id }) => [id, []]));
  for (const scene of scenes) {
    for (const decision of scene.decisions) {
      const incoming = predecessors.get(decision.targetSceneId);
      if (!incoming || scene.type === 'final') {
        issueList.push({ code: 'invalidDecision', sceneId: scene.id, decisionId: decision.id });
      } else {
        incoming.push(scene.id);
      }
    }
  }

  const playable = scenes.filter((scene) => scene.type !== 'final');
  let deadEnds;
  if (endings.length) {
    // Procházíme od konců proti směru rozhodnutí; co se nenavštíví, nemá cestu ke konci.
    const queue = endings.map(({ id }) => id);
    const canFinish = new Set(queue);
    for (let index = 0; index < queue.length; index++) {
      for (const source of predecessors.get(queue[index])) {
        if (!canFinish.has(source)) {
          canFinish.add(source);
          queue.push(source);
        }
      }
    }
    deadEnds = playable.filter(({ id }) => !canFinish.has(id));
  } else {
    // Bez koncové scény by „bez cesty ke konci“ byla každá scéna. Hlásíme jen scény bez pokračování,
    // aby seznam zůstal čitelný (chybějící konec už hlásí missingFinalScene).
    const hasExit = new Set([...predecessors.values()].flat());
    deadEnds = playable.filter(({ id }) => !hasExit.has(id));
  }
  for (const { id } of deadEnds) issueList.push({ code: 'deadEndScene', sceneId: id });
  return issueList;
}

// POST /api/stories/story/publish (přes gateway), profily Users a Authorities.
// Publikovat smí jen autor a jen koncept. Po publikaci se příběh zařadí do katalogu (Discovery).
export function mountStoryPublish(router, { stories, scenes, audit, indexStory, token, writeStory }) {
  router.post(
    '/story/publish',
    gatewayPlayer(token),
    commandInput(storyPublishSchema, 'body'),
    asyncHandler(async (req, res) => {
      const { storyId } = req.dtoIn;
      const { requestId, playerId } = req;
      const record = {
        actorId: playerId,
        actorName: req.playerName,
        actorProfiles: req.playerProfiles,
        operation: OPERATION,
        entityType: 'story',
        entityId: storyId,
        storyId,
        detail: {},
      };
      const alreadyPublished = () =>
        new AppError(409, 'storyAlreadyPublished', 'Tento příběh již byl publikován.', { storyId, state: 'published' });
      const technical = (code, message) => (error) => {
        console.error({ requestId, operation: OPERATION, error: error.message });
        throw new AppError(500, code, message, { storyId });
      };

      let published;
      try {
        published = await writeStory(storyId, async () => {
          const story = await stories.get(storyId).catch(technical('storyLoadFailed', 'Příběh se nepodařilo načíst.'));
          if (!story) throw new AppError(404, 'storyNotFound', 'Příběh nebyl nalezen.', { storyId });
          record.detail.previousState = story.state;
          if (story.authorId !== playerId) {
            throw new AppError(403, 'userNotAuthorized', 'Uživatel nemá oprávnění publikovat tento příběh.', {
              storyId,
            });
          }
          if (story.state !== 'draft') throw alreadyPublished();

          const sceneList = await scenes
            .listByStory(storyId)
            .catch(technical('sceneLoadFailed', 'Scény příběhu se nepodařilo načíst.'));
          const issueList = checkPublication(sceneList);
          record.detail.errorCount = issueList.length;
          if (issueList.length) {
            throw new AppError(
              409,
              'publishCheckFailed',
              'Příběh nelze publikovat. Opravte chyby ve struktuře příběhu.',
              { storyId, errorCount: issueList.length, issueList },
            );
          }

          const updated = await stories
            .publish(storyId)
            .catch(technical('storyPublishFailed', 'Příběh se nepodařilo publikovat. Zkuste to prosím znovu.'));
          if (!updated) throw alreadyPublished();
          record.detail.newState = updated.state;
          return { ...updated, sceneCount: sceneList.length };
        });
      } catch (error) {
        let failure = error;
        if (!(error instanceof AppError)) {
          console.error({ requestId, operation: OPERATION, error: error.message });
          failure = new AppError(
            500,
            'storyPublishFailed',
            'Příběh se nepodařilo publikovat. Zkuste to prosím znovu.',
            { storyId },
          );
        }
        // Neúspěšná kontrola struktury je podle Application Modelu „error“ s počtem chyb, ostatní zamítnutí „denied“.
        const result = failure.status >= 500 || failure.code === 'publishCheckFailed' ? 'error' : 'denied';
        await audit.tryCreate({ ...record, result, errorCode: failure.code }, { requestId });
        throw failure;
      }

      const uuAppErrorMap = { ...req.uuAppErrorMap };
      await Promise.all([
        audit.tryCreate({ ...record, result: 'success' }, { requestId }),
        (async () => {
          try {
            await indexStory(storyId, requestId);
          } catch (error) {
            console.error({ requestId, operation: OPERATION, error: error.message });
            // Příběh byl publikován, ale ve veřejném katalogu se zobrazí později (doplní ho reconciliation).
            uuAppErrorMap.storyIndexUpdateFailed = { storyId };
          }
        })(),
      ]);
      res.json({ story: published, uuAppErrorMap });
    }),
  );
}
