import { Box, LinearProgress, Typography } from '@mui/material';

export default function Progress({ progress }) {
  return (
    <Box sx={{ mb: 3 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>
        <Typography variant="body2" color="text.secondary">
          Navštíveno scén: {progress.visitedSceneCount} z {progress.totalSceneCount}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {progress.percent} %
        </Typography>
      </Box>
      <LinearProgress
        variant="determinate"
        value={progress.percent}
        aria-label="Postup příběhem"
        sx={{ height: 8, borderRadius: 4 }}
      />
    </Box>
  );
}
