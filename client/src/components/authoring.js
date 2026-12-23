import { useRef } from 'react';
import { isUncertainWrite } from '../api/apiClient.js';
import { storyKey, storyListKey } from '../playthrough/queries.js';

// Reconcile an uncertain write without replacing the editor with a query error
// if the follow-up read also fails.
export async function refreshStory(api, queryClient, storyId) {
  const key = storyKey(storyId);
  try {
    const data = await api.storyGet(storyId);
    await queryClient.cancelQueries({ queryKey: key, exact: true });
    queryClient.setQueryData(key, data);
    return data;
  } catch {
    return null;
  }
}

// The gateway names invalid fields in three maps. Older mock responses use a list.
export function invalidFields(error, names) {
  if (error.code !== 'invalidDtoIn') return {};
  const { fields = [], missingKeyMap, invalidValueKeyMap, invalidTypeKeyMap } = error.details ?? {};
  const invalid = new Set([
    ...fields,
    ...Object.keys({ ...missingKeyMap, ...invalidTypeKeyMap, ...invalidValueKeyMap }),
  ]);
  return Object.fromEntries(names.filter((name) => invalid.has(name)).map((name) => [name, 'Hodnota není platná.']));
}

// A decision shares its scene's version. Only carry fields the author changed
// over to a newer version, even though the commands require complete input.
export async function updateDraft(api, { story, scene, decision }, input) {
  const storyId = scene ? scene.storyId : story.id;
  const original = decision ?? scene ?? story;
  const fields = Object.keys(input).filter((key) => original[key] !== input[key]);
  const changes = Object.fromEntries(fields.map((key) => [key, input[key]]));

  function write(current, updatedAt) {
    const options = { expectedUpdatedAt: updatedAt };
    if (decision) {
      const { id, text, targetSceneId } = current;
      return api.decisionUpdate({ sceneId: scene.id, decisionId: id, text, targetSceneId, ...changes }, options);
    }
    if (scene) {
      const { id, name, content, type } = current;
      return api.sceneUpdate({ id, name, content, type, ...changes }, options);
    }
    const { id, name, description, genre } = current;
    return api.storyUpdate({ id, name, description, genre, ...changes }, options);
  }

  async function save(current, updatedAt, canRetry) {
    try {
      return await write(current, updatedAt);
    } catch (error) {
      const stale = error.code === (decision ? 'decisionChanged' : scene ? 'sceneChanged' : 'storyChanged');
      if (!stale && !isUncertainWrite(error)) throw error;
      const fresh = await api.storyGet(storyId).catch(() => null);
      const base = scene ? fresh?.sceneList?.find((item) => item.id === scene.id) : fresh?.story;
      const latest = decision ? base?.decisions.find((item) => item.id === decision.id) : base;
      if (!latest) throw error;
      if (fields.every((key) => latest[key] === input[key])) return scene ? { scene: base } : { story: base };
      // A lost reply calls for a read only. Retry once after a definite rejection.
      const conflict = fields.some((key) => latest[key] !== original[key] && latest[key] !== input[key]);
      if (!stale || !canRetry || conflict || fresh.story.state !== 'draft') throw error;
      return save(latest, base.updatedAt, false);
    }
  }
  return save(original, (scene ?? story).updatedAt, true);
}

// Scene and decision commands return the saved scene. Use it straight away in the list,
// detail and graph, then refresh in case another editor window also changed the draft.
export async function savedScene(queryClient, scene) {
  const key = storyKey(scene.storyId);
  await queryClient.cancelQueries({ queryKey: key });
  queryClient.setQueryData(key, (current) => {
    if (!current?.sceneList) return current;
    const sceneList = [...current.sceneList];
    const index = sceneList.findIndex((item) => item.id === scene.id);
    if (index < 0) sceneList.push(scene);
    else sceneList[index] = scene;
    return { ...current, sceneList, story: { ...current.story, sceneCount: sceneList.length } };
  });
  queryClient.invalidateQueries({ queryKey: key });
  queryClient.invalidateQueries({ queryKey: storyListKey });
}

// A retry after a lost response must refer to the same submission. A change to the
// form or opening a new form starts a different submission, even for the same text.
export function useCreationKey() {
  const previous = useRef(null);
  return (input) => {
    const payload = JSON.stringify(input);
    if (previous.current?.payload !== payload) {
      const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
      const requestKey = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
      previous.current = { payload, requestKey };
    }
    return { requestKey: previous.current.requestKey };
  };
}
