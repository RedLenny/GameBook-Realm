// Same limits as server/src/services/story/limits.js for the editor and mock API.
export const storyLimits = Object.freeze({ maxNameLength: 100, maxDescriptionLength: 1000, maxGenreLength: 50 });
export const sceneLimits = Object.freeze({
  maxNameLength: 120,
  maxContentLength: 10000,
  maxDecisionTextLength: 255,
  maxDecisionsPerScene: 20,
});
