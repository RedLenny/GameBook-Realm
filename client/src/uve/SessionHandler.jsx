import { Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from '@mui/material';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { onUnauthorized } from '../api/apiClient.js';
import { useApi } from './ApiContext.jsx';
import { MAX_TIMEOUT_MS, sessionExpiredKey, takeReturnTo } from './session.js';
import { currentUserKey, useCurrentUser } from './useCurrentUser.js';

/**
 * Session handling for the whole app (rendered once in Root):
 * - 401 from any API call: the session is gone, the user is cleared and the auth guard
 *   sends them to /login?returnTo=<current address> with a "session expired" note,
 * - a different account locks the tab until the first account returns or the user reloads,
 * - at sessionExpiresAt the user is checked again, so an expired session ends the same way,
 * - back from Google: opens the address remembered before the login (see session.js).
 */
export default function SessionHandler() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { user } = useCurrentUser();
  const { api } = useApi();
  const [changed, setChanged] = useState(false);
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState('');

  useEffect(
    () =>
      onUnauthorized((error) => {
        if (error.code === 'SESSION_CHANGED') {
          // Keep unfinished forms in this tab only. The gateway rejects requests for a different account.
          setChanged(true);
          return;
        }
        if (!queryClient.getQueryData(currentUserKey)) return;
        queryClient.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'auth' });
        queryClient.setQueryData(sessionExpiredKey, true);
        queryClient.setQueryData(currentUserKey, null);
      }),
    [queryClient],
  );

  const expiresAt = user?.sessionExpiresAt ? Date.parse(user.sessionExpiresAt) : NaN;
  useEffect(() => {
    if (Number.isNaN(expiresAt)) return undefined;
    const timer = setTimeout(
      async () => {
        await queryClient.refetchQueries({ queryKey: currentUserKey, exact: true });
        if (!queryClient.getQueryData(currentUserKey)) queryClient.setQueryData(sessionExpiredKey, true);
      },
      Math.min(Math.max(expiresAt - Date.now(), 0) + 1000, MAX_TIMEOUT_MS),
    );
    return () => clearTimeout(timer);
  }, [expiresAt, queryClient]);

  const signedIn = Boolean(user);
  useEffect(() => {
    if (!signedIn) return;
    queryClient.removeQueries({ queryKey: sessionExpiredKey, exact: true });
    const target = takeReturnTo();
    if (target) navigate(target, { replace: true });
  }, [signedIn, navigate, queryClient]);

  if (!changed) return null;
  const verify = async () => {
    setChecking(true);
    setProblem('');
    try {
      const current = await api.getMe();
      if (!user || current?.id !== user.id) {
        setProblem('Původní účet není přihlášený.');
        return;
      }
      queryClient.setQueryData(currentUserKey, current);
      setChanged(false);
    } catch (error) {
      setProblem(
        error.code === 'SESSION_CHANGED' ? 'Původní účet není přihlášený.' : 'Přihlášení se nepodařilo ověřit.',
      );
    } finally {
      setChecking(false);
    }
  };
  return (
    <Dialog
      open
      disableEscapeKeyDown
      aria-labelledby="account-changed"
      maxWidth="xs"
      fullWidth
      slotProps={{ backdrop: { sx: { bgcolor: 'background.default' } } }}
    >
      <DialogTitle id="account-changed">Přihlášený účet se změnil</DialogTitle>
      <DialogContent>
        <DialogContentText>
          Změny nebyly uloženy pod jiným účtem. Pro návrat k rozpracovanému formuláři se v jiné záložce přihlaste
          původním účtem a znovu ho ověřte. Přepnutím účtu zahodíte neuložené změny.
        </DialogContentText>
        {problem && (
          <DialogContentText role="alert" color="error" sx={{ mt: 2 }}>
            {problem}
          </DialogContentText>
        )}
      </DialogContent>
      <DialogActions>
        <Button
          color="inherit"
          disabled={checking}
          onClick={() => {
            queryClient.clear();
            window.location.reload();
          }}
        >
          Přepnout účet
        </Button>
        <Button variant="contained" disabled={checking} onClick={verify}>
          Znovu ověřit účet
        </Button>
      </DialogActions>
    </Dialog>
  );
}
