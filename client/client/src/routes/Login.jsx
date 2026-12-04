import { Box, Paper } from '@mui/material';
import RoutePlaceholder from './RoutePlaceholder.jsx';

// Standalone page without the main navigation.
export default function Login() {
  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2 }}>
      <Paper sx={{ p: 4, maxWidth: 480, width: '100%' }}>
        <RoutePlaceholder
          title="Přihlášení"
          description="Přihlášení účtem Google."
          task="Login page and session handling - FE"
        />
      </Paper>
    </Box>
  );
}
