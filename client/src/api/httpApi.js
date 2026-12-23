import { API_URL } from '../config.js';
import { ApiError, apiRequest } from './apiClient.js';

// Backend commands, one function per command (Application Model → Command List).
// Every function returns the command's dtoOut and throws ApiError on failure.
// The last argument { signal } is optional (e.g. for TanStack Query).
// mockApi.js exports the same functions and throws the same errors.

// Each tab remembers the user whose data it is displaying. The gateway still authenticates the cookie.
let expectedUser;
const get = (path, query, { signal } = {}) => apiRequest(path, { query, signal, expectedUser });
const post = (path, body, { signal } = {}) => apiRequest(path, { method: 'POST', body, signal, expectedUser });

// --- Template items (development only) ---
export const listItems = () => apiRequest('/items');
export const createItem = (name) => apiRequest('/items', { method: 'POST', body: { name } });
export const deleteItem = (id) => apiRequest(`/items/${id}`, { method: 'DELETE' });

// --- Authentication ---
// Google login is a full page redirect, not a fetch: window.location.assign(loginUrl()).
export const loginUrl = () => `${API_URL}/api/auth/google`;

// Only available on the isolated local gateway started by npm run dev without a key.
export async function loginDemo(account) {
  const result = await apiRequest('/auth/demo', { method: 'POST', body: { account } });
  expectedUser = undefined;
  return result;
}

// Signed-in user { id, name, email, picture, profileList, sessionExpiresAt }, or null when not signed in.
export async function getMe(options = {}) {
  try {
    const user = await apiRequest('/auth/me', { signal: options.signal, expectedUser, notifyOn401: false });
    expectedUser = user.id;
    return user;
  } catch (error) {
    if (error.status === 401 && error.code !== 'SESSION_CHANGED') return null;
    throw error;
  }
}
export async function logout(options) {
  const result = await post('/auth/logout', undefined, options);
  expectedUser = undefined;
  return result;
}

// --- Story Service (/api/stories) ---
export const storyCreate = ({ name, description, genre }, options) =>
  post('/stories/story/create', { name, description, genre, requestKey: options?.requestKey }, options);
export const storyUpdate = ({ id, name, description, genre }, options) =>
  post(
    '/stories/story/update',
    { id, name, description, genre, expectedUpdatedAt: options?.expectedUpdatedAt },
    options,
  );
export async function storyGet(id, options) {
  const { nextSceneOffset, ...result } = await get('/stories/story/get', { id }, options);
  if (nextSceneOffset == null) return result;
  // Do not display a partial graph if another tab changed the list while it was loading.
  let offset = nextSceneOffset;
  const changed = () =>
    new ApiError({
      status: 409,
      code: 'storyChanged',
      message: 'Seznam scén se změnil. Načtěte příběh znovu.',
    });
  while (offset != null) {
    if (
      !Number.isSafeInteger(offset) ||
      offset <= 0 ||
      offset >= result.story.sceneCount ||
      offset !== result.sceneList?.length
    )
      throw changed();
    const page = await get('/stories/story/get', { id, sceneOffset: offset }, options);
    if (
      !page.sceneList?.length ||
      page.story?.id !== result.story.id ||
      page.story.sceneCount !== result.story.sceneCount ||
      page.story.updatedAt !== result.story.updatedAt ||
      page.story.state !== result.story.state ||
      offset + page.sceneList.length > result.story.sceneCount
    )
      throw changed();
    result.sceneList.push(...page.sceneList);
    offset = page.nextSceneOffset;
  }
  if (
    result.sceneList.length !== result.story.sceneCount ||
    new Set(result.sceneList.map((scene) => scene.id)).size !== result.story.sceneCount
  )
    throw changed();
  return result;
}
export const storyList = ({ state, name, genre, sort, pageIndex, pageSize } = {}, options) =>
  get(
    '/stories/story/list',
    { state, name, genre, sort, pageIndex, pageSize, includeGenres: options?.includeGenres },
    options,
  );
export const storyDeleteDraft = (id, options) => post('/stories/story/deleteDraft', { id }, options);
export const storyDelete = (id, options) => post('/stories/story/delete', { id }, options);
export const storyPublish = (storyId, options) => post('/stories/story/publish', { storyId }, options);
export const sceneCreate = ({ storyId, name, content, type }, options) =>
  post('/stories/scene/create', { storyId, name, content, type, requestKey: options?.requestKey }, options);
export const sceneUpdate = ({ id, name, content, type }, options) =>
  post('/stories/scene/update', { id, name, content, type, expectedUpdatedAt: options?.expectedUpdatedAt }, options);
export const sceneDelete = ({ id }, options) => post('/stories/scene/delete', { id }, options);
export const decisionCreate = ({ sceneId, text, targetSceneId }, options) =>
  post('/stories/decision/create', { sceneId, text, targetSceneId, requestKey: options?.requestKey }, options);
export const decisionUpdate = ({ sceneId, decisionId, text, targetSceneId }, options) =>
  post(
    '/stories/decision/update',
    { sceneId, decisionId, text, targetSceneId, expectedUpdatedAt: options?.expectedUpdatedAt },
    options,
  );
export const decisionDelete = ({ sceneId, decisionId }, options) =>
  post('/stories/decision/delete', { sceneId, decisionId }, options);

// --- Discovery Service (/api/discovery) ---
export const storySearch = ({ query, genre, pageIndex, pageSize } = {}, options) =>
  get('/discovery/story/search', { query, genre, pageIndex, pageSize, includeGenres: options?.includeGenres }, options);
export const ratingCreate = ({ playthroughId, stars }, options) =>
  post('/discovery/rating/create', { playthroughId, stars }, options);
export const ratingGetStats = (storyId, options) => get('/discovery/rating/getStats', { storyId }, options);
export const ratingGetMine = (storyId, options) => get('/discovery/rating/getMine', { storyId }, options);

// --- Gameplay Service (/api/playthroughs) ---
export const playthroughStart = ({ storyId, restart = false }, options) =>
  post('/playthroughs/start', { storyId, restart }, options);
export const playthroughChooseDecision = ({ playthroughId, decisionId }, options) =>
  post('/playthroughs/chooseDecision', { playthroughId, decisionId }, options);
export const playthroughGet = (id, options) => get('/playthroughs/get', { id }, options);
export const playthroughList = ({ state, pageIndex, pageSize } = {}, options) =>
  get('/playthroughs/list', { state, pageIndex, pageSize }, options);

// --- Audit Service (/api/audit), Authorities only ---
// Newest first. Filter (all optional): actorId, storyId, entityType, result. pageSize default 20, max 100.
export const auditList = ({ actorId, storyId, entityType, result, pageIndex, pageSize } = {}, options) =>
  get('/audit/audit/list', { actorId, storyId, entityType, result, pageIndex, pageSize }, options);
