import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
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

  // Cached data belongs to the previous source. Reset it only after the new API is in place,
  // otherwise the screens would refetch from the old one (e.g. a backend that is down).
  const previousApi = useRef(api);
  useEffect(() => {
    if (!api || previousApi.current === api) return;
    const hadApi = previousApi.current;
    previousApi.current = api;
    if (hadApi) queryClient.resetQueries();
  }, [api, queryClient]);

  const setMock = useCallback((next) => {
    storeMock(next);
    setMockState(next);
  }, []);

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
