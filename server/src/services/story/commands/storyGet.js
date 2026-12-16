import { z } from 'zod';
import { commandInput, objectIdInput, queryInteger } from '../../../shared/commandInput.js';
import { AppError, asyncHandler } from '../../../shared/errors.js';
import { gatewayPlayer } from '../../../shared/internalAuth.js';

const OPERATION = 'story/get';

export const storyGetSchema = z.object({
  id: objectIdInput,
  sceneOffset: queryInteger(0, Number.MAX_SAFE_INTEGER).default(0),
});

// Velikost stránky určuje i délka textů v UTF-8. Běžné příběhy se načtou jedním požadavkem.
const sceneBytes = 3 * 1024 * 1024;
const pageLimit = 250;

export async function scenePage(scenes, id, sceneOffset, map = (scene) => scene) {
  const rows = await scenes.listByStory(id, { skip: sceneOffset, limit: pageLimit });
  const sceneCount =
    rows.length < pageLimit && !sceneOffset ? rows.length : (await scenes.countByStories([id])).get(id);
  const sceneList = [];
  let bytes = 0;
  for (const row of rows) {
    const scene = map(row);
    bytes += Buffer.byteLength(JSON.stringify(scene), 'utf8') + 1;
    if (bytes > sceneBytes && sceneList.length) break;
    sceneList.push(scene);
  }
  const next = sceneOffset + sceneList.length;
  return { sceneCount, sceneList, ...(next < sceneCount && sceneList.length && { nextSceneOffset: next }) };
}

// GET /api/stories/story/get?id= (přes gateway), profily Users a Authorities.
// Koncept vidí jen autor a Authorities (moderace), cizím uživatelům se tváří jako neexistující.
// Scény (sceneList) dostane autor a Authorities, ostatní hráči jen jejich počet, aby se nevyzradil děj.
export function mountStoryGet(router, { stories, scenes, token, writeStory }) {
  router.get(
    '/story/get',
    gatewayPlayer(token),
    commandInput(storyGetSchema, 'query'),
    asyncHandler((req, res) => {
      // Další stránka musí vidět i čas právě dokončované úpravy.
      if (req.dtoIn.sceneOffset) return writeStory(req.dtoIn.id, () => read(req, res));
      return read(req, res);
    }),
  );

  async function read(req, res) {
    const { id } = req.dtoIn;
    const loadFailed = (error) => {
      console.error({ requestId: req.requestId, operation: OPERATION, error: error.message });
      return new AppError(500, 'storyLoadFailed', 'Příběh se nepodařilo načíst.', { storyId: id });
    };

    let story;
    try {
      story = await stories.get(id);
    } catch (error) {
      throw loadFailed(error);
    }
    const canReadContent = story?.authorId === req.playerId || req.playerProfiles.includes('Authorities');
    if (!story || (story.state !== 'published' && !canReadContent)) {
      throw new AppError(404, 'storyNotFound', 'Příběh nebyl nalezen.', { storyId: id });
    }

    try {
      if (canReadContent) {
        const { sceneCount, ...page } = await scenePage(scenes, id, req.dtoIn.sceneOffset);
        return res.json({ story: { ...story, sceneCount }, ...page, uuAppErrorMap: req.uuAppErrorMap });
      }
      const counts = await scenes.countByStories([id]);
      res.json({ story: { ...story, sceneCount: counts.get(id) }, uuAppErrorMap: req.uuAppErrorMap });
    } catch (error) {
      throw loadFailed(error);
    }
  }
}
