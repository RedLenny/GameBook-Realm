import { Alert, AlertTitle, Box, Button, Typography } from '@mui/material';
import { isApiError } from '../api/apiClient.js';
import { describeError } from './messages.js';

// Error message of the playthrough use cases (texts from the BUC, see messages.js).
// "Zkusit znovu" only for errors that can pass on a second try; `actions` = extra buttons (e.g. back to the catalog).
export default function PlaythroughError({ error, messages, onRetry, actions }) {
  if (!error) return null;
  const { title, text, retry } = describeError(error, messages);
  return (
    <Alert severity="error">
      <AlertTitle>{title}</AlertTitle>
      {text}
      {isApiError(error) && error.requestId && (
        <Typography variant="caption" component="div" sx={{ mt: 0.5, opacity: 0.8 }}>
          Kód požadavku: {error.requestId}
        </Typography>
      )}
      {((retry && onRetry) || actions) && (
        <Box sx={{ display: 'flex', gap: 1, mt: 1.5, flexWrap: 'wrap' }}>
          {retry && onRetry && (
            <Button size="small" variant="outlined" color="inherit" onClick={onRetry}>
              Zkusit znovu
            </Button>
          )}
          {actions}
        </Box>
      )}
    </Alert>
  );
}
