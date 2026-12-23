import { mockAuditLog, mockItems, mockScenes, mockStories, mockUser } from '../mocks/data.js';
import { ApiError } from './apiClient.js';
import { sceneLimits, storyLimits } from './limits.js';

// In-memory backend for `npm run dev:client:mock`. Same exports, dtoOut shapes, error codes and
// messages as httpApi.js, so screens can be built without the backend running.
// Data starts from the seed story „Ztracený důkaz“ and resets on page reload.

const MAX_NAME_LENGTH = 200;
const delay = (ms = 200) => new Promise((resolve) => setTimeout(resolve, ms));
const clone = (value) => structuredClone(value);
const now = () => new Date().toISOString();
const nextVersion = (item) => new Date(Math.max(Date.now(), Date.parse(item.updatedAt) + 1)).toISOString();
let counter = 0;
// 24 hex characters like a MongoDB ObjectId.
const newId = () => (Date.now().toString(16) + (counter++).toString(16).padStart(6, '0')).padStart(24, 'f').slice(-24);
const OBJECT_ID = /^[a-f0-9]{24}$/i;

const fail = (status, code, message, details) => {
  throw new ApiError({ status, code, message, details });
};
const invalid = (details) => fail(400, 'invalidDtoIn', 'DtoIn není platný.', details);
const requireIds = (values) => {
  const bad = Object.entries(values).filter(([, value]) => !OBJECT_ID.test(String(value ?? '')));
  if (bad.length) invalid({ fields: bad.map(([key]) => key) });
};
const text = (value, max) => typeof value === 'string' && value.trim() && value.trim().length <= max;

// --- State ---
let items = mockItems.map((i) => ({ ...i }));
let nextId = Math.max(0, ...items.map((i) => i.id)) + 1;
let signedIn = true;
const stories = new Map(mockStories.map((story) => [story.id, clone(story)]));
const scenes = new Map(mockScenes.map((scene) => [scene.id, clone(scene)]));
const playthroughs = new Map();
const ratings = [];
const auditLog = mockAuditLog.map(clone);

// Successful changes are written to the mock audit log like on the backend (audit/create), so the
// Audit log screen shows the user's own actions too. Denied attempts are only in the seed data.
const audit = ({ operation, entityType, entityId = null, storyId = null, detail = {} }) => {
  const actor = user();
  auditLog.push({
    id: newId(),
    actorId: actor.id,
    actorName: actor.name || actor.id,
    actorProfiles: [...actor.profileList],
    operation,
    entityType,
    entityId,
    storyId,
    result: 'success',
    errorCode: null,
    detail,
    requestId: `mock-${auditLog.length + 1}`,
    at: now(),
  });
};

const user = () => {
  if (!signedIn) fail(401, 'NOT_AUTHENTICATED', 'Nejste přihlášen.');
  return mockUser;
};
const storyScenes = (storyId) => [...scenes.values()].filter((scene) => scene.storyId === storyId);
const sceneCount = (storyId) => storyScenes(storyId).length;
const playable = ({ id, name, content, type, decisions }) => ({
  id,
  name,
  content,
  type,
  decisionList: decisions.map(({ id: decisionId, text: decisionText }) => ({ id: decisionId, text: decisionText })),
});
const page = (list, { pageIndex = 0, pageSize = 20 } = {}) => ({
  itemList: list.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize),
  pageInfo: { pageIndex, pageSize, total: list.length },
  uuAppErrorMap: {},
});
// Edits are allowed only to the author and only in a draft; messages differ per command.
const ownDraft = (storyId, { notAuthorized, notEditable }) => {
  const story = stories.get(storyId);
  if (!story) fail(404, 'storyNotFound', 'Příběh nebyl nalezen.', { storyId });
  if (story.authorId !== user().id) fail(403, 'userNotAuthorized', notAuthorized);
  if (story.state !== 'draft') fail(409, 'storyNotEditable', notEditable, { storyId, state: story.state });
  return story;
};
const visited = (storyId) => {
  const ids = new Set();
  for (const run of playthroughs.values()) {
    if (run.storyId === storyId && run.playerId === user().id) run.visitedSceneIds.forEach((id) => ids.add(id));
  }
  return ids.size;
};
const progress = (storyId) => {
  const total = sceneCount(storyId);
  const count = visited(storyId);
  return {
    visitedSceneCount: count,
    totalSceneCount: total,
    percent: Math.min(100, Math.round((100 * count) / total)),
  };
};
const playthroughDto = ({ id, storyId, storyName, state, currentSceneId, startedAt, updatedAt, finishedAt }) => ({
  id,
  storyId,
  storyName,
  state,
  currentSceneId,
  startedAt,
  updatedAt,
  finishedAt,
});
const ownPlaythrough = (playthroughId) => {
  requireIds({ playthroughId });
  const run = playthroughs.get(playthroughId);
  if (!run) fail(404, 'playthroughNotFound', 'Hraní nebylo nalezeno.', { playthroughId });
  if (run.playerId !== user().id) fail(403, 'userNotAuthorized', 'Toto hraní patří jinému hráči.', { playthroughId });
  return run;
};

// Publish Story structure check, the same rules as story/publish on the backend
// (server/src/services/story/commands/storyPublish.js, checkPublication).
function checkPublication(list) {
  const issueList = [];
  if (!list.some((scene) => scene.type === 'initial')) issueList.push({ code: 'missingInitialScene', sceneId: null });
  const endings = list.filter((scene) => scene.type === 'final');
  if (!endings.length) issueList.push({ code: 'missingFinalScene', sceneId: null });
  const predecessors = new Map(list.map(({ id }) => [id, []]));
  for (const scene of list) {
    for (const decision of scene.decisions) {
      const incoming = predecessors.get(decision.targetSceneId);
      if (!incoming || scene.type === 'final')
        issueList.push({ code: 'invalidDecision', sceneId: scene.id, decisionId: decision.id });
      else incoming.push(scene.id);
    }
  }
  const playableScenes = list.filter((scene) => scene.type !== 'final');
  let deadEnds;
  if (endings.length) {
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
    deadEnds = playableScenes.filter(({ id }) => !canFinish.has(id));
  } else {
    const hasExit = new Set([...predecessors.values()].flat());
    deadEnds = playableScenes.filter(({ id }) => !hasExit.has(id));
  }
  for (const { id } of deadEnds) issueList.push({ code: 'deadEndScene', sceneId: id });
  return issueList;
}

// --- Template items ---
export async function listItems() {
  await delay();
  return items.map((i) => ({ ...i }));
}

export async function createItem(name) {
  await delay();
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (!trimmed || trimmed.length > MAX_NAME_LENGTH) {
    throw new Error(`Pole "name" musí být text o délce 1 až ${MAX_NAME_LENGTH} znaků`);
  }
  const item = { id: nextId++, name: trimmed, done: false };
  items.push(item);
  return { ...item };
}

export async function deleteItem(id) {
  await delay();
  if (!/^\d+$/.test(String(id)) || !Number.isSafeInteger(Number(id))) {
    throw new Error('Neplatné id');
  }
  const before = items.length;
  items = items.filter((i) => i.id !== id);
  if (items.length === before) {
    throw new Error('Položka nenalezena');
  }
  return null;
}

// --- Authentication ---
// In the mock, opening the login URL signs the mock user in again.
export function loginUrl() {
  signedIn = true;
  return '/';
}

// The mock data source always uses Petr. The other accounts live in the local database.
export async function loginDemo() {
  signedIn = true;
  return null;
}

export async function getMe() {
  await delay();
  if (!signedIn) return null;
  return { ...clone(mockUser), sessionExpiresAt: new Date(Date.now() + 8 * 3600 * 1000).toISOString() };
}

export async function logout() {
  await delay();
  signedIn = false;
  return null;
}

// --- Story Service ---
const submissions = new Map();
const deletedContentIds = new Set();
function submissionId(operation, parentId, requestKey) {
  if (!requestKey) return newId();
  if (!/^[a-f0-9]{32}$/.test(requestKey)) invalid({ fields: ['requestKey'] });
  const key = [operation, user().id, parentId, requestKey].join(':');
  if (!submissions.has(key)) submissions.set(key, newId());
  const id = submissions.get(key);
  if (deletedContentIds.has(id)) fail(409, 'requestKeyConflict', 'Původní záznam už byl smazán. Obnovte stránku.');
  return id;
}

function checkReplay(saved, fields) {
  if (!saved || Object.entries(fields).some(([field, value]) => saved[field] !== value)) {
    fail(409, 'requestKeyConflict', 'Pod tímto klíčem už byla uložena jiná data. Obnovte stránku.');
  }
}

function storyFields(name, description, genre, original) {
  if (!text(name, storyLimits.maxNameLength) && (!original || name !== original.name)) invalid({ fields: ['name'] });
  if (
    typeof description !== 'string' ||
    (description.trim().length > storyLimits.maxDescriptionLength && description !== original?.description)
  ) {
    invalid({ fields: ['description'] });
  }
  if (genre != null && (typeof genre !== 'string' || genre.trim().length > storyLimits.maxGenreLength)) {
    invalid({ fields: ['genre'] });
  }
  return {
    name: name === original?.name ? name : name.trim(),
    description: description === original?.description ? description : description.trim(),
    genre: genre?.trim() || null,
  };
}

export async function storyCreate({ name, description, genre } = {}, { requestKey } = {}) {
  await delay();
  const author = user();
  const id = submissionId('story', null, requestKey);
  const fields = storyFields(name, description === undefined ? '' : description, genre);
  if (stories.has(id)) {
    checkReplay(stories.get(id), fields);
    return { story: clone(stories.get(id)), uuAppErrorMap: {} };
  }
  const story = {
    id,
    ...fields,
    authorName: author.name,
    state: 'draft',
    authorId: author.id,
    createdAt: now(),
    updatedAt: now(),
    publishedAt: null,
  };
  stories.set(story.id, story);
  audit({
    operation: 'story/create',
    entityType: 'story',
    entityId: story.id,
    storyId: story.id,
    detail: { name: story.name, genre: story.genre },
  });
  return { story: clone(story), uuAppErrorMap: {} };
}

export async function storyUpdate({ id, name, description, genre } = {}, { expectedUpdatedAt } = {}) {
  await delay();
  requireIds({ id });
  const story = ownDraft(id, {
    notAuthorized: 'Tento příběh nemůžete upravovat.',
    notEditable: 'Publikovaný příběh nelze upravovat.',
  });
  if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== story.updatedAt) {
    fail(409, 'storyChanged', 'Příběh se mezitím změnil. Vaše úpravy nebyly uloženy.', { storyId: id });
  }
  const fields = storyFields(
    name,
    description === undefined ? story.description : description,
    genre === undefined ? story.genre : genre,
    story,
  );
  Object.assign(story, fields, { updatedAt: nextVersion(story) });
  audit({
    operation: 'story/update',
    entityType: 'story',
    entityId: id,
    storyId: id,
    detail: { fields: Object.keys(fields) },
  });
  return { story: clone(story), uuAppErrorMap: {} };
}

export async function storyGet(id) {
  await delay();
  requireIds({ id });
  const story = stories.get(id);
  // Drafts and scenes: the author and Authorities (moderation); other players get only the scene count.
  const canReadContent = story?.authorId === user().id || user().profileList.includes('Authorities');
  if (!story || (story.state !== 'published' && !canReadContent))
    fail(404, 'storyNotFound', 'Příběh nebyl nalezen.', { storyId: id });
  const result = { story: { ...clone(story), sceneCount: sceneCount(id) }, uuAppErrorMap: {} };
  if (canReadContent) result.sceneList = clone(storyScenes(id));
  return result;
}

function filterGenres(items, includeGenres) {
  if (!includeGenres) return {};
  const genres = items.map((item) => item.genre).filter(Boolean);
  return { genreList: [...new Set(genres)].sort((a, b) => a.localeCompare(b, 'cs')) };
}

export async function storyList({ state, name = '', genre, sort = 'updated', pageIndex, pageSize } = {}, options) {
  await delay();
  const author = user();
  if (typeof name !== 'string' || name.trim().length > 120) invalid({ fields: ['name'] });
  if (genre && !text(genre, storyLimits.maxGenreLength)) invalid({ fields: ['genre'] });
  const own = [...stories.values()].filter((story) => story.authorId === author.id);
  const needle = name.trim().toLocaleLowerCase('cs');
  const found = own.filter(
    (story) =>
      (!state || story.state === state) &&
      (!genre || story.genre === genre) &&
      story.name.toLocaleLowerCase('cs').includes(needle),
  );
  const order = {
    updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id),
    oldest: (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
    newest: (a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
    name: (a, b) => a.name.localeCompare(b.name, 'cs', { sensitivity: 'accent' }) || a.id.localeCompare(b.id),
  };
  if (!Object.hasOwn(order, sort)) invalid({ fields: ['sort'] });
  found.sort(order[sort]);
  const items = found.map((story) => ({ ...clone(story), sceneCount: sceneCount(story.id) }));
  return { ...page(items, { pageIndex, pageSize }), ...filterGenres(own, options?.includeGenres) };
}

export const storyDeleteDraft = (id) => deleteStory(id, true);
export const storyDelete = (id) => deleteStory(id, false);

async function deleteStory(id, draftOnly) {
  await delay();
  requireIds({ id });
  if (draftOnly) {
    ownDraft(id, {
      notAuthorized: 'Cizí koncept nemůžete smazat.',
      notEditable: 'Publikovaný příběh nemůžete smazat.',
    });
  } else if (!user().profileList.includes('Authorities')) {
    fail(403, 'userNotAuthorized', 'Příběhy smí odstraňovat pouze moderátor.');
  }
  if (!stories.has(id)) fail(404, 'storyNotFound', 'Příběh nebyl nalezen.', { storyId: id });
  const related = storyScenes(id);
  const runs = [...playthroughs.values()].filter((run) => run.storyId === id);
  const counts = { sceneCount: related.length, playthroughCount: runs.length, ratingCount: 0 };
  for (const scene of related) scenes.delete(scene.id);
  for (const run of runs) playthroughs.delete(run.id);
  for (let i = ratings.length - 1; i >= 0; i--) {
    if (ratings[i].storyId !== id) continue;
    ratings.splice(i, 1);
    counts.ratingCount++;
  }
  stories.delete(id);
  deletedContentIds.add(id);
  audit({
    operation: draftOnly ? 'story/deleteDraft' : 'story/delete',
    entityType: 'story',
    entityId: id,
    storyId: id,
    detail: counts,
  });
  return { deletedStoryId: id, ...counts, uuAppErrorMap: {} };
}

export async function storyPublish(storyId) {
  await delay();
  requireIds({ storyId });
  const story = stories.get(storyId);
  if (!story) fail(404, 'storyNotFound', 'Příběh nebyl nalezen.', { storyId });
  if (story.authorId !== user().id)
    fail(403, 'userNotAuthorized', 'Uživatel nemá oprávnění publikovat tento příběh.', { storyId });
  if (story.state !== 'draft')
    fail(409, 'storyAlreadyPublished', 'Tento příběh již byl publikován.', { storyId, state: 'published' });
  const issueList = checkPublication(storyScenes(storyId));
  if (issueList.length) {
    fail(409, 'publishCheckFailed', 'Příběh nelze publikovat. Opravte chyby ve struktuře příběhu.', {
      storyId,
      errorCount: issueList.length,
      issueList,
    });
  }
  Object.assign(story, { state: 'published', publishedAt: now(), updatedAt: now() });
  audit({ operation: 'story/publish', entityType: 'story', entityId: storyId, storyId });
  return { story: { ...clone(story), sceneCount: sceneCount(storyId) }, uuAppErrorMap: {} };
}

export async function sceneCreate({ storyId, name, content, type } = {}, { requestKey } = {}) {
  await delay();
  requireIds({ storyId });
  if (!text(name, sceneLimits.maxNameLength)) invalid({ fields: ['name'] });
  if (!text(content, sceneLimits.maxContentLength) || content.length > sceneLimits.maxContentLength)
    invalid({ fields: ['content'] });
  if (!['initial', 'regular', 'final'].includes(type)) invalid({ fields: ['type'] });
  const story = ownDraft(storyId, {
    notAuthorized: 'Uživatel nemá oprávnění přidávat scény k tomuto příběhu.',
    notEditable: 'Do publikovaného příběhu nelze přidávat nové scény.',
  });
  const id = submissionId('scene', storyId, requestKey);
  if (scenes.has(id)) {
    checkReplay(scenes.get(id), { name: name.trim(), content, type });
    return { scene: clone(scenes.get(id)), uuAppErrorMap: {} };
  }
  if (type === 'initial') {
    const initial = storyScenes(storyId).find((item) => item.type === 'initial');
    if (initial)
      fail(409, 'initialSceneAlreadyExists', 'Příběh již obsahuje úvodní scénu. Vyberte jiný typ scény.', {
        storyId,
        existingSceneId: initial.id,
      });
  }
  const scene = { id, storyId, name: name.trim(), content, type, decisions: [], createdAt: now(), updatedAt: now() };
  scenes.set(scene.id, scene);
  story.updatedAt = nextVersion(story);
  audit({
    operation: 'scene/create',
    entityType: 'scene',
    entityId: scene.id,
    storyId,
    detail: { name: scene.name, type },
  });
  return { scene: clone(scene), uuAppErrorMap: {} };
}

export async function sceneUpdate({ id, name, content, type } = {}, { expectedUpdatedAt } = {}) {
  await delay();
  requireIds({ id });
  if (!text(name, sceneLimits.maxNameLength)) invalid({ fields: ['name'] });
  if (!text(content, sceneLimits.maxContentLength) || content.length > sceneLimits.maxContentLength)
    invalid({ fields: ['content'] });
  if (!['initial', 'regular', 'final'].includes(type)) invalid({ fields: ['type'] });
  const scene = scenes.get(id);
  if (!scene) fail(404, 'sceneNotFound', 'Vybraná scéna nebyla nalezena.', { id });
  const story = ownDraft(scene.storyId, {
    notAuthorized: 'Uživatel nemá oprávnění upravit tuto scénu.',
    notEditable: 'Scény publikovaného příběhu nelze upravovat.',
  });
  if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== scene.updatedAt) {
    fail(409, 'sceneChanged', 'Scéna se mezitím změnila. Vaše úpravy nebyly uloženy.', { id });
  }
  const existingInitial = storyScenes(scene.storyId).find((other) => other.type === 'initial' && other.id !== id);
  if (type === 'initial' && existingInitial) {
    fail(
      409,
      'initialSceneAlreadyExists',
      'Tento příběh již obsahuje úvodní scénu. Nejprve změňte typ stávající úvodní scény.',
      { storyId: scene.storyId, existingSceneId: existingInitial.id },
    );
  }
  if (type === 'final' && scene.decisions.length) {
    fail(
      409,
      'finalSceneHasDecisions',
      'Scénu nelze označit jako koncovou, protože obsahuje rozhodnutí. Nejprve odstraňte všechna její rozhodnutí.',
      { id, decisionCount: scene.decisions.length },
    );
  }
  Object.assign(scene, { name: name.trim(), content, type, updatedAt: nextVersion(scene) });
  story.updatedAt = nextVersion(story);
  audit({ operation: 'scene/update', entityType: 'scene', entityId: id, storyId: scene.storyId, detail: { type } });
  return { scene: clone(scene), uuAppErrorMap: {} };
}

export async function sceneDelete({ id, removeIncomingDecisions = false } = {}) {
  await delay();
  requireIds({ id });
  if (typeof removeIncomingDecisions !== 'boolean') invalid({ fields: ['removeIncomingDecisions'] });
  const scene = scenes.get(id);
  if (!scene) fail(404, 'sceneNotFound', 'Vybraná scéna nebyla nalezena.', { id });
  const { storyId } = scene;
  const story = ownDraft(storyId, {
    notAuthorized: 'Uživatel nemá oprávnění odstranit tuto scénu.',
    notEditable: 'Scény publikovaného příběhu nelze odstraňovat.',
  });
  if (scene.type === 'initial') fail(409, 'sceneIsInitial', 'Úvodní scénu nelze odstranit.', { id });
  const incomingDecisionList = storyScenes(storyId)
    .filter((other) => other.id !== id)
    .flatMap((other) =>
      other.decisions
        .filter((decision) => decision.targetSceneId === id)
        .map((decision) => ({
          sceneId: other.id,
          sceneName: other.name,
          decisionId: decision.id,
          text: decision.text,
        })),
    );
  if (incomingDecisionList.length) {
    fail(
      409,
      'sceneHasIncomingDecisions',
      'Na tuto scénu vedou rozhodnutí z jiných scén. Nejprve je odstraňte nebo přesměrujte.',
      {
        id,
        incomingDecisionCount: incomingDecisionList.length,
        incomingDecisionList: incomingDecisionList.slice(0, 100),
      },
    );
  }
  scenes.delete(id);
  deletedContentIds.add(id);
  story.updatedAt = nextVersion(story);
  audit({
    operation: 'scene/delete',
    entityType: 'scene',
    entityId: id,
    storyId,
    detail: { incomingDecisionCount: 0, removedIncomingDecisionCount: 0 },
  });
  return { deletedSceneId: id, storyId, removedIncomingDecisionCount: 0, uuAppErrorMap: {} };
}

export const decisionCreate = (input, options) => changeDecision('create', input, options);
export const decisionUpdate = (input, options) => changeDecision('update', input, options);
export const decisionDelete = (input) => changeDecision('delete', input);

async function changeDecision(
  action,
  { sceneId, decisionId, text: decisionText, targetSceneId } = {},
  { requestKey, expectedUpdatedAt } = {},
) {
  await delay();
  requireIds({ sceneId });
  if (action !== 'create') requireIds({ decisionId });
  if (action !== 'delete') {
    requireIds({ targetSceneId });
    if (!text(decisionText, sceneLimits.maxDecisionTextLength)) invalid({ fields: ['text'] });
  }
  const scene = scenes.get(sceneId);
  if (!scene) fail(404, 'sceneNotFound', 'Výchozí scéna nebyla nalezena.', { sceneId });
  const story = ownDraft(scene.storyId, {
    notAuthorized: 'Uživatel nemá oprávnění přidávat rozhodnutí k této scéně.',
    notEditable: 'K publikovanému příběhu nelze přidávat nová rozhodnutí.',
  });
  const id = action === 'create' ? submissionId('decision', sceneId, requestKey) : decisionId;
  const previous = scene.decisions.find((item) => item.id === id);
  if (action !== 'create' && !previous) fail(404, 'decisionNotFound', 'Rozhodnutí nebylo nalezeno.');
  if (action === 'update' && expectedUpdatedAt !== undefined && expectedUpdatedAt !== scene.updatedAt) {
    fail(409, 'decisionChanged', 'Rozhodnutí se mezitím změnilo. Vaše úpravy nebyly uloženy.', { sceneId, decisionId });
  }
  if (action === 'delete') {
    scene.decisions = scene.decisions.filter((item) => item.id !== id);
    deletedContentIds.add(id);
    scene.updatedAt = nextVersion(scene);
    story.updatedAt = nextVersion(story);
    audit({
      operation: 'decision/delete',
      entityType: 'decision',
      entityId: id,
      storyId: scene.storyId,
      detail: { sceneId, targetSceneId: previous.targetSceneId },
    });
    return { scene: clone(scene), uuAppErrorMap: {} };
  }
  if (scene.type === 'final') {
    fail(409, 'finalSceneDecisionForbidden', 'Z koncové scény nelze přidat rozhodnutí. Změňte typ scény na běžnou.', {
      sceneId,
      type: 'final',
    });
  }
  const target = scenes.get(targetSceneId);
  if (!target) fail(404, 'targetSceneNotFound', 'Cílová scéna nebyla nalezena.', { targetSceneId });
  if (target.storyId !== scene.storyId) {
    fail(400, 'targetSceneDifferentStory', 'Cílová scéna musí patřit do stejného příběhu.', { sceneId, targetSceneId });
  }
  if (sceneId === targetSceneId) {
    fail(400, 'targetSceneSameAsSource', 'Rozhodnutí musí vést do jiné scény příběhu.', { sceneId, targetSceneId });
  }
  const decision = { id, text: decisionText.trim(), targetSceneId };
  if (action === 'create' && previous) {
    checkReplay(previous, decision);
    return { scene: clone(scene), uuAppErrorMap: {} };
  }
  if (!previous && scene.decisions.length >= sceneLimits.maxDecisionsPerScene) {
    fail(409, 'decisionLimitExceeded', 'Scéna již obsahuje maximální počet rozhodnutí.', {
      sceneId,
      maxDecisionsPerScene: sceneLimits.maxDecisionsPerScene,
    });
  }
  if (previous) Object.assign(previous, decision);
  else scene.decisions.push(decision);
  scene.updatedAt = nextVersion(scene);
  story.updatedAt = nextVersion(story);
  audit({
    operation: 'decision/' + action,
    entityType: 'decision',
    entityId: decision.id,
    storyId: scene.storyId,
    detail: { sceneId, targetSceneId },
  });
  return { scene: clone(scene), uuAppErrorMap: {} };
}

// --- Discovery Service ---
const ratingStats = (storyId) => {
  const list = ratings.filter((rating) => rating.storyId === storyId);
  const sum = list.reduce((total, rating) => total + rating.stars, 0);
  return { averageRating: list.length ? Math.round((10 * sum) / list.length) / 10 : null, ratingCount: list.length };
};

export async function storySearch({ query = '', genre, pageIndex, pageSize } = {}, options) {
  await delay();
  user();
  if (typeof query !== 'string' || query.trim().length > 120) invalid({ fields: ['query'] });
  const needle = query.trim().toLocaleLowerCase('cs');
  if (genre && !text(genre, storyLimits.maxGenreLength)) invalid({ fields: ['genre'] });
  const published = [...stories.values()].filter((story) => story.state === 'published');
  const found = published
    .filter((story) => (!genre || story.genre === genre) && story.name.toLocaleLowerCase('cs').includes(needle))
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt) || b.id.localeCompare(a.id))
    .map(({ id, name, description, genre, state, publishedAt, authorName }) => ({
      id,
      name,
      description,
      genre,
      state,
      publishedAt,
      ...(authorName && { authorName }),
      ...ratingStats(id),
    }));
  return { ...page(found, { pageIndex, pageSize }), ...filterGenres(published, options?.includeGenres) };
}

export async function ratingCreate({ playthroughId, stars } = {}) {
  await delay();
  requireIds({ playthroughId });
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) invalid({ fields: ['stars'] });
  const run = playthroughs.get(playthroughId);
  if (!run) fail(404, 'playthroughNotFound', 'Hraní neexistuje.');
  if (run.playerId !== user().id) fail(403, 'userNotAuthorized', 'Uživatel nemá oprávnění hodnotit tento příběh.');
  if (run.state !== 'finished') fail(409, 'playthroughNotFinished', 'Příběh lze hodnotit až po jeho dokončení.');
  const story = stories.get(run.storyId);
  if (story?.state !== 'published')
    fail(409, 'storyNotPublished', 'Příběh už není dostupný.', { storyId: run.storyId });
  if (story.authorId === user().id) {
    fail(403, 'ownStoryRatingForbidden', 'Autor nemůže hodnotit vlastní příběh.', { storyId: run.storyId });
  }
  if (ratings.some((rating) => rating.storyId === run.storyId && rating.playerId === user().id)) {
    fail(409, 'ratingAlreadyExists', 'Hráč už tento příběh hodnotil.', { storyId: run.storyId });
  }
  const rating = { id: newId(), storyId: run.storyId, playerId: user().id, stars, createdAt: now() };
  ratings.push(rating);
  Object.assign(story, ratingStats(run.storyId));
  audit({
    operation: 'rating/create',
    entityType: 'rating',
    entityId: rating.id,
    storyId: run.storyId,
    detail: { stars },
  });
  const { id, storyId, createdAt } = rating;
  return { rating: { id, storyId, stars, createdAt }, ...ratingStats(storyId), uuAppErrorMap: {} };
}

export async function ratingGetStats(storyId) {
  await delay();
  requireIds({ storyId });
  user();
  if (stories.get(storyId)?.state !== 'published') fail(404, 'storyNotFound', 'Příběh nenalezen.');
  return { storyId, ...ratingStats(storyId), uuAppErrorMap: {} };
}

export async function ratingGetMine(storyId) {
  await delay();
  requireIds({ storyId });
  const playerId = user().id;
  const rating = ratings.find((item) => item.storyId === storyId && item.playerId === playerId);
  return { storyId, stars: rating?.stars ?? null, uuAppErrorMap: {} };
}

// --- Gameplay Service ---
export async function playthroughStart({ storyId, restart = false } = {}) {
  await delay();
  requireIds({ storyId });
  if (typeof restart !== 'boolean') invalid({ fields: ['restart'] });
  const player = user();
  const story = stories.get(storyId);
  if (!story) fail(404, 'storyNotFound', 'Příběh neexistuje.', { storyId });
  if (story.state !== 'published')
    fail(409, 'storyNotPublished', 'Příběh není dostupný pro hraní.', { storyId, state: story.state });
  const initial = storyScenes(storyId).find((scene) => scene.type === 'initial');
  if (!initial) fail(409, 'initialSceneNotFound', 'Příběh nelze spustit, protože nemá úvodní scénu.', { storyId });
  const existing = [...playthroughs.values()].find(
    (run) => run.storyId === storyId && run.playerId === player.id && run.state === 'inProgress',
  );
  if (existing && !restart)
    fail(409, 'playthroughInProgress', 'Hráč už má tento příběh rozehraný.', { playthroughId: existing.id });
  if (existing) Object.assign(existing, { state: 'abandoned', updatedAt: now() });
  const run = {
    id: newId(),
    storyId,
    storyName: story.name,
    playerId: player.id,
    state: 'inProgress',
    currentSceneId: initial.id,
    history: [],
    visitedSceneIds: [initial.id],
    startedAt: now(),
    updatedAt: now(),
    finishedAt: null,
  };
  playthroughs.set(run.id, run);
  audit({ operation: 'playthrough/start', entityType: 'playthrough', entityId: run.id, storyId, detail: { restart } });
  const { id, storyName, state, currentSceneId, startedAt } = run;
  return {
    playthrough: { id, storyId, storyName, state, currentSceneId, startedAt },
    currentScene: playable(initial),
    progress: progress(storyId),
    uuAppErrorMap: {},
  };
}

export async function playthroughChooseDecision({ playthroughId, decisionId } = {}) {
  await delay();
  requireIds({ playthroughId, decisionId });
  const run = ownPlaythrough(playthroughId);
  if (run.state !== 'inProgress') {
    fail(409, 'playthroughNotInProgress', 'V tomto hraní už nelze pokračovat.', { playthroughId, state: run.state });
  }
  const decision = scenes.get(run.currentSceneId)?.decisions.find((item) => item.id === decisionId);
  if (!decision) fail(404, 'decisionNotFound', 'Tato volba v aktuální scéně není dostupná.', { decisionId });
  const target = scenes.get(decision.targetSceneId);
  if (!target) fail(409, 'targetSceneNotFound', 'Cílová scéna nebyla nalezena.');
  run.history.push({ sceneId: run.currentSceneId, decisionId, at: now() });
  Object.assign(run, { currentSceneId: target.id, updatedAt: now() });
  if (!run.visitedSceneIds.includes(target.id)) run.visitedSceneIds.push(target.id);
  if (target.type === 'final') {
    Object.assign(run, { state: 'finished', finishedAt: now() });
    audit({
      operation: 'playthrough/finish',
      entityType: 'playthrough',
      entityId: run.id,
      storyId: run.storyId,
      detail: { finalSceneId: target.id, decisionCount: run.history.length },
    });
  }
  return {
    playthrough: playthroughDto(run),
    currentScene: playable(target),
    progress: progress(run.storyId),
    uuAppErrorMap: {},
  };
}

export async function playthroughGet(id) {
  await delay();
  requireIds({ id });
  const run = playthroughs.get(id);
  if (!run) fail(404, 'playthroughNotFound', 'Hraní neexistuje.', { id });
  if (run.playerId !== user().id)
    fail(403, 'userNotAuthorized', 'Uživatel nemá oprávnění pokračovat v tomto hraní.', { id });
  if (run.state === 'abandoned')
    fail(409, 'playthroughAbandoned', 'Hraní bylo ukončeno zahájením nového hraní.', { id });
  const scene = scenes.get(run.currentSceneId);
  if (!scene || stories.get(run.storyId)?.state !== 'published') {
    fail(404, 'storyUnavailable', 'Příběh nebo uložená scéna již nejsou dostupné.', {
      storyId: run.storyId,
      currentSceneId: run.currentSceneId,
    });
  }
  return {
    playthrough: { ...playthroughDto(run), history: clone(run.history) },
    currentScene: playable(scene),
    progress: progress(run.storyId),
    uuAppErrorMap: {},
  };
}

export async function playthroughList({ state = 'inProgress', pageIndex, pageSize = 50 } = {}) {
  await delay();
  if (!['inProgress', 'finished'].includes(state)) invalid({ fields: ['state'] });
  const player = user();
  const own = [...playthroughs.values()]
    .filter((run) => run.playerId === player.id && run.state === state)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((run) => ({
      id: run.id,
      storyId: run.storyId,
      storyName: run.storyName,
      state: run.state,
      currentSceneId: run.currentSceneId,
      currentSceneName: scenes.get(run.currentSceneId)?.name ?? null,
      updatedAt: run.updatedAt,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      progressPercent: progress(run.storyId).percent,
    }));
  return page(own, { pageIndex, pageSize });
}

// --- Audit Service ---
const AUDIT_ENTITY_TYPES = ['story', 'scene', 'decision', 'playthrough', 'rating', 'profile'];
const AUDIT_RESULTS = ['success', 'denied', 'error'];
const pageNumber = (value, min, max) =>
  value === undefined || (Number.isInteger(value) && value >= min && value <= max);

export async function auditList({ actorId, storyId, entityType, result, pageIndex = 0, pageSize = 20 } = {}) {
  await delay();
  // The gateway answers 403 before the dtoIn is checked (requireProfile).
  if (!user().profileList.includes('Authorities')) {
    fail(403, 'userNotAuthorized', 'Pro tuto akci nemáte oprávnění.', { requiredProfile: 'Authorities' });
  }
  const fields = [];
  if (actorId !== undefined && !text(actorId, 200)) fields.push('actorId');
  if (storyId !== undefined && !OBJECT_ID.test(String(storyId))) fields.push('storyId');
  if (entityType !== undefined && !AUDIT_ENTITY_TYPES.includes(entityType)) fields.push('entityType');
  if (result !== undefined && !AUDIT_RESULTS.includes(result)) fields.push('result');
  if (!pageNumber(pageIndex, 0, Number.MAX_SAFE_INTEGER)) fields.push('pageIndex');
  if (!pageNumber(pageSize, 1, 100)) fields.push('pageSize');
  if (fields.length) invalid({ fields });
  const found = auditLog
    .filter(
      (record) =>
        (!actorId || record.actorId === actorId.trim()) &&
        (!storyId || record.storyId === storyId.toLowerCase()) &&
        (!entityType || record.entityType === entityType) &&
        (!result || record.result === result),
    )
    .sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id));
  return page(clone(found), { pageIndex, pageSize });
}
