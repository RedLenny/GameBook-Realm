import { Alert, AlertTitle, Box, Button, LinearProgress, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import Loading from '../components/Loading.jsx';
import PageHeader from '../components/PageHeader.jsx';
import { isApiError } from '../api/apiClient.js';
import PlaythroughError from '../playthrough/PlaythroughError.jsx';
import SceneCard from '../playthrough/SceneCard.jsx';
import { CHOOSE_ERRORS, CONTINUE_ERRORS } from '../playthrough/messages.js';
import { playthroughKey, playthroughListKey } from '../playthrough/queries.js';
import { useApi } from '../uve/ApiContext.jsx';
import { useBreadcrumbSlot } from '../uve/Breadcrumbs.jsx';
import { paths } from '../uve/paths.js';

// Play route (/play/:playthroughId): the current scene of a playthrough and its decisions.
// The dtoOut of playthrough/start or chooseDecision is already cached under playthroughKey (Start Playthrough),
// so the first scene shows at once; playthrough/get only refreshes it (or loads it after a reload / from My playthroughs).
// Choosing a decision saves it (chooseDecision) and shows the next scene; in a final scene the story ends.
export default function Play() {
  const { playthroughId } = useParams();
  const { api } = useApi();
  const queryClient = useQueryClient();
  const key = playthroughKey(playthroughId);
  const playthrough = useQuery({ queryKey: key, queryFn: ({ signal }) => api.playthroughGet(playthroughId, { signal }) });
  useBreadcrumbSlot('story', playthrough.data?.playthrough.storyName);

  const choose = useMutation({
    mutationFn: (decision) => api.playthroughChooseDecision({ playthroughId, decisionId: decision.id }),
    onSuccess: (data) => {
      queryClient.setQueryData(key, data);
      queryClient.invalidateQueries({ queryKey: playthroughListKey });
      globalThis.scrollTo?.({ top: 0, behavior: 'smooth' });
    },
    onError: (error) => {
      // The playthrough changed elsewhere (another tab): load its current state.
      if (isApiError(error) && ['playthroughChanged', 'decisionNotFound', 'playthroughNotInProgress'].includes(error.code)) {
        playthrough.refetch();
      }
    },
  });

  if (playthrough.isPending) {
    return (
      <>
        <PageHeader title="Hraní příběhu" />
        <Loading label="Načítám hraní…" />
      </>
    );
  }
  if (playthrough.isError) {
    return (
      <>
        <PageHeader title="Hraní příběhu" />
        <PlaythroughError error={playthrough.error} messages={CONTINUE_ERRORS} onRetry={() => playthrough.refetch()}
          actions={(
            <>
              <Button size="small" color="inherit" component={Link} to={paths.myPlaythroughs}>Moje hraní</Button>
              <Button size="small" color="inherit" component={Link} to={paths.storyLibrary}>Katalog příběhů</Button>
            </>
          )} />
      </>
    );
  }

  const { playthrough: run, currentScene, progress } = playthrough.data;
  const finished = run.state === 'finished' || currentScene.type === 'final';

  return (
    <>
      <PageHeader title={run.storyName ?? 'Hraní příběhu'} meta={finished ? 'Dokončeno' : 'Rozehráno'} />
      {progress && <Progress progress={progress} />}
      <SceneCard
        scene={currentScene}
        onChoose={(decision) => choose.mutate(decision)}
        choosingId={choose.isPending ? choose.variables?.id : null}
        disabled={finished}
      >
        {choose.error && <PlaythroughError error={choose.error} messages={CHOOSE_ERRORS} />}
        {finished && <Ending storyId={run.storyId} />}
      </SceneCard>
    </>
  );
}

function Progress({ progress }) {
  return (
    <Box sx={{ mb: 3 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>
        <Typography variant="body2" color="text.secondary">
          Navštíveno scén: {progress.visitedSceneCount} z {progress.totalSceneCount}
        </Typography>
        <Typography variant="body2" color="text.secondary">{progress.percent} %</Typography>
      </Box>
      <LinearProgress variant="determinate" value={progress.percent} aria-label="Postup příběhem" sx={{ height: 8, borderRadius: 4 }} />
    </Box>
  );
}

// End of the story. Rate Story (FE components) goes here.
function Ending({ storyId }) {
  return (
    <Alert severity="success">
      <AlertTitle>Konec příběhu</AlertTitle>
      Dohráli jste příběh. Můžete si zahrát jiný, nebo tento znovu od začátku s jinými rozhodnutími.
      <Box sx={{ display: 'flex', gap: 1, mt: 1.5, flexWrap: 'wrap' }}>
        <Button size="small" variant="outlined" color="inherit" component={Link} to={paths.story(storyId)}>Hrát znovu</Button>
        <Button size="small" variant="outlined" color="inherit" component={Link} to={paths.storyLibrary}>Katalog příběhů</Button>
      </Box>
    </Alert>
  );
}
