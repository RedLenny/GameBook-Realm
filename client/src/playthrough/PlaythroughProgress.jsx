import { Box, LinearProgress, Typography } from '@mui/material';

// "48 % (12 / 25 scén)": scenes visited in all the player's playthroughs of the story / scenes of the story.
// Accepts the `progress` object from the backend or just `percent` (playthrough/list gives progressPercent).
export default function PlaythroughProgress({ progress, percent, sx }) {
  const value = progress?.percent ?? percent;
  if (value == null) return null;
  const counts = progress?.totalSceneCount ? ` (${progress.visitedSceneCount} / ${progress.totalSceneCount} scén)` : '';
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, ...sx }}>
      <LinearProgress
        variant="determinate"
        value={value}
        aria-label="Postup hraní"
        sx={{ flexGrow: 1, maxWidth: 220, height: 8, borderRadius: 4 }}
      />
      <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
        {value} %{counts}
      </Typography>
    </Box>
  );
}
