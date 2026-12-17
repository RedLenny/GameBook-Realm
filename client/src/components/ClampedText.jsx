import { useState } from 'react';
import { Box, Button, Typography } from '@mui/material';

// On a phone a long text (e.g. a story description) would push the rest of the page far down,
// so it shows only the first lines there and can be opened. Larger screens always show it whole.
export const CLAMP_MIN_LENGTH = 280;

export default function ClampedText({ text, lines = 6, sx, textSx }) {
  const [expanded, setExpanded] = useState(false);
  const long = text.length > CLAMP_MIN_LENGTH;
  const clamped = long && !expanded;
  return (
    <Box sx={sx}>
      <Typography
        sx={{
          whiteSpace: 'pre-line',
          ...textSx,
          ...(clamped && {
            display: { xs: '-webkit-box', sm: 'block' },
            WebkitBoxOrient: 'vertical',
            WebkitLineClamp: { xs: lines, sm: 'none' },
            overflow: { xs: 'hidden', sm: 'visible' },
          }),
        }}
      >
        {text}
      </Typography>
      {long && (
        <Button
          size="small"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          sx={{ display: { sm: 'none' }, mt: 0.5, ml: -1 }}
        >
          {expanded ? 'Zobrazit méně' : 'Zobrazit celý popis'}
        </Button>
      )}
    </Box>
  );
}
