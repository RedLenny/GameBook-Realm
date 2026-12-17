import { useId, useState } from 'react';
import { Alert, Box, Button, Rating, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { isUncertainWrite } from '../api/apiClient.js';
import { paths } from '../uve/paths.js';
import ErrorMessage from '../components/ErrorMessage.jsx';
import { useApi } from '../uve/ApiContext.jsx';
import { useCurrentUser } from '../uve/useCurrentUser.js';
import { ratingStatsKey, storyKey, storySearchListKey, storyVoteKey } from './queries.js';

export default function RatingForm({ playthroughId, storyId }) {
  const { api } = useApi();
  const { user } = useCurrentUser();
  const queryClient = useQueryClient();
  const name = useId();
  const [stars, setStars] = useState(null);
  const story = useQuery({
    queryKey: storyKey(storyId),
    queryFn: ({ signal }) => api.storyGet(storyId, { signal }),
  });
  const voteKey = storyVoteKey(user?.id, storyId);
  const own = Boolean(user && story.data?.story.authorId === user.id);
  const vote = useQuery({
    queryKey: voteKey,
    queryFn: ({ signal }) => api.ratingGetMine(storyId, { signal }),
    enabled: Boolean(user && story.data && !own),
  });
  const refreshStats = () => {
    queryClient.invalidateQueries({ queryKey: ratingStatsKey(storyId) });
    queryClient.invalidateQueries({ queryKey: storySearchListKey });
  };
  const rating = useMutation({
    mutationFn: (value) => api.ratingCreate({ playthroughId, stars: value }),
    onSuccess: (_data, value) => {
      queryClient.setQueryData(voteKey, { storyId, stars: value });
      refreshStats();
    },
    onError: async (error) => {
      if (error.code === 'ratingAlreadyExists') {
        queryClient.invalidateQueries({ queryKey: voteKey });
        refreshStats();
      } else if (isUncertainWrite(error)) {
        const { data: saved } = await vote.refetch();
        if (saved?.stars) refreshStats();
      }
    },
  });

  if (!user || own || story.isPending) return null;
  if (rating.isSuccess) {
    const { averageRating, ratingCount } = rating.data ?? {};
    return (
      <Alert severity="success">
        <Box>Děkujeme za hodnocení.</Box>
        {averageRating != null && ratingCount != null && (
          <Box>
            Průměrné hodnocení: {averageRating.toLocaleString('cs-CZ', { minimumFractionDigits: 1 })} z 5 ({ratingCount}{' '}
            hodnocení)
          </Box>
        )}
      </Alert>
    );
  }
  if (vote.data?.stars || rating.error?.code === 'ratingAlreadyExists') {
    return <Alert severity="info">Tento příběh jste už ohodnotili.</Alert>;
  }
  const failed = story.isError ? story : vote.isError ? vote : null;
  if (failed)
    return (
      <ErrorMessage error={failed.error} title="Hodnocení se nepodařilo načíst" onRetry={() => failed.refetch()} />
    );
  if (vote.isPending || vote.isFetching) return null;
  if (rating.error?.code === 'ownStoryRatingForbidden') {
    return <Alert severity="info">Vlastní příběh nelze hodnotit.</Alert>;
  }

  const submit = (event) => {
    event.preventDefault();
    if (stars && !rating.isPending) rating.mutate(stars);
  };
  return (
    <Box component="form" onSubmit={submit} sx={{ display: 'grid', gap: 1.5, justifyItems: 'start' }}>
      <Box component="fieldset" disabled={rating.isPending} sx={{ m: 0, p: 0, border: 0 }}>
        <Typography component="legend" fontWeight={700} sx={{ mb: 0.5 }}>
          Ohodnoťte příběh
        </Typography>
        <Rating
          name={name}
          value={stars}
          onChange={(_event, value) => {
            setStars(value);
            rating.reset();
          }}
          getLabelText={(value) => `${value} z 5 hvězdiček`}
          emptyLabelText="Bez hodnocení"
          disabled={rating.isPending}
        />
      </Box>
      {rating.isError && <ErrorMessage error={rating.error} title="Hodnocení se nepodařilo odeslat" />}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        <Button type="submit" variant="contained" disabled={!stars || rating.isPending}>
          {rating.isPending ? 'Odesílám hodnocení…' : 'Odeslat hodnocení'}
        </Button>
        <Button component={Link} to={paths.storyLibrary} disabled={rating.isPending}>
          Přeskočit
        </Button>
      </Box>
    </Box>
  );
}
