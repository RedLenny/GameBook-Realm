import { CssBaseline, ThemeProvider } from '@mui/material';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiProvider } from './ApiContext.jsx';
import { theme } from './theme.js';

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // Expected rejections (4xx) are not retried, only network and server failures once.
        retry: (failureCount, error) => failureCount < 1 && !(error?.status >= 400 && error?.status < 500),
        refetchOnWindowFocus: false,
      },
    },
  });
}

// Everything every screen needs: data cache, theme and API. `api` replaces the API in tests.
export function AppProviders({ children, queryClient, api }) {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <ApiProvider value={api}>{children}</ApiProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
