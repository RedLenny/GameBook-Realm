import { Box, Button, Typography } from '@mui/material';
import { Link, useRouteError } from 'react-router-dom';
import { paths } from '../uve/paths.js';

// Shown when a route throws while rendering, instead of a blank page.
export default function RouteError() {
  const error = useRouteError();
  console.error(error);
  return (
    <Box sx={{ p: 4 }}>
      <Typography variant="h1" gutterBottom>
        Něco se pokazilo
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 2 }}>
        Stránku se nepodařilo zobrazit. Zkuste to prosím znovu.
      </Typography>
      <Button variant="contained" component={Link} to={paths.storyLibrary} reloadDocument>
        Zpět do aplikace
      </Button>
    </Box>
  );
}
