import { Alert, AlertTitle, Box, Button, Paper, Typography, alpha } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import QueryState from '../components/QueryState.jsx';
import { StarIcon } from '../components/icons.jsx';
import { useApi } from '../uve/ApiContext.jsx';
import { paths } from '../uve/paths.js';
import { formatLastPlayed } from './lastPlayed.js';
import { playthroughListKey } from './queries.js';

// One finished playthrough: story name, the final scene reached (currentSceneName), when it was finished, the ending (and rating) on the Play route
// and the story detail, from where the player can start the story again.
export function FinishedPlaythroughCard({ playthrough }) {
  const { id, storyId, storyName, currentSceneName, finishedAt, updatedAt } = playthrough;
  const finished = finishedAt ?? updatedAt;
  return (
    <Paper variant="outlined" component="article" aria-label={storyName ?? 'Dohraný příběh'}
      sx={{ p: 2, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'auto 1fr auto' }, gap: 2, alignItems: 'center' }}>
      <Box aria-hidden sx={{
        display: { xs: 'none', sm: 'grid' }, placeItems: 'center', width: 52, height: 52, borderRadius: 2,
        bgcolor: (theme) => alpha(theme.palette.success.main, 0.12), color: 'success.main',
      }}>
        <StarIcon />
      </Box>
      <Box sx={{ minWidth: 0 }}>
        <Typography sx={{ fontWeight: 700, fontSize: '1.1rem' }} noWrap>{storyName ?? 'Příběh bez názvu'}</Typography>
        {currentSceneName && (
          <Typography variant="body2" color="text.secondary" noWrap>Konec: {currentSceneName}</Typography>
        )}
        {finished && (
          <Typography variant="body2" color="text.secondary">Dohráno: {formatLastPlayed(finished)}</Typography>
        )}
      </Box>
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        <Button variant="outlined" component={Link} to={paths.play(id)}>Zobrazit konec</Button>
        <Button color="inherit" component={Link} to={paths.story(storyId)}>Detail příběhu</Button>
      </Box>
    </Paper>
  );
}

// "Dohrané příběhy" on My Playthroughs: the player's finished playthroughs (playthrough/list, state finished),
// newest first. From the ending the player can rate the story (RatingForm on the Play route).
export default function FinishedPlaythroughs() {
  const { api } = useApi();
  const list = useQuery({
    queryKey: [...playthroughListKey, 'finished'],
    queryFn: ({ signal }) => api.playthroughList({ state: 'finished', pageSize: 50 }, { signal }),
  });
  return (
    <QueryState query={list} loadingLabel="Načítám dohrané příběhy…" errorTitle="Dohrané příběhy se nepodařilo načíst">
      {({ itemList }) => (itemList.length === 0 ? (
        <Alert severity="info">
          <AlertTitle>Žádné dohrané příběhy</AlertTitle>
          Zatím jste žádný příběh nedohráli až do konce.
        </Alert>
      ) : (
        <Box sx={{ display: 'grid', gap: 1.5 }}>
          {itemList.map((item) => <FinishedPlaythroughCard key={item.id} playthrough={item} />)}
        </Box>
      ))}
    </QueryState>
  );
}
