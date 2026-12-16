import { Alert, Box, Button } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { paths } from '../uve/paths.js';
import { signedOutKey, useCurrentUser } from '../uve/useCurrentUser.js';
import ErrorMessage from './ErrorMessage.jsx';
import Loading from './Loading.jsx';

/**
 * Auth guard. Lets through only a signed-in user, with `profile` only a user with that profile
 * (e.g. 'Authorities'). Use as a route element around child routes, or around a component:
 *   { element: <RequireAuth profile="Authorities" />, children: [...] }
 * A signed-out user goes to /login?returnTo=<current address>, so login can return them back
 * (after an explicit logout only to /login).
 */
export default function RequireAuth({ profile, children }) {
  const { user, isPending, isError, error, refetch, hasProfile } = useCurrentUser();
  const location = useLocation();
  const queryClient = useQueryClient();

  if (isPending) return <Loading label="Ověřuji přihlášení…" />;
  if (isError) {
    return <ErrorMessage error={error} title="Přihlášení se nepodařilo ověřit" onRetry={() => refetch()} />;
  }
  if (!user) {
    const loggedOut = queryClient.getQueryData(signedOutKey) === true;
    return <Navigate to={loggedOut ? paths.login : paths.loginFor(location.pathname + location.search)} replace />;
  }
  if (profile && !hasProfile(profile)) {
    return (
      <Box>
        <Alert severity="warning" sx={{ mb: 2 }}>
          Pro tuto stránku nemáte oprávnění.
        </Alert>
        <Button variant="contained" component={Link} to={paths.storyLibrary}>
          Do katalogu příběhů
        </Button>
      </Box>
    );
  }
  return children ?? <Outlet />;
}
