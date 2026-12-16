import { createBrowserRouter, redirect } from 'react-router-dom';
import RequireAuth from '../components/RequireAuth.jsx';
import AuditLog from '../routes/AuditLog.jsx';
import Login from '../routes/Login.jsx';
import MyPlaythroughs from '../routes/MyPlaythroughs.jsx';
import MyStories from '../routes/MyStories.jsx';
import NotFound from '../routes/NotFound.jsx';
import Play from '../routes/Play.jsx';
import RouteError from '../routes/RouteError.jsx';
import StoryDetail from '../routes/StoryDetail.jsx';
import StoryEditor from '../routes/StoryEditor.jsx';
import StoryLibrary from '../routes/StoryLibrary.jsx';
import Layout from './Layout.jsx';
import Root from './Root.jsx';
import { paths } from './paths.js';

// Route table of the UVE. A new screen = a component in src/routes, a path in paths.js and an entry here.
// handle.title is the browser tab title and the last breadcrumb, handle.crumbs the breadcrumbs before it
// ({ slot: 'story' } is filled by the screen with useBreadcrumbSlot('story', story.name)).
// Screens inside RequireAuth need a signed-in user, the audit log also the Authorities profile.
const catalog = { label: 'Katalog příběhů', to: paths.storyLibrary };
const myStories = { label: 'Moje příběhy', to: paths.myStories };

// Odkazy podle Application Modelu otevřou stejnou stránku včetně filtrů a vybrané scény.
const alias = (path, target, title) => ({
  path,
  handle: { title },
  loader: ({ request, params }) =>
    redirect((typeof target === 'function' ? target(params.storyId) : target) + new URL(request.url).search),
});

export const routes = [
  {
    path: paths.home,
    element: <Root />,
    errorElement: <RouteError />,
    children: [
      // Standalone page without the main navigation.
      { path: 'login', element: <Login />, handle: { title: 'Přihlášení' } },
      {
        element: <Layout />,
        children: [
          { index: true, loader: () => redirect(paths.storyLibrary) },
          alias('catalog', paths.storyLibrary, catalog.label),
          alias('my-stories', paths.myStories, myStories.label),
          alias('my-playthroughs', paths.myPlaythroughs, 'Moje hraní'),
          alias('story/:storyId/edit', paths.storyEditor, 'Editor příběhu'),
          alias('story/:storyId', paths.story, 'Detail příběhu'),
          {
            element: <RequireAuth />,
            children: [
              { path: 'stories', element: <StoryLibrary />, handle: { title: 'Katalog příběhů' } },
              {
                path: 'stories/:storyId',
                element: <StoryDetail />,
                handle: { title: 'Detail příběhu', crumbs: [catalog, { slot: 'story' }] },
              },
              { path: 'my/stories', element: <MyStories />, handle: { title: 'Moje příběhy' } },
              { path: 'my/playthroughs', element: <MyPlaythroughs />, handle: { title: 'Moje hraní' } },
              {
                path: 'editor/:storyId',
                element: <StoryEditor />,
                handle: { title: 'Editor příběhu', crumbs: [myStories, { slot: 'story' }] },
              },
              {
                path: 'play/:playthroughId',
                element: <Play />,
                handle: { title: 'Hraní příběhu', crumbs: [catalog, { slot: 'story' }] },
              },
              {
                element: <RequireAuth profile="Authorities" />,
                children: [{ path: 'audit', element: <AuditLog />, handle: { title: 'Audit log' } }],
              },
            ],
          },
          { path: '*', element: <NotFound />, handle: { title: 'Stránka nenalezena' } },
        ],
      },
    ],
  },
];

export const createAppRouter = () => createBrowserRouter(routes);
