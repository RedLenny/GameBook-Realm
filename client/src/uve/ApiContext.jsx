import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import * as httpApi from '../api/httpApi.js';
import { loadApi } from '../api/index.js';
import { canSwitchSource, initialMock, storeMock } from '../config.js';

const ApiContext = createContext(null);

// Provides the API (httpApi or mockApi) to every screen: const { api } = useApi().
// In development the data source can be switched in the header; cached data is dropped then.
export function ApiProvider({ children, value }) {
  const queryClient = useQueryClient();
  const [mock, setMockState] = useState(initialMock);
  const [api, setApi] = useState(() => (mock ? null : httpApi));

  useEffect(() => {
    if (value) return undefined;
    let active = true;
    loadApi(mock).then((module) => {
      if (active) setApi(() => module);
    });
    return () => {
      active = false;
    };
  }, [mock, value]);

  const setMock = useCallback((next) => {
    storeMock(next);
    setMockState(next);
    queryClient.clear();
  }, [queryClient]);

  const context = useMemo(
    () => value ?? { api, mock, setMock, canSwitchSource },
    [value, api, mock, setMock],
  );
  // Mock module is loaded lazily; render nothing for that short moment.
  if (!context.api) return null;
  return <ApiContext.Provider value={context}>{children}</ApiContext.Provider>;
}

export function useApi() {
  const context = useContext(ApiContext);
  if (!context) throw new Error('useApi must be used inside ApiProvider');
  return context;
}
