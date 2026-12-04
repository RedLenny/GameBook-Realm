import { useQuery } from '@tanstack/react-query';
import { useApi } from './ApiContext.jsx';

export const currentUserKey = ['auth', 'me'];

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
  return {
    ...query,
    user,
    hasProfile: (profile) => Boolean(user?.profileList?.includes(profile)),
  };
}
