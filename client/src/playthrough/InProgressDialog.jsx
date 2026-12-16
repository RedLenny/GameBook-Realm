import {
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  IconButton,
} from '@mui/material';
import { CloseIcon } from '../components/icons.jsx';

// The player already plays this story: continue the saved playthrough, or start again from the beginning.
export default function InProgressDialog({ open, storyName, restarting, onContinue, onRestart, onClose }) {
  return (
    <Dialog
      open={open}
      onClose={restarting ? undefined : onClose}
      aria-labelledby="in-progress-title"
      maxWidth="xs"
      fullWidth
    >
      <DialogTitle id="in-progress-title">Příběh už máte rozehraný</DialogTitle>
      <IconButton
        aria-label="Zavřít"
        onClick={onClose}
        disabled={restarting}
        sx={{ position: 'absolute', right: 12, top: 12, color: 'text.secondary' }}
      >
        <CloseIcon />
      </IconButton>
      <DialogContent>
        <DialogContentText sx={{ color: 'text.primary' }}>
          {storyName ? `Příběh „${storyName}“ jste už začali hrát.` : 'Tento příběh jste už začali hrát.'} Můžete
          pokračovat od naposledy uloženého postupu, nebo začít znovu od úvodní scény.
        </DialogContentText>
        <DialogContentText sx={{ mt: 1 }}>Začít znovu ukončí rozehrané hraní.</DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button
          variant="outlined"
          color="inherit"
          onClick={onRestart}
          disabled={restarting}
          startIcon={restarting ? <CircularProgress size={16} color="inherit" /> : null}
        >
          Začít znovu
        </Button>
        <Button variant="contained" onClick={onContinue} disabled={restarting}>
          Pokračovat
        </Button>
      </DialogActions>
    </Dialog>
  );
}
