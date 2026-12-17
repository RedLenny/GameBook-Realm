import { useRef } from 'react';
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
