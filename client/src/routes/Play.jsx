import { useState } from 'react';
import { Alert, AlertTitle, Box, Button } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import Loading from '../components/Loading.jsx';
import PageHeader from '../components/PageHeader.jsx';
import { ExitIcon } from '../components/icons.jsx';
import PlaythroughError from '../playthrough/PlaythroughError.jsx';
import Progress from '../playthrough/Progress.jsx';
import RatingForm from '../playthrough/RatingForm.jsx';
import SceneCard from '../playthrough/SceneCard.jsx';
import { CHOOSE_ERRORS, CONTINUE_ERRORS, isStaleChoice } from '../playthrough/messages.js';
import { playthroughKey, playthroughListKey } from '../playthrough/queries.js';
import { useApi } from '../uve/ApiContext.jsx';
import { useBreadcrumbSlot } from '../uve/Breadcrumbs.jsx';
import { paths } from '../uve/paths.js';

// Play route (/play/:playthroughId): the current scene of a playthrough and its decisions.
// The dtoOut of playthrough/start or chooseDecision is already cached under playthroughKey (Start Playthrough),
// so the first scene shows at once; playthrough/get only refreshes it (or loads it after a reload / from My playthroughs).
// Choosing a decision saves it (chooseDecision) and shows the next scene; in a final scene the story ends.
// Continue Playthrough (BUC): opened from My playthroughs it says "Pokračujete od naposledy uloženého postupu.",
// "Uložit a odejít" goes back to the list (every decision is already saved) and a decision that was not saved
// (A6) can be sent again while the last saved scene stays.
export default function Play() {
  const { playthroughId } = useParams();
  const { api } = useApi();
  const queryClient = useQueryClient();
  const key = playthroughKey(playthroughId);
  // Resumed = not handed over by the start or a previous decision, so loaded from the saved progress.
  const [resumed, setResumed] = useState(() => !queryClient.getQueryData(key));
  const [changed, setChanged] = useState(false);
  const playthrough = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.playthroughGet(playthroughId, { signal }),
  });
  useBreadcrumbSlot('story', playthrough.data?.playthrough.storyName);

  const choose = useMutation({
    mutationFn: (decision) => api.playthroughChooseDecision({ playthroughId, decisionId: decision.id }),
    onMutate: () => setChanged(false),
    onSuccess: async (data) => {
      // A refresh started when the cached scene opened may still carry the previous scene.
      await queryClient.cancelQueries({ queryKey: key });
      setResumed(false);
      queryClient.setQueryData(key, data);
      queryClient.invalidateQueries({ queryKey: playthroughListKey });
      globalThis.scrollTo?.({ top: 0, behavior: 'smooth' });
    },
    onError: (error) => {
      // The playthrough changed elsewhere (another tab): load its current state.
      if (isStaleChoice(error)) {
        setChanged(error.code === 'playthroughChanged');
        playthrough.refetch();
      }
    },
  });

  if (playthrough.isPending) {
    return (
      <ReadingColumn>
        <PageHeader title="Hraní příběhu" />
        <Loading label="Načítám hraní…" />
      </ReadingColumn>
    );
  }
  if (playthrough.isError) {
    return (
      <ReadingColumn>
        <PageHeader title="Hraní příběhu" />
        <PlaythroughError
          error={playthrough.error}
          messages={CONTINUE_ERRORS}
          onRetry={() => playthrough.refetch()}
          actions={
            <>
              <Button size="small" color="inherit" component={Link} to={paths.myPlaythroughs}>
                Moje hraní
              </Button>
              <Button size="small" color="inherit" component={Link} to={paths.storyLibrary}>
                Katalog příběhů
              </Button>
            </>
          }
        />
      </ReadingColumn>
    );
  }

  const { playthrough: run, currentScene, progress } = playthrough.data;
  const finished = run.state === 'finished' || currentScene.type === 'final';
  // A playthrough changed elsewhere is loaded again above, so its error is not shown.
  const chooseError = isStaleChoice(choose.error) ? null : choose.error;

  return (
    <ReadingColumn>
      <PageHeader
        title={run.storyName ?? 'Hraní příběhu'}
        meta={finished ? 'Dokončeno' : 'Rozehráno'}
        actions={
          !finished && (
            <Button
              variant="outlined"
              color="inherit"
              startIcon={<ExitIcon />}
              component={Link}
              to={paths.myPlaythroughs}
              disabled={choose.isPending}
            >
              Uložit a odejít
            </Button>
          )
        }
      />
      {progress && <Progress progress={progress} />}
      {resumed && !finished && (
        <Alert severity="info" sx={{ mb: 2 }}>
          Pokračujete od naposledy uloženého postupu.
        </Alert>
      )}
      {changed && (
        <Alert severity="info" sx={{ mb: 2 }}>
          {CHOOSE_ERRORS.playthroughChanged.text}
        </Alert>
      )}
      <SceneCard
        scene={currentScene}
        onChoose={(decision) => choose.mutate(decision)}
        choosingId={choose.isPending ? choose.variables?.id : null}
        disabled={finished}
      >
        {chooseError && (
          <PlaythroughError
            error={chooseError}
            messages={CHOOSE_ERRORS}
            onRetry={() => choose.mutate(choose.variables)}
          />
        )}
        {finished && <Ending storyId={run.storyId} />}
        {run.state === 'finished' && <RatingForm key={run.id} playthroughId={run.id} storyId={run.storyId} />}
      </SceneCard>
    </ReadingColumn>
  );
}

// Scene text is read line by line, so on wide screens the page keeps a comfortable line length.
function ReadingColumn({ children }) {
  return <Box sx={{ maxWidth: 880, mx: 'auto' }}>{children}</Box>;
}

function Ending({ storyId }) {
  return (
    <Alert severity="success">
      <AlertTitle>Konec příběhu</AlertTitle>
      Dohráli jste příběh. Můžete si zahrát jiný, nebo tento znovu od začátku s jinými rozhodnutími.
      <Box sx={{ display: 'flex', gap: 1, mt: 1.5, flexWrap: 'wrap' }}>
        <Button size="small" variant="outlined" color="inherit" component={Link} to={paths.story(storyId)}>
          Hrát znovu
        </Button>
        <Button size="small" variant="outlined" color="inherit" component={Link} to={paths.storyLibrary}>
          Katalog příběhů
        </Button>
      </Box>
    </Alert>
  );
}
