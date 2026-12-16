import React from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { AppProviders, createQueryClient } from './uve/AppProviders.jsx';
import { createAppRouter } from './uve/routes.jsx';

const queryClient = createQueryClient();
const router = createAppRouter();

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AppProviders queryClient={queryClient}>
      <RouterProvider router={router} />
    </AppProviders>
  </React.StrictMode>,
);
