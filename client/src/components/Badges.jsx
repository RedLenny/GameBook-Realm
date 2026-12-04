import { Chip } from '@mui/material';

// Outlined badges for states and types, the same labels on every screen.
const SCENE_TYPES = {
  initial: { label: 'Úvodní', color: 'info' },
  regular: { label: 'Běžná', color: 'default' },
  final: { label: 'Koncová', color: 'success' },
};
const STORY_STATES = {
  draft: { label: 'Koncept', color: 'warning' },
  published: { label: 'Publikováno', color: 'success' },
};
const PLAYTHROUGH_STATES = {
  inProgress: { label: 'Rozehráno', color: 'info' },
  finished: { label: 'Dokončeno', color: 'success' },
  abandoned: { label: 'Opuštěno', color: 'default' },
};

export const sceneTypeLabel = (type) => SCENE_TYPES[type]?.label ?? type;
export const storyStateLabel = (state) => STORY_STATES[state]?.label ?? state;
export const playthroughStateLabel = (state) => PLAYTHROUGH_STATES[state]?.label ?? state;

const badge = (map) => function Badge({ value, ...props }) {
  const { label, color } = map[value] ?? { label: value, color: 'default' };
  return <Chip label={label} color={color} {...props} />;
};

export const SceneTypeBadge = badge(SCENE_TYPES);
export const StoryStateBadge = badge(STORY_STATES);
export const PlaythroughStateBadge = badge(PLAYTHROUGH_STATES);
