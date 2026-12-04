// URL of every screen. Link with these helpers instead of writing paths by hand,
// so a route can be renamed in one place.
const id = (value) => encodeURIComponent(String(value));

export const paths = Object.freeze({
  home: '/',
  login: '/login',
  // Login that returns the user to `returnTo` (an address inside the app) afterwards.
  loginFor: (returnTo) => (returnTo && returnTo !== '/' ? `/login?returnTo=${encodeURIComponent(returnTo)}` : '/login'),
  storyLibrary: '/stories',
  story: (storyId) => `/stories/${id(storyId)}`,
  myStories: '/my/stories',
  myPlaythroughs: '/my/playthroughs',
  storyEditor: (storyId) => `/editor/${id(storyId)}`,
  play: (playthroughId) => `/play/${id(playthroughId)}`,
  auditLog: '/audit',
  // Development only, see routes/ComponentShowcase.jsx.
  showcase: '/ukazka',
});
