import { Box, Button, Typography } from '@mui/material';
import { Link } from 'react-router-dom';
import { paths } from '../uve/paths.js';

export default function NotFound() {
  return (
    <Box>
      <Typography variant="h1" gutterBottom>
        Stránka nenalezena
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 2 }}>
        Tato adresa v aplikaci neexistuje.
      </Typography>
      <Button variant="contained" component={Link} to={paths.storyLibrary}>
        Do katalogu příběhů
      </Button>
    </Box>
  );
}
