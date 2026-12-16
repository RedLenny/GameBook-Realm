import { publicationPage, publicationPageSize } from '../../shared/publishedStories.js';

// Po uložení hlasu čekáme na potvrzení jen krátce. Zmeškanou aktualizaci
// zopakuje běžná synchronizace katalogu z uložených hodnocení.
export const updateStoryRating = (storyClient, data, requestId) =>
  storyClient.request('/internal/story/updateRating', {
    method: 'POST',
    body: data,
    requestId,
    timeoutMs: 2000,
  });

// Reconcile existing data and recover missed notifications. Walk both sorted
// ID sets in bounded pages. A failed or malformed Story response never counts
// as evidence that a published story was deleted.
export async function syncPublishedIndex(index, storyClient) {
  let after = '';
  while (true) {
    const local = await index.activeIdsAfter(after, publicationPageSize);
    const path = '/internal/story/publishedPage' + (after ? '?after=' + after : '');
    const { itemList } = publicationPage.parse(await storyClient.request(path));
    const remote = new Map();
    let previous = after;
    for (const story of itemList) {
      if (story.id <= previous) throw new Error('Unordered Story catalogue page');
      remote.set(story.id, story);
      previous = story.id;
    }
    const ids = [...new Set([...local, ...remote.keys()])].sort().slice(0, publicationPageSize);
    if (!ids.length) return;
    const ratings = await index.getStatsForStories(ids.filter((id) => remote.has(id)));
    await Promise.all(
      ids.map(async (id) => {
        const story = remote.get(id);
        if (!story) return index.remove(id);
        const stats = ratings.get(id);
        if (!stats?.ratingCount) return index.put(story);
        await index.put({ ...story, ...stats });
        if ((story.ratingCount ?? 0) < stats.ratingCount) {
          await updateStoryRating(storyClient, { storyId: id, ...stats });
        }
      }),
    );
    after = ids.at(-1);
  }
}

export function startIndexSync(index, storyClient) {
  let stopped = false;
  let timer;
  async function run() {
    let delay = 60000;
    try {
      await syncPublishedIndex(index, storyClient);
    } catch (error) {
      delay = 5000;
      console.warn('[discovery] Catalogue sync will retry:', error.code || error.name);
    } finally {
      if (!stopped) timer = setTimeout(run, delay).unref();
    }
  }
  void run();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
