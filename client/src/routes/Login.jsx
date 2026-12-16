import { useEffect, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Paper, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import ErrorMessage from '../components/ErrorMessage.jsx';
import { localDemo } from '../config.js';
import Loading from '../components/Loading.jsx';
import { BookIcon } from '../components/icons.jsx';
import { useApi } from '../uve/ApiContext.jsx';
import { DataSourceSwitch } from '../uve/Layout.jsx';
import { paths } from '../uve/paths.js';
import { APP_NAME } from '../uve/Root.jsx';
import { loginErrorMessage, rememberReturnTo, safeReturnTo, sessionExpiredKey } from '../uve/session.js';
import { currentUserKey, signedOutKey, useCurrentUser } from '../uve/useCurrentUser.js';

/**
 * Login page (system use case "Authentication (Google OAuth)"), standalone without the main navigation.
 * - ?returnTo=<address> from the auth guard: where to go after login (only addresses inside the app),
 * - ?error=<code> from the gateway: alternative flows A1–A4 (cancelled, google_error, invalid_state, invalid_code),
 * - a signed-in user is sent on straight away.
 * Google login is a full page redirect to the gateway; with mock data the mock user is signed in directly.
 */
export default function Login() {
  const [params] = useSearchParams();
  const returnTo = safeReturnTo(params.get('returnTo'));
  const loginError = loginErrorMessage(params.get('error'));
  const { api, mock } = useApi();
  const { user, isPending, isError, error, refetch } = useCurrentUser();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [redirecting, setRedirecting] = useState(false);
  const [loginFailure, setLoginFailure] = useState(null);
  const demo = localDemo && !mock;
  const expired = queryClient.getQueryData(sessionExpiredKey) === true;

  // The logout flag has done its job (plain /login without ?returnTo=); from now on
  // the auth guard remembers the address again.
  useEffect(() => {
    queryClient.removeQueries({ queryKey: signedOutKey, exact: true });
  }, [queryClient]);

  if (user) return <Navigate to={returnTo ?? paths.storyLibrary} replace />;

  async function signIn(account) {
    setRedirecting(true);
    setLoginFailure(null);
    if (demo || mock) {
      try {
        await api.loginDemo(account);
        await queryClient.refetchQueries({ queryKey: currentUserKey, exact: true }, { throwOnError: true });
        navigate(returnTo ?? paths.storyLibrary, { replace: true });
      } catch (error) {
        setLoginFailure(error);
        setRedirecting(false);
      }
      return;
    }
    // The gateway returns only ?error= after a failed attempt. Keep the original destination on retry.
    if (!loginError || params.has('returnTo')) rememberReturnTo(returnTo);
    window.location.assign(api.loginUrl());
  }

  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2 }}>
      <Paper variant="outlined" sx={{ p: { xs: 3, sm: 5 }, maxWidth: 440, width: '100%' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 3 }}>
          <Box
            sx={{
              width: 40,
              height: 40,
              borderRadius: 2.5,
              display: 'grid',
              placeItems: 'center',
              color: '#fff',
              background: 'linear-gradient(135deg, #5b3fc4 0%, #8a5cf0 60%, #e0892c 140%)',
            }}
          >
            <BookIcon />
          </Box>
          <Typography sx={{ fontWeight: 800, fontSize: '1.25rem' }}>{APP_NAME}</Typography>
        </Box>

        <Typography variant="h1" sx={{ mb: 1 }}>
          Přihlášení
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 3 }}>
          {demo
            ? 'Vyberte si testovací účet. Příběhy a rozehrané hry se ukládají jen na tomto počítači.'
            : 'Přihlaste se účtem Google. Pokud jste tu poprvé, účet se vytvoří automaticky.'}
        </Typography>

        {loginError && (
          <Alert severity={loginError.severity} sx={{ mb: 2 }}>
            {loginError.text}
          </Alert>
        )}
        {!loginError && expired && (
          <Alert severity="warning" sx={{ mb: 2 }}>
            Platnost přihlášení vypršela. Přihlaste se prosím znovu.
          </Alert>
        )}
        {!loginError && !expired && returnTo && (
          <Alert severity="info" sx={{ mb: 2 }}>
            Pro pokračování se přihlaste. Potom vás vrátíme, kam jste chtěli.
          </Alert>
        )}
        {isError && (
          <Box sx={{ mb: 2 }}>
            <ErrorMessage error={error} title="Nepodařilo se ověřit přihlášení" onRetry={() => refetch()} />
          </Box>
        )}

        {loginFailure && <ErrorMessage error={loginFailure} title="Přihlášení se nezdařilo" />}
        {isPending ? (
          <Loading label="Ověřuji přihlášení…" />
        ) : demo ? (
          <Box sx={{ display: 'grid', gap: 1.5 }}>
            <Button variant="contained" size="large" disabled={redirecting} onClick={() => signIn('petr')}>
              Petr · hráč
            </Button>
            <Button variant="outlined" size="large" disabled={redirecting} onClick={() => signIn('jan')}>
              Jan · autor
            </Button>
            <Button color="inherit" disabled={redirecting} onClick={() => signIn('moderator')}>
              Správce · audit a moderace
            </Button>
          </Box>
        ) : (
          <Button
            variant="contained"
            size="large"
            fullWidth
            onClick={() => signIn()}
            disabled={redirecting}
            startIcon={redirecting ? <CircularProgress size={18} color="inherit" /> : null}
          >
            {redirecting ? 'Přesměrovávám…' : 'Přihlásit se účtem Google'}
          </Button>
        )}

        {mock && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
            Mock data: přihlásí se testovací uživatel bez Googlu.
          </Typography>
        )}
        <Box sx={{ mt: 2 }}>
          <DataSourceSwitch />
        </Box>
      </Paper>
    </Box>
  );
}
