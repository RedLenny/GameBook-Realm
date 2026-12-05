import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApi } from './ApiContext.jsx';

export const currentUserKey = ['auth', 'me'];
// Set by an explicit logout, so the auth guard sends to a plain /login without ?returnTo=.
export const signedOutKey = ['auth', 'signedOut'];

// Signed-in user { id, name, email, picture, profileList, sessionExpiresAt } or null.
// Session handling (login page, redirect on 401) builds on this query.
export function useCurrentUser() {
  const { api } = useApi();
  const query = useQuery({
    queryKey: currentUserKey,
    queryFn: ({ signal }) => api.getMe({ signal }),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  const user = query.data ?? null;
  const queryClient = useQueryClient();
  useEffect(() => {
    if (user) queryClient.removeQueries({ queryKey: signedOutKey, exact: true });
  }, [user, queryClient]);
  return {
    ...query,
    user,
    hasProfile: (profile) => Boolean(user?.profileList?.includes(profile)),
  };
}
