import { Box, Button, Card, CardActionArea, CardActions, CardContent, Chip, Typography } from '@mui/material';
import { Link } from 'react-router-dom';
import { paths } from '../uve/paths.js';
import { BookIcon } from './icons.jsx';

const formatRating = (value) => value.toLocaleString('cs-CZ', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function Rating({ averageRating, ratingCount }) {
  if (!ratingCount || averageRating == null) {
    return <Typography variant="body2" color="text.secondary">Zatím bez hodnocení</Typography>;
  }
  return (
    <Typography variant="body2" color="text.secondary">
      <Box component="span" aria-hidden sx={{ color: 'secondary.main' }}>★ </Box>
      <Box component="strong" sx={{ color: 'text.primary' }}>{formatRating(averageRating)}</Box> ({ratingCount} hodnocení)
    </Typography>
  );
}

const stateLabel = { draft: 'Koncept', published: 'Publikovaný' };

/**
 * One story as a card (Application Model → Components: StoryCard, props story, variant).
 *   catalog: name, genre, description and rating; the card opens the story detail.
 *   mine:    name, genre, description and state, with a link to the story editor.
 */
export default function StoryCard({ story, variant = 'catalog' }) {
  const mine = variant === 'mine';
  const content = (
    <CardContent sx={{ display: 'grid', gap: 1 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <BookIcon sx={{ color: 'primary.main' }} aria-hidden />
        <Typography variant="h2" sx={{ fontSize: '1.15rem', fontWeight: 700 }}>{story.name}</Typography>
      </Box>
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        {story.genre && <Chip label={story.genre} />}
        {mine && <Chip label={stateLabel[story.state] ?? story.state} color={story.state === 'published' ? 'success' : 'default'} />}
      </Box>
      <Typography color="text.secondary" sx={{
        display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden',
      }}>
        {story.description || 'Příběh nemá popis.'}
      </Typography>
      {!mine && <Rating averageRating={story.averageRating} ratingCount={story.ratingCount} />}
    </CardContent>
  );

  return (
    <Card variant="outlined" component="li" sx={{ listStyle: 'none' }}>
      {mine ? (
        <>
          {content}
          <CardActions sx={{ px: 2, pb: 2 }}>
            <Button component={Link} to={paths.storyEditor(story.id)} variant="outlined" size="small">
              {story.state === 'draft' ? 'Upravit v editoru' : 'Otevřít v editoru'}
            </Button>
          </CardActions>
        </>
      ) : (
        <CardActionArea component={Link} to={paths.story(story.id)} sx={{ height: '100%', alignItems: 'stretch' }}>
          {content}
        </CardActionArea>
      )}
    </Card>
  );
}
