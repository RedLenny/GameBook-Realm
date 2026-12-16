import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { Alert, Snackbar } from '@mui/material';
import { errorText } from './ErrorMessage.jsx';

const MessagesContext = createContext(null);
const DURATION = { success: 4000, info: 5000, warning: 6000, error: 8000 };
let nextKey = 1;

// Short messages after an action, shown one after another at the bottom of the screen:
//   const messages = useMessages();
//   messages.success('Scéna byla uložena.');
//   messages.error(error);   // ApiError or text
export function MessagesProvider({ children }) {
  const [queue, setQueue] = useState([]);
  const current = queue[0];

  const push = useCallback((severity, text) => {
    if (!text) return;
    setQueue((items) => [...items, { key: nextKey++, severity, text }]);
  }, []);
  const api = useMemo(
    () => ({
      success: (text) => push('success', text),
      info: (text) => push('info', text),
      warning: (text) => push('warning', text),
      error: (errorOrText) => push('error', errorText(errorOrText)),
    }),
    [push],
  );

  const close = (_event, reason) => {
    if (reason === 'clickaway') return;
    setQueue((items) => items.slice(1));
  };

  return (
    <MessagesContext.Provider value={api}>
      {children}
      <Snackbar
        key={current?.key}
        open={Boolean(current)}
        autoHideDuration={current ? DURATION[current.severity] : null}
        onClose={close}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        {current && (
          <Alert onClose={close} severity={current.severity} variant="filled" sx={{ width: '100%' }}>
            {current.text}
          </Alert>
        )}
      </Snackbar>
    </MessagesContext.Provider>
  );
}

export function useMessages() {
  const api = useContext(MessagesContext);
  if (!api) throw new Error('useMessages must be used inside MessagesProvider');
  return api;
}
