import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { isApiError } from '../api/apiClient.js';
import { useApi } from '../uve/ApiContext.jsx';
import { paths } from '../uve/paths.js';
import { playthroughKey, playthroughListKey } from './queries.js';

/**
 * Start Playthrough (BUC, HDS 3–8): starts a new playthrough of a published story and
 * keeps its first scene; choosing a decision saves it and opens the playthrough screen.
 * When the player already plays the story (playthroughInProgress), `inProgressId` is set
 * so the screen can offer "Pokračovat" or "Začít znovu" (restart abandons the old playthrough).
 */
export function useStartPlaythrough(storyId) {
  const { api } = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [started, setStarted] = useState(null);
  const [inProgressId, setInProgressId] = useState(undefined);

  const keep = (data) => {
    queryClient.setQueryData(playthroughKey(data.playthrough.id), data);
    queryClient.invalidateQueries({ queryKey: playthroughListKey });
  };

  const start = useMutation({
    mutationFn: (restart = false) => api.playthroughStart({ storyId, restart }),
    onSuccess: (data) => {
      keep(data);
      setInProgressId(undefined);
      setStarted(data);
    },
    onError: (error) => {
      if (isApiError(error) && error.code === 'playthroughInProgress') setInProgressId(error.details?.playthroughId ?? null);
    },
  });

  const choose = useMutation({
    mutationFn: (decision) => api.playthroughChooseDecision({ playthroughId: started.playthrough.id, decisionId: decision.id }),
    onSuccess: (data) => {
      keep(data);
      navigate(paths.play(data.playthrough.id));
    },
  });

  const conflict = isApiError(start.error) && start.error.code === 'playthroughInProgress';
  return {
    started,
    start: () => start.mutate(false),
    restart: () => start.mutate(true),
    starting: start.isPending,
    startError: conflict ? null : start.error,
    inProgressId,
    closeInProgress: () => { setInProgressId(undefined); start.reset(); },
    choose: (decision) => choose.mutate(decision),
    choosingId: choose.isPending ? choose.variables?.id : null,
    chooseError: choose.error,
  };
}
