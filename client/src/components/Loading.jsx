import { Box, CircularProgress, Typography } from '@mui/material';

// Loading indicator for a page or a part of it.
export default function Loading({ label = 'Načítám…', fullPage = false }) {
  return (
    <Box
      role="status"
      aria-live="polite"
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 2,
        py: 4,
        ...(fullPage && { minHeight: '60vh' }),
      }}
    >
      <CircularProgress size={28} />
      <Typography color="text.secondary">{label}</Typography>
    </Box>
  );
}
