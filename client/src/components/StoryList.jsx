import { Box, Typography } from '@mui/material';
import StoryCard from './StoryCard.jsx';

/**
 * List of story cards (Application Model → Components: StoryList, props storyList, variant).
 * The screen loads the stories (story/search or story/list) and passes the list; an empty list shows `emptyText`.
 */
export default function StoryList({ storyList, variant = 'catalog', emptyText = 'Zatím tu není žádný příběh.' }) {
  if (!storyList.length)
    return (
      <Typography color="text.secondary" role="status">
        {emptyText}
      </Typography>
    );
  return (
    <Box
      component="ul"
      sx={{
        p: 0,
        m: 0,
        display: 'grid',
        gap: 2,
        gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(3, 1fr)' },
      }}
    >
      {storyList.map((story) => (
        <StoryCard key={story.id} story={story} variant={variant} />
      ))}
    </Box>
  );
}
