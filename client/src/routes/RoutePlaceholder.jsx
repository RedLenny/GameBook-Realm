import { Alert, Paper, Typography } from '@mui/material';
import { useParams } from 'react-router-dom';
import PageHeader from '../components/PageHeader.jsx';

// Temporary content of a route until its screen is built. `task` is the PBS task that fills it.
export default function RoutePlaceholder({ title, description, task }) {
  const params = useParams();
  const shown = Object.entries(params)
    .filter(([key]) => key !== '*')
    .map(([key, value]) => `${key}: ${value}`);
  return (
    <>
      <PageHeader title={title} meta={shown} />
      <Paper variant="outlined" sx={{ p: 3 }}>
        {description && <Typography sx={{ mb: task ? 2 : 0 }}>{description}</Typography>}
        {task && <Alert severity="info">Obrazovku doplní úkol „{task}“.</Alert>}
      </Paper>
    </>
  );
}
