import { Box, Button, Chip, CircularProgress, Paper, Typography } from '@mui/material';
import { ChevronIcon } from '../components/icons.jsx';

const TYPE_LABELS = { initial: 'Úvodní scéna', final: 'Koncová scéna' };

/**
 * One scene of a playthrough: name, type, text and the decisions as buttons (wireframe Start Playthrough).
 * scene = currentScene from the backend { id, name, content, type, decisionList: [{ id, text }] }.
 * onChoose(decision) is called on a click; `choosingId` = the decision being saved (spinner, other buttons off).
 * `children` go under the decisions (messages, the end of the story).
 */
export default function SceneCard({
  scene,
  onChoose,
  choosingId,
  disabled = false,
  heading = 'Co uděláte?',
  children,
}) {
  const decisions = scene.decisionList ?? [];
  return (
    <Paper variant="outlined" component="section" aria-label={`Scéna ${scene.name}`} sx={{ overflow: 'hidden' }}>
      <Box
        sx={{
          px: { xs: 2, sm: 3 },
          py: 1.5,
          bgcolor: '#f1f2f6',
          borderBottom: 1,
          borderColor: 'divider',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 2,
          flexWrap: 'wrap',
        }}
      >
        <Typography variant="h2" sx={{ fontSize: '1.3rem', fontWeight: 700 }}>
          {scene.name}
        </Typography>
        {TYPE_LABELS[scene.type] && (
          <Chip label={TYPE_LABELS[scene.type]} color={scene.type === 'final' ? 'success' : 'default'} />
        )}
      </Box>
      <Box sx={{ px: { xs: 2, sm: 3 }, py: 2.5 }}>
        <Typography sx={{ whiteSpace: 'pre-line', fontSize: '1.05rem', lineHeight: 1.7 }}>{scene.content}</Typography>

        {decisions.length > 0 && (
          <DecisionList
            decisions={decisions}
            heading={heading}
            onChoose={onChoose}
            choosingId={choosingId}
            disabled={disabled}
          />
        )}
        {children && <Box sx={{ mt: 2.5, display: 'grid', gap: 2 }}>{children}</Box>}
      </Box>
    </Paper>
  );
}

// Decisions of a scene as full-width buttons with an arrow ("Co uděláte?"), one per row.
export function DecisionList({ decisions, heading = 'Co uděláte?', onChoose, choosingId, disabled = false }) {
  const busy = Boolean(choosingId);
  return (
    <>
      {heading && (
        <Typography variant="h3" sx={{ fontSize: '1.1rem', fontWeight: 700, mt: 3, mb: 1.5 }}>
          {heading}
        </Typography>
      )}
      <Box component="ul" aria-label="Rozhodnutí" sx={{ listStyle: 'none', p: 0, m: 0, display: 'grid', gap: 1.25 }}>
        {decisions.map((decision) => (
          <li key={decision.id}>
            <Button
              fullWidth
              variant="outlined"
              color="inherit"
              disabled={disabled || busy}
              onClick={() => onChoose?.(decision)}
              endIcon={choosingId === decision.id ? <CircularProgress size={18} color="inherit" /> : <ChevronIcon />}
              sx={{
                justifyContent: 'space-between',
                textAlign: 'left',
                fontWeight: 500,
                py: 1.25,
                px: 2,
                borderColor: 'divider',
                bgcolor: 'background.paper',
                '&:hover': { borderColor: 'primary.main', bgcolor: 'primary.light' },
              }}
            >
              {decision.text}
            </Button>
          </li>
        ))}
      </Box>
    </>
  );
}
