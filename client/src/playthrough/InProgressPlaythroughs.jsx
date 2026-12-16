import { Alert, AlertTitle, Button } from '@mui/material';
import { Link } from 'react-router-dom';
import { paths } from '../uve/paths.js';
import PlaythroughCard from './PlaythroughCard.jsx';
import PlaythroughList from './PlaythroughList.jsx';

// "Moje rozehrané příběhy" (BUC Continue Playthrough, HDS 1): the player's playthroughs in progress,
// newest first; the first one is highlighted. A1: no playthroughs → message and a link to the catalog.
export default function InProgressPlaythroughs() {
  return (
    <PlaythroughList
      state="inProgress"
      loadingLabel="Načítám rozehrané příběhy…"
      errorTitle="Rozehrané příběhy se nepodařilo načíst"
      empty={
        <Alert
          severity="info"
          action={
            <Button color="inherit" size="small" component={Link} to={paths.storyLibrary}>
              Do katalogu
            </Button>
          }
        >
          <AlertTitle>Žádné rozehrané příběhy</AlertTitle>
          Nemáte žádné rozehrané příběhy. Vyberte si příběh z katalogu a začněte hrát.
        </Alert>
      }
    >
      {(items, pageIndex) =>
        items.map((item, index) => (
          <PlaythroughCard key={item.id} playthrough={item} highlighted={pageIndex === 0 && index === 0} />
        ))
      }
    </PlaythroughList>
  );
}
