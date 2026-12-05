import { useEffect } from 'react';
import { Outlet, useMatches } from 'react-router-dom';
import { BreadcrumbProvider } from './Breadcrumbs.jsx';
import SessionHandler from './SessionHandler.jsx';

export const APP_NAME = 'Gamebook Realm';

// Root of all routes (with and without the layout): keeps the browser tab title
// in sync with the `handle.title` of the deepest matched route, holds the breadcrumb slots
// and runs the session handling (redirect on 401, return after login).
export default function Root() {
  const matches = useMatches();
  const title = [...matches].reverse().find((match) => match.handle?.title)?.handle.title;
  useEffect(() => {
    document.title = title ? `${title} · ${APP_NAME}` : APP_NAME;
  }, [title]);
  return (
    <BreadcrumbProvider>
      <SessionHandler />
      <Outlet />
    </BreadcrumbProvider>
  );
}
