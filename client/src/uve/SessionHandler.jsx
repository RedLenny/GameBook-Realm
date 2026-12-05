import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { onUnauthorized } from '../api/apiClient.js';
import { MAX_TIMEOUT_MS, sessionExpiredKey, takeReturnTo } from './session.js';
import { currentUserKey, useCurrentUser } from './useCurrentUser.js';

/**
 * Session handling for the whole app (rendered once in Root, renders nothing):
 * - 401 from any API call: the session is gone, the user is cleared and the auth guard
 *   sends them to /login?returnTo=<current address> with a "session expired" note,
 * - at sessionExpiresAt the user is checked again, so an expired session ends the same way,
 * - back from Google: opens the address remembered before the login (see session.js).
 */
export default function SessionHandler() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { user } = useCurrentUser();

  useEffect(() => onUnauthorized(() => {
    if (!queryClient.getQueryData(currentUserKey)) return;
    queryClient.setQueryData(sessionExpiredKey, true);
    queryClient.setQueryData(currentUserKey, null);
  }), [queryClient]);

  const expiresAt = user?.sessionExpiresAt ? Date.parse(user.sessionExpiresAt) : NaN;
  useEffect(() => {
    if (Number.isNaN(expiresAt)) return undefined;
    const timer = setTimeout(async () => {
      await queryClient.refetchQueries({ queryKey: currentUserKey, exact: true });
      if (!queryClient.getQueryData(currentUserKey)) queryClient.setQueryData(sessionExpiredKey, true);
    }, Math.min(Math.max(expiresAt - Date.now(), 0) + 1000, MAX_TIMEOUT_MS));
    return () => clearTimeout(timer);
  }, [expiresAt, queryClient]);

  const signedIn = Boolean(user);
  useEffect(() => {
    if (!signedIn) return;
    queryClient.removeQueries({ queryKey: sessionExpiredKey, exact: true });
    const target = takeReturnTo();
    if (target) navigate(target, { replace: true });
  }, [signedIn, navigate, queryClient]);

  return null;
}
