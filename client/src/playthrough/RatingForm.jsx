import { useId, useState } from 'react';
import { Alert, Box, Button, Rating, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import ErrorMessage from '../components/ErrorMessage.jsx';
import { useApi } from '../uve/ApiContext.jsx';
import { useCurrentUser } from '../uve/useCurrentUser.js';
import { ratingStatsKey, storyKey, storySearchListKey } from './queries.js';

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
  const voteKey = ['storyVote', user?.id, storyId];
  const rating = useMutation({
    mutationFn: (value) => api.ratingCreate({ playthroughId, stars: value }),
    onSuccess: () => {
      queryClient.setQueryData(voteKey, 'saved');
      queryClient.invalidateQueries({ queryKey: ratingStatsKey(storyId) });
      queryClient.invalidateQueries({ queryKey: storySearchListKey });
    },
    onError: (error) => {
      if (error.code === 'ratingAlreadyExists') queryClient.setQueryData(voteKey, 'existing');
    },
  });

  if (!user || story.isPending || story.data?.story.authorId === user.id) return null;
  const vote = queryClient.getQueryData(voteKey);
  if (vote) {
    return <Alert severity={vote === 'saved' ? 'success' : 'info'}>
      {vote === 'saved' ? 'Děkujeme za hodnocení.' : 'Tento příběh jste už ohodnotili.'}
    </Alert>;
  }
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
        <Typography component="legend" fontWeight={700} sx={{ mb: 0.5 }}>Ohodnoťte příběh</Typography>
        <Rating
          name={name}
          value={stars}
          onChange={(_event, value) => { setStars(value); rating.reset(); }}
          getLabelText={(value) => `${value} z 5 hvězdiček`}
          emptyLabelText="Bez hodnocení"
          disabled={rating.isPending}
        />
      </Box>
      {rating.isError && <ErrorMessage error={rating.error} title="Hodnocení se nepodařilo odeslat" />}
      <Button type="submit" variant="contained" disabled={!stars || rating.isPending}>
        {rating.isPending ? 'Odesílám hodnocení…' : 'Odeslat hodnocení'}
      </Button>
    </Box>
  );
}
