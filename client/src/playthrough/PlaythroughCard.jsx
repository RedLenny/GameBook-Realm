import { Box, Button, Paper, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { BookIcon } from '../components/icons.jsx';
import { paths } from '../uve/paths.js';
import { formatLastPlayed } from './lastPlayed.js';
import PlaythroughProgress from './PlaythroughProgress.jsx';
import { playthroughKey } from './queries.js';

// One playthrough in "Moje rozehrané příběhy" (wireframe Continue Playthrough):
// story name, the scene where the player stopped, progress, last played and "Pokračovat".
// `playthrough` = an item of playthrough/list.
export default function PlaythroughCard({ playthrough, highlighted = false }) {
  const { id, storyName, currentSceneName, updatedAt, progressPercent } = playthrough;
  const queryClient = useQueryClient();
  // "Pokračovat" always loads the saved progress (BUC HDS 3–4), not a copy kept from earlier.
  const resume = () => queryClient.removeQueries({ queryKey: playthroughKey(id), exact: true });
  return (
    <Paper
      variant="outlined"
      component="article"
      aria-label={storyName ?? 'Rozehraný příběh'}
      sx={{
        p: 2,
        display: 'grid',
        gridTemplateColumns: { xs: '1fr', sm: 'auto 1fr auto' },
        gap: 2,
        alignItems: 'center',
        borderColor: highlighted ? 'primary.main' : 'divider',
        borderWidth: highlighted ? 2 : 1,
      }}
    >
      <Box
        aria-hidden
        sx={{
          display: { xs: 'none', sm: 'grid' },
          placeItems: 'center',
          width: 52,
          height: 52,
          borderRadius: 2,
          bgcolor: 'primary.light',
          color: 'primary.main',
        }}
      >
        <BookIcon />
      </Box>
      <Box sx={{ minWidth: 0 }}>
        <Typography sx={{ fontWeight: 700, fontSize: '1.1rem' }} noWrap>
          {storyName ?? 'Příběh bez názvu'}
        </Typography>
        {currentSceneName && (
          <Typography variant="body2" color="text.secondary" noWrap>
            Skončili jste ve scéně: {currentSceneName}
          </Typography>
        )}
        <PlaythroughProgress percent={progressPercent} sx={{ my: 0.75 }} />
        {updatedAt && (
          <Typography variant="body2" color="text.secondary">
            Naposledy hráno: {formatLastPlayed(updatedAt)}
          </Typography>
        )}
      </Box>
      <Button variant={highlighted ? 'contained' : 'outlined'} component={Link} to={paths.play(id)} onClick={resume}>
        Pokračovat
      </Button>
    </Paper>
  );
}
