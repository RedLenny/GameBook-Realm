import { useId } from 'react';
import { Dialog, DialogContent, DialogTitle, IconButton } from '@mui/material';
import { CloseIcon } from './icons.jsx';

// Mounted only while open, so a cancelled form starts with fresh values next time.
export default function FormDialog({ title, busy, onCancel, children }) {
  const id = useId();
  return (
    <Dialog open fullWidth maxWidth="sm" aria-labelledby={id} onClose={() => !busy && onCancel()}>
      <DialogTitle id={id}>{title}</DialogTitle>
      <IconButton
        aria-label="Zavřít"
        onClick={onCancel}
        disabled={busy}
        sx={{ position: 'absolute', right: 12, top: 12, color: 'text.secondary' }}
      >
        <CloseIcon />
      </IconButton>
      <DialogContent>{children}</DialogContent>
    </Dialog>
  );
}
