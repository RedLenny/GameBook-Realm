// TanStack Query keys of the playthrough screens, so one screen can hand data to the next.
export const storyKey = (storyId) => ['story', storyId];
export const storyListKey = ['stories'];
export const ratingStatsKey = (storyId) => ['ratingStats', storyId];
export const storyVoteKey = (userId, storyId) => ['storyVote', userId, storyId];
export const storySearchListKey = ['storySearch'];
// Holds the dtoOut of playthrough/start, chooseDecision or get: { playthrough, currentScene, progress }.
export const playthroughKey = (playthroughId) => ['playthrough', playthroughId];
// Every list of the player's playthroughs (My playthroughs) starts with this key.
export const playthroughListKey = ['playthroughs'];
