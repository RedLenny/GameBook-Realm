import { createServiceApp } from '../../shared/serviceApp.js';
import { Router } from 'express';
import { z } from 'zod';
import { serviceToken } from '../../config.js';
import { fromDoc, serviceDatabase, toObjectId } from '../../shared/db.js';
import { AppError, asyncHandler } from '../../shared/errors.js';
import { commandInput, objectIdInput } from '../../shared/commandInput.js';
import { internalAuth } from '../../shared/internalAuth.js';
import { publicationPageSize, publishedRating, savePublishedRating } from '../../shared/publishedStories.js';
import { createAuditClient } from '../../shared/auditClient.js';
import { createServiceClients } from '../../shared/serviceClients.js';
import { createStoryDao } from './dao/storyDao.js';
import { createSceneDao } from './dao/sceneDao.js';
import { mountStoryCreate } from './commands/storyCreate.js';
import { mountStoryDelete } from './commands/storyDelete.js';
import { mountStoryUpdate } from './commands/storyUpdate.js';
import { mountSceneCreate } from './commands/sceneCreate.js';
import { mountDecisions } from './commands/decisionCreate.js';
import { mountStoryGet, scenePage, storyGetSchema } from './commands/storyGet.js';
import { mountStoryList } from './commands/storyList.js';
import { mountSceneDelete } from './commands/sceneDelete.js';
import { mountSceneUpdate } from './commands/sceneUpdate.js';
import { mountStoryPublish } from './commands/storyPublish.js';
import { createWriteQueue } from '../../shared/writeQueue.js';

const choiceInput = z.object({ storyId: objectIdInput, sceneId: objectIdInput, decisionId: objectIdInput });
const sceneInput = z.object({ storyId: objectIdInput, sceneId: objectIdInput });

function playableScene({ id, name, content, type, decisions }) {
  return {
    id,
    name,
    content,
    type,
    decisions: decisions.map(({ id: decisionId, text }) => ({ id: decisionId, text })),
  };
}

export function createStoryApp({
  db = serviceDatabase('story'),
  token = serviceToken,
  clients = createServiceClients(),
  router = Router(),
  ...options
} = {}) {
  // Veřejné příkazy (přes gateway pod /api/stories).
  const audit = createAuditClient(clients.audit, 'story', db);
  const storyDao = createStoryDao(db);
  const sceneDao = createSceneDao(db);
  // Obsah je v tuto chvíli uložený. Výpadek aktualizace času nesmí vést
  // k tomu, že autor znovu odešle úspěšně uloženou změnu.
  async function touchDraft(req, storyId) {
    try {
      await storyDao.touchDraft(storyId);
    } catch (error) {
      console.error({ requestId: req.requestId, operation: 'story/touchDraft', code: error.code ?? error.name });
      req.uuAppErrorMap.storyTimeUpdateFailed = { storyId };
    }
  }
  const edits = { stories: storyDao, scenes: sceneDao, audit, token, writeStory: createWriteQueue(), touchDraft };
  mountStoryCreate(router, edits);
  mountStoryUpdate(router, edits);
  mountSceneCreate(router, edits);
  mountDecisions(router, edits);
  mountSceneUpdate(router, edits);
  mountSceneDelete(router, edits);
  mountStoryPublish(router, {
    ...edits,
    indexStory: (storyId, requestId) =>
      clients.discovery.request('/internal/storyIndex/create', {
        method: 'POST',
        requestId,
        body: { storyId },
      }),
  });
  mountStoryGet(router, edits);
  mountStoryList(router, { stories: storyDao, scenes: sceneDao, token });

  const internal = Router();
  const deletion = mountStoryDelete(router, internal, { ...edits, clients });
  const guard = internalAuth(token, { required: true });
  const stories = db.collection('stories');
  const fields = {
    name: 1,
    state: 1,
    description: 1,
    genre: 1,
    authorId: 1,
    authorName: 1,
    publishedAt: 1,
    averageRating: 1,
    ratingCount: 1,
  };

  // Discovery posílá pouze souhrn, nikdy jednotlivé hlasy. Obsah ani
  // čas poslední úpravy publikovaného příběhu se tím nemění.
  internal.post(
    '/story/updateRating',
    guard,
    commandInput(publishedRating, 'body'),
    asyncHandler(async (req, res) => {
      const { storyId } = req.dtoIn;
      const updated = await savePublishedRating(stories, req.dtoIn);
      if (!updated && (await storyDao.get(storyId))?.state !== 'published') {
        throw new AppError(404, 'storyNotPublished', 'Publikovaný příběh nenalezen.', { storyId });
      }
      res.json({ storyId, updated, uuAppErrorMap: req.uuAppErrorMap });
    }),
  );

  // Ke startu stačí úvodní scéna. Úplný seznam pro Gameplay načítáme jen na
  // vyžádání, po stránkách. Nevracíme obsah konceptu ani cíle rozhodnutí.
  const playableInput = storyGetSchema.extend({ includeScenes: z.enum(['true', 'false']).optional() });
  internal.get(
    '/story/getPlayable',
    guard,
    commandInput(playableInput, 'query'),
    asyncHandler(async (req, res) => {
      const { id } = req.dtoIn;
      const story = await storyDao.get(id);
      if (!story) throw new AppError(404, 'storyNotFound', 'Příběh nebyl nalezen.', { storyId: id });
      const meta = { id: story.id, name: story.name, state: story.state };
      if (story.state !== 'published') return res.json({ story: meta });
      const [page, initial] = await Promise.all([
        req.dtoIn.includeScenes === 'true'
          ? scenePage(sceneDao, id, req.dtoIn.sceneOffset, playableScene)
          : sceneDao.countByStories([id]).then((counts) => ({ sceneCount: counts.get(id) })),
        sceneDao.getInitial(id),
      ]);
      res.json({ story: meta, ...page, initialScene: initial && playableScene(initial) });
    }),
  );
  internal.get(
    '/playthrough/resolveDecision',
    guard,
    commandInput(choiceInput, 'query'),
    asyncHandler(async (req, res) => {
      const { storyId, sceneId, decisionId } = req.dtoIn;
      const story = await storyDao.get(storyId);
      if (!story) throw new AppError(404, 'storyNotFound', 'Příběh nebyl nalezen.', { storyId });
      if (story.state !== 'published') {
        throw new AppError(409, 'storyNotPublished', 'Příběh není dostupný pro hraní.', { storyId });
      }
      const source = await sceneDao.getInStory(storyId, sceneId);
      if (!source) throw new AppError(404, 'sceneNotFound', 'Aktuální scéna nebyla nalezena.', { sceneId });
      const decision = source.decisions.find((item) => item.id === decisionId);
      if (!decision || source.type === 'final') {
        throw new AppError(404, 'decisionNotFound', 'Tato volba v aktuální scéně není dostupná.', { decisionId });
      }
      const [target, counts] = await Promise.all([
        sceneDao.getInStory(storyId, decision.targetSceneId),
        sceneDao.countByStories([storyId]),
      ]);
      if (!target) throw new AppError(409, 'targetSceneNotFound', 'Cílová scéna nebyla nalezena.');
      res.json({ scene: playableScene(target), sceneCount: counts.get(storyId) });
    }),
  );
  // playthrough/getScene (internal, for playthrough/get): the current scene of a playthrough
  // without targetSceneId, plus the scene count for progress.
  internal.get(
    '/playthrough/getScene',
    guard,
    commandInput(sceneInput, 'query'),
    asyncHandler(async (req, res) => {
      const { storyId, sceneId } = req.dtoIn;
      const story = await storyDao.get(storyId);
      if (!story) throw new AppError(404, 'storyNotFound', 'Příběh nebyl nalezen.', { storyId });
      if (story.state !== 'published') {
        throw new AppError(409, 'storyNotPublished', 'Příběh není dostupný pro hraní.', { storyId });
      }
      const [scene, counts] = await Promise.all([
        sceneDao.getInStory(storyId, sceneId),
        sceneDao.countByStories([storyId]),
      ]);
      if (!scene) throw new AppError(404, 'sceneNotFound', 'Aktuální scéna nebyla nalezena.', { sceneId });
      res.json({ scene: playableScene(scene), sceneCount: counts.get(storyId) });
    }),
  );
  internal.get(
    '/story/publishedPage',
    guard,
    commandInput(z.object({ after: objectIdInput.optional() }), 'query'),
    asyncHandler(async (req, res) => {
      const filter = { state: 'published' };
      if (req.dtoIn.after) filter._id = { $gt: toObjectId(req.dtoIn.after) };
      const rows = await stories.find(filter).project(fields).sort({ _id: 1 }).limit(publicationPageSize).toArray();
      res.json({ itemList: rows.map(fromDoc) });
    }),
  );
  // story/summaries (interní, pro playthrough/list): souhrny publikovaných příběhů s počtem scén.
  // Volitelné sceneIds vrátí i názvy těchto scén (sceneList), ale jen ze stejných publikovaných příběhů.
  const summariesInput = z.object({
    storyIds: z.array(objectIdInput).min(1).max(100),
    sceneIds: z.array(objectIdInput).max(100).default([]),
  });
  internal.post(
    '/story/summaries',
    guard,
    commandInput(summariesInput, 'body'),
    asyncHandler(async (req, res) => {
      const rows = await stories
        .aggregate([
          { $match: { _id: { $in: req.dtoIn.storyIds.map(toObjectId) }, state: { $ne: 'deleting' } } },
          {
            $lookup: {
              from: 'scenes',
              localField: '_id',
              foreignField: 'storyId',
              pipeline: [{ $count: 'n' }],
              as: 'counts',
            },
          },
          { $project: { ...fields, sceneCount: { $ifNull: [{ $first: '$counts.n' }, 0] } } },
        ])
        .toArray();
      // Distinguish a deleted ID from a draft without returning draft content.
      const existing = new Set(rows.map((row) => row._id.toHexString()));
      const published = rows.filter((row) => row.state === 'published');
      const sceneIds = [...new Set(req.dtoIn.sceneIds)];
      const sceneRows =
        sceneIds.length && published.length
          ? await db
              .collection('scenes')
              .find(
                { _id: { $in: sceneIds.map(toObjectId) }, storyId: { $in: published.map((row) => row._id) } },
                { projection: { storyId: 1, name: 1 } },
              )
              .toArray()
          : [];
      res.json({
        itemList: published.map(fromDoc),
        missingIds: req.dtoIn.storyIds.filter((id) => !existing.has(id)),
        sceneList: sceneRows.map((row) => ({
          id: row._id.toHexString(),
          storyId: row.storyId.toHexString(),
          name: row.name,
        })),
      });
    }),
  );
  return createServiceApp({
    name: 'story',
    prefix: '/api/stories',
    dependencies: ['audit'],
    clients,
    token,
    db,
    router,
    internalRouter: internal,
    audit,
    jobs: [deletion],
    ...options,
  });
}
