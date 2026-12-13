import { Alert, AlertTitle, Box, Button } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import QueryState from '../components/QueryState.jsx';
import { useApi } from '../uve/ApiContext.jsx';
import { paths } from '../uve/paths.js';
import PlaythroughCard from './PlaythroughCard.jsx';
import { playthroughListKey } from './queries.js';

// "Moje rozehrané příběhy" (BUC Continue Playthrough, HDS 1): the player's playthroughs in progress,
// newest first; the first one is highlighted. A1: no playthroughs → message and a link to the catalog.
export default function InProgressPlaythroughs() {
  const { api } = useApi();
  const list = useQuery({
    queryKey: [...playthroughListKey, 'inProgress'],
    queryFn: ({ signal }) => api.playthroughList({ state: 'inProgress', pageSize: 50 }, { signal }),
  });
  return (
    <QueryState query={list} loadingLabel="Načítám rozehrané příběhy…" errorTitle="Rozehrané příběhy se nepodařilo načíst">
      {({ itemList }) => (itemList.length === 0 ? (
        <Alert severity="info" action={<Button color="inherit" size="small" component={Link} to={paths.storyLibrary}>Do katalogu</Button>}>
          <AlertTitle>Žádné rozehrané příběhy</AlertTitle>
          Nemáte žádné rozehrané příběhy. Vyberte si příběh z katalogu a začněte hrát.
        </Alert>
      ) : (
        <Box sx={{ display: 'grid', gap: 1.5 }}>
          {itemList.map((item, index) => <PlaythroughCard key={item.id} playthrough={item} highlighted={index === 0} />)}
        </Box>
      ))}
    </QueryState>
  );
}
