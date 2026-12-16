import { Alert, AlertTitle, Button, Typography } from '@mui/material';
import { isApiError } from '../api/apiClient.js';

const GENERIC_MESSAGE = 'Něco se pokazilo. Zkuste to prosím znovu.';

// Text for the user: the backend's message for ApiError, a generic one otherwise.
export function errorText(error) {
  if (!error) return '';
  if (isApiError(error)) return error.message;
  if (typeof error === 'string') return error;
  return GENERIC_MESSAGE;
}

// Error box with an optional retry. Shows the requestId so the team can find the request in the logs.
export default function ErrorMessage({ error, title, onRetry, retryLabel = 'Zkusit znovu' }) {
  if (!error) return null;
  return (
    <Alert
      severity="error"
      action={
        onRetry && (
          <Button color="inherit" size="small" onClick={onRetry}>
            {retryLabel}
          </Button>
        )
      }
    >
      {title && <AlertTitle>{title}</AlertTitle>}
      {errorText(error)}
      {isApiError(error) && error.requestId && (
        <Typography variant="caption" component="div" sx={{ mt: 0.5, opacity: 0.8 }}>
          Kód požadavku: {error.requestId}
        </Typography>
      )}
    </Alert>
  );
}
