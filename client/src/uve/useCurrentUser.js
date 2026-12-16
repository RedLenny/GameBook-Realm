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
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: currentUserKey,
    queryFn: async ({ signal }) => {
      try {
        return await api.getMe({ signal });
      } catch (error) {
        // SessionHandler covers the page while the user switches back or discards the form.
        const previous = queryClient.getQueryData(currentUserKey);
        if (error.code === 'SESSION_CHANGED' && previous) return previous;
        throw error;
      }
    },
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: 'always',
    retry: false,
  });
  const user = query.data ?? null;
  useEffect(() => {
    if (user) queryClient.removeQueries({ queryKey: signedOutKey, exact: true });
  }, [user, queryClient]);
  return {
    ...query,
    user,
    hasProfile: (profile) => Boolean(user?.profileList?.includes(profile)),
  };
}
