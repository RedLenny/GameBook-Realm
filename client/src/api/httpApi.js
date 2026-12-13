import { API_URL } from '../config.js';
import { apiRequest } from './apiClient.js';

// Backend commands, one function per command (Application Model → Command List).
// Every function returns the command's dtoOut and throws ApiError on failure.
// The last argument { signal } is optional (e.g. for TanStack Query).
// mockApi.js exports the same functions and throws the same errors.

const get = (path, query, { signal } = {}) => apiRequest(path, { query, signal });
const post = (path, body, { signal } = {}) => apiRequest(path, { method: 'POST', body, signal });

// --- Template items (used by the current App.jsx, will be removed with the UVE layout) ---
export const listItems = () => apiRequest('/items');
export const createItem = (name) => apiRequest('/items', { method: 'POST', body: { name } });
export const deleteItem = (id) => apiRequest(`/items/${id}`, { method: 'DELETE' });

// --- Authentication ---
// Google login is a full page redirect, not a fetch: window.location.assign(loginUrl()).
export const loginUrl = () => `${API_URL}/api/auth/google`;

// Signed-in user { id, name, email, picture, profileList, sessionExpiresAt }, or null when not signed in.
export async function getMe(options = {}) {
  try {
    return await apiRequest('/auth/me', { signal: options.signal, notifyOn401: false });
  } catch (error) {
    if (error.status === 401) return null;
    throw error;
  }
}
export const logout = (options) => post('/auth/logout', undefined, options);

// --- Story Service (/api/stories) ---
export const storyCreate = ({ name, description, genre }, options) =>
  post('/stories/story/create', { name, description, genre }, options);
export const storyGet = (id, options) => get('/stories/story/get', { id }, options);
export const storyList = ({ state, pageIndex, pageSize } = {}, options) =>
  get('/stories/story/list', { state, pageIndex, pageSize }, options);
export const storyPublish = (storyId, options) => post('/stories/story/publish', { storyId }, options);
export const sceneCreate = ({ storyId, name, content, type }, options) =>
  post('/stories/scene/create', { storyId, name, content, type }, options);
// Backend in feature/edit-scene-search-stories.
export const sceneUpdate = ({ id, name, content, type }, options) =>
  post('/stories/scene/update', { id, name, content, type }, options);
// removeIncomingDecisions: true also removes the decisions that lead to the scene (after the user confirms
// the sceneHasIncomingDecisions error); the dtoOut then carries the warning incomingDecisionsRemoved.
export const sceneDelete = ({ id, removeIncomingDecisions = false }, options) =>
  post('/stories/scene/delete', { id, removeIncomingDecisions }, options);
export const decisionCreate = ({ sceneId, text, targetSceneId }, options) =>
  post('/stories/decision/create', { sceneId, text, targetSceneId }, options);

// --- Discovery Service (/api/discovery) ---
// Backend in feature/edit-scene-search-stories.
export const storySearch = ({ query, pageIndex, pageSize } = {}, options) =>
  get('/discovery/story/search', { query, pageIndex, pageSize }, options);
export const ratingCreate = ({ playthroughId, stars }, options) =>
  post('/discovery/rating/create', { playthroughId, stars }, options);
export const ratingGetStats = (storyId, options) => get('/discovery/rating/getStats', { storyId }, options);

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
