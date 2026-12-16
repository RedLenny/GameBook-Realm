import { Box, Button, Card, CardActionArea, CardActions, CardContent, Chip, Typography } from '@mui/material';
import { Link, useNavigate } from 'react-router-dom';
import InProgressDialog from '../playthrough/InProgressDialog.jsx';
import PlaythroughError from '../playthrough/PlaythroughError.jsx';
import { START_ERRORS } from '../playthrough/messages.js';
import { useStartPlaythrough } from '../playthrough/useStartPlaythrough.js';
import { paths } from '../uve/paths.js';
import { BookIcon, PlayIcon } from './icons.jsx';

const formatRating = (value) => value.toLocaleString('cs-CZ', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function StoryRating({ averageRating, ratingCount }) {
  if (!ratingCount || averageRating == null) {
    return (
      <Typography variant="body2" color="text.secondary">
        Zatím bez hodnocení
      </Typography>
    );
  }
  return (
    <Typography variant="body2" color="text.secondary">
      <Box component="span" aria-hidden sx={{ color: 'secondary.main' }}>
        ★{' '}
      </Box>
      <Box component="strong" sx={{ color: 'text.primary' }}>
        {formatRating(averageRating)}
      </Box>{' '}
      ({ratingCount} hodnocení)
    </Typography>
  );
}

// A card keeps its detail link. Starting directly uses the same restart dialog as the detail.
function StartButton({ story }) {
  const navigate = useNavigate();
  const play = useStartPlaythrough(story.id, { openPlay: true });
  return (
    <CardActions sx={{ px: 2, pb: 2, flexWrap: 'wrap', gap: 1 }}>
      <Button
        size="small"
        variant="outlined"
        startIcon={<PlayIcon />}
        disabled={play.starting || Boolean(play.started)}
        onClick={play.start}
        aria-label={`Začít hrát „${story.name}“`}
      >
        Začít hrát
      </Button>
      {play.startError && <PlaythroughError error={play.startError} messages={START_ERRORS} onRetry={play.start} />}
      {play.inProgressId !== undefined && (
        <InProgressDialog
          open
          storyName={story.name}
          restarting={play.starting}
          onClose={play.closeInProgress}
          onRestart={play.restart}
          onContinue={() => navigate(play.inProgressId ? paths.play(play.inProgressId) : paths.myPlaythroughs)}
        />
      )}
    </CardActions>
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
    <CardContent sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 1 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <BookIcon sx={{ color: 'primary.main' }} aria-hidden />
        <Typography
          variant="h2"
          title={story.name}
          sx={{
            fontSize: '1.15rem',
            fontWeight: 700,
            display: '-webkit-box',
            WebkitLineClamp: 3,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}
        >
          {story.name}
        </Typography>
      </Box>
      {!mine && story.authorName && (
        <Typography variant="body2" color="text.secondary">
          Autor: {story.authorName}
        </Typography>
      )}
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        {story.genre && <Chip label={story.genre} />}
        {mine && (
          <Chip
            label={stateLabel[story.state] ?? story.state}
            color={story.state === 'published' ? 'success' : 'default'}
          />
        )}
      </Box>
      <Typography
        color="text.secondary"
        sx={{
          display: '-webkit-box',
          WebkitLineClamp: 3,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
        }}
      >
        {story.description || 'Příběh nemá popis.'}
      </Typography>
      {!mine && <StoryRating averageRating={story.averageRating} ratingCount={story.ratingCount} />}
    </CardContent>
  );

  return (
    <Card
      variant="outlined"
      component="li"
      sx={{ listStyle: 'none', minWidth: 0, display: 'flex', flexDirection: 'column' }}
    >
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
        <>
          <CardActionArea component={Link} to={paths.story(story.id)} sx={{ flex: 1, alignItems: 'stretch' }}>
            {content}
          </CardActionArea>
          {story.state === 'published' && <StartButton story={story} />}
        </>
      )}
    </Card>
  );
}
