import { useState } from 'react';
import { Alert, AlertTitle, Box, Button, Paper, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { isApiError } from '../api/apiClient.js';
import Loading from '../components/Loading.jsx';
import { ExitIcon } from '../components/icons.jsx';
import { useApi } from '../uve/ApiContext.jsx';
import { useBreadcrumbSlot } from '../uve/Breadcrumbs.jsx';
import { paths } from '../uve/paths.js';
import { CHOOSE_ERRORS, CONTINUE_ERRORS } from './messages.js';
import PlaythroughError from './PlaythroughError.jsx';
import PlaythroughProgress from './PlaythroughProgress.jsx';
import { playthroughKey, playthroughListKey } from './queries.js';
import { DecisionList } from './SceneCard.jsx';

/**
 * Playthrough screen (BUC Continue Playthrough, wireframe right panel): the current scene of a playthrough,
 * its decisions and "Uložit a odejít". Progress is saved by every decision (chooseDecision), so leaving
 * only goes back to the list. Opened from the list it says "Pokračujete od naposledy uloženého postupu."
 * After Start Playthrough the data is already in the cache (playthroughKey) and is not loaded again.
 * `end` = what to show under a finished story (e.g. Rate Story).
 */
export default function PlaythroughView({ playthroughId, end }) {
  const { api } = useApi();
  const queryClient = useQueryClient();
  const key = playthroughKey(playthroughId);
  // Resumed = not handed over by the start or a previous decision, so loaded from the saved progress.
  const [resumed, setResumed] = useState(() => !queryClient.getQueryData(key));
  const [changed, setChanged] = useState(false);
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.playthroughGet(playthroughId, { signal }),
    staleTime: Infinity,
    retry: false,
  });
  useBreadcrumbSlot('story', query.data?.playthrough.storyName);

  const choose = useMutation({
    mutationFn: (decision) => api.playthroughChooseDecision({ playthroughId, decisionId: decision.id }),
    onMutate: () => setChanged(false),
    onSuccess: (data) => {
      queryClient.setQueryData(key, (previous) => ({ ...data, playthrough: { ...previous?.playthrough, ...data.playthrough } }));
      queryClient.invalidateQueries({ queryKey: playthroughListKey });
      setResumed(false);
    },
    onError: (error) => {
      // Played in another window meanwhile: show the saved state instead of the stale scene.
      if (isApiError(error) && ['playthroughChanged', 'playthroughNotInProgress'].includes(error.code)) {
        setChanged(error.code === 'playthroughChanged');
        query.refetch();
      }
    },
  });

  const back = (
    <Button size="small" color="inherit" component={Link} to={paths.myPlaythroughs}>Zpět na moje hraní</Button>
  );
  if (query.isPending) return <Loading label="Načítám uložený postup…" />;
  if (query.isError) {
    return <PlaythroughError error={query.error} messages={CONTINUE_ERRORS} onRetry={() => query.refetch()} actions={back} />;
  }

  const { playthrough, currentScene: scene, progress } = query.data;
  const decisions = scene.decisionList ?? [];
  const finished = playthrough.state === 'finished' || decisions.length === 0;
  const showChooseError = choose.error && !(isApiError(choose.error) && choose.error.code === 'playthroughNotInProgress');

  return (
    <Box component="section" aria-label="Hraní příběhu" sx={{ maxWidth: 820 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 2, flexWrap: 'wrap', mb: 2 }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="overline" color="text.secondary" sx={{ letterSpacing: 1.2 }}>{playthrough.storyName}</Typography>
          <Typography variant="h1">{scene.name}</Typography>
        </Box>
        {!finished && (
          <Button variant="outlined" color="inherit" startIcon={<ExitIcon />} component={Link} to={paths.myPlaythroughs}
            disabled={choose.isPending}>
            Uložit a odejít
          </Button>
        )}
      </Box>

      <PlaythroughProgress progress={progress} sx={{ mb: 2 }} />
      {resumed && !finished && <Alert severity="info" sx={{ mb: 2 }}>Pokračujete od naposledy uloženého postupu.</Alert>}
      {changed && <Alert severity="info" sx={{ mb: 2 }}>{CHOOSE_ERRORS.playthroughChanged.text}</Alert>}

      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, borderStyle: 'dashed' }}>
        <Typography sx={{ whiteSpace: 'pre-line', fontSize: '1.05rem', lineHeight: 1.7 }}>{scene.content}</Typography>
      </Paper>

      {!finished && (
        <DecisionList decisions={decisions} onChoose={(decision) => choose.mutate(decision)}
          choosingId={choose.isPending ? choose.variables?.id : null} />
      )}
      {showChooseError && (
        <Box sx={{ mt: 2 }}>
          <PlaythroughError error={choose.error} messages={CHOOSE_ERRORS} onRetry={() => choose.mutate(choose.variables)} />
        </Box>
      )}

      {finished && (
        <Box sx={{ mt: 3, display: 'grid', gap: 2 }}>
          <Alert severity="success">
            <AlertTitle>Konec příběhu</AlertTitle>
            Dohráli jste příběh „{playthrough.storyName}“. Pokud chcete, můžete začít nové hraní od začátku.
          </Alert>
          {end}
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <Button variant="contained" component={Link} to={paths.story(playthrough.storyId)}>Hrát znovu</Button>
            <Button variant="outlined" color="inherit" component={Link} to={paths.myPlaythroughs}>Moje hraní</Button>
            <Button color="inherit" component={Link} to={paths.storyLibrary}>Katalog příběhů</Button>
          </Box>
        </Box>
      )}
    </Box>
  );
}
