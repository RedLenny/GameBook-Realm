import { createContext, useCallback, useContext, useRef, useState } from 'react';
import {
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  IconButton,
} from '@mui/material';
import ErrorMessage from './ErrorMessage.jsx';
import { CloseIcon, WarningIcon } from './icons.jsx';

/**
 * Confirmation dialog for an action, e.g. deleting a scene or publishing a story.
 * `message` is the question, `details` extra lines below it (e.g. "Tuto akci nelze vrátit.").
 * `destructive` shows a warning icon and a red button.
 * onConfirm may return a promise: the dialog waits, shows a failure and stays open,
 * and calls onClose(true) only when the action succeeded. onClose(false) = cancelled.
 */
export default function ConfirmDialog({
  open,
  title,
  message,
  details,
  confirmLabel = 'Potvrdit',
  cancelLabel = 'Zrušit',
  destructive = false,
  onConfirm,
  onClose,
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);

  const close = (confirmed) => {
    setError(null);
    onClose?.(confirmed);
  };
  const confirm = async () => {
    setPending(true);
    setError(null);
    try {
      await onConfirm?.();
      close(true);
    } catch (failure) {
      setError(failure);
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => !pending && close(false)}
      aria-labelledby="confirm-dialog-title"
      maxWidth="xs"
      fullWidth
    >
      <DialogTitle id="confirm-dialog-title">{title}</DialogTitle>
      <IconButton
        aria-label="Zavřít"
        onClick={() => close(false)}
        disabled={pending}
        sx={{ position: 'absolute', right: 12, top: 12, color: 'text.secondary' }}
      >
        <CloseIcon />
      </IconButton>
      <DialogContent>
        <Box sx={{ display: 'flex', gap: 2, alignItems: 'flex-start' }}>
          {destructive && <WarningIcon sx={{ fontSize: 44, color: 'warning.main', flexShrink: 0 }} />}
          <Box>
            {message && (
              <DialogContentText sx={{ color: 'text.primary', fontSize: '1.05rem' }}>{message}</DialogContentText>
            )}
            {[].concat(details ?? []).map((line) => (
              <DialogContentText key={line} sx={{ mt: 1 }}>
                {line}
              </DialogContentText>
            ))}
          </Box>
        </Box>
        {error && (
          <Box sx={{ mt: 2 }}>
            <ErrorMessage error={error} />
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button variant="outlined" color="inherit" onClick={() => close(false)} disabled={pending}>
          {cancelLabel}
        </Button>
        <Button
          variant="contained"
          color={destructive ? 'error' : 'primary'}
          onClick={confirm}
          disabled={pending}
          startIcon={pending ? <CircularProgress size={16} color="inherit" /> : null}
        >
          {confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

const ConfirmContext = createContext(null);

// Lets any component ask a yes/no question without its own dialog state:
//   const confirm = useConfirm();
//   if (await confirm({ title: 'Smazat scénu?', destructive: true, confirmLabel: 'Smazat' })) { ... }
export function ConfirmProvider({ children }) {
  const [request, setRequest] = useState(null);
  const resolveRef = useRef(null);

  const confirm = useCallback(
    (options) =>
      new Promise((resolve) => {
        resolveRef.current?.(false);
        resolveRef.current = resolve;
        setRequest(options);
      }),
    [],
  );

  const handleClose = (confirmed) => {
    resolveRef.current?.(confirmed);
    resolveRef.current = null;
    setRequest(null);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <ConfirmDialog open={Boolean(request)} {...request} onConfirm={undefined} onClose={handleClose} />
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error('useConfirm must be used inside ConfirmProvider');
  return confirm;
}
