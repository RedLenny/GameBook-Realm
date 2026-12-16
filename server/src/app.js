import express from 'express';
import cors from 'cors';
import { authorities as authorityConfig, corsOrigins, googleAuth } from './config.js';
import healthRouter from './routes/health.js';
import createItemsRouter from './routes/items.js';
import { createItemsStore } from './store/itemsStore.js';
import { createHttpApp, finishHttpApp } from './shared/httpApp.js';
import { createServiceClients } from './shared/serviceClients.js';
import { readiness } from './shared/readiness.js';
import { proxyToService } from './gateway/proxy.js';
import { mountClient } from './gateway/client.js';
import { createAuthRouter } from './gateway/googleAuth.js';
import { createSessionMiddleware, createSessionRouter, requireProfile } from './gateway/session.js';

export function createApp({
  itemsStore = process.env.NODE_ENV === 'production' ? null : createItemsStore(),
  serveClient = false,
  clients = createServiceClients(),
  sessionConfig = googleAuth,
  authorities = authorityConfig,
  authRouter = createAuthRouter({ clients, config: sessionConfig }),
} = {}) {
  const app = createHttpApp();

  app.use(cors({ origin: corsOrigins, credentials: true }));
  app.use(express.json({ limit: '100kb' }));

  app.use('/api/health', healthRouter);
  app.get('/api/ready', readiness('gateway', ['story', 'gameplay', 'discovery', 'audit'], clients));
  if (itemsStore) app.use('/api/items', createItemsRouter(itemsStore));
  // /me and /logout first: they work without Google configuration (authRouter then answers 503).
  app.use('/api/auth', createSessionRouter({ config: sessionConfig, authorities }));
  app.use('/api/auth', authRouter);

  // Commands that need a signed-in user. The gateway verifies the session, resolves the profiles
  // and passes the id and profiles to the service in x-player-id and x-player-profiles (see proxyToService).
  const requireSession = createSessionMiddleware({ config: sessionConfig, authorities });
  // The model's short command URLs and the existing per-service API share the same guards.
  // Only named public commands get aliases. No internal service path is forwarded this way.
  function commands(client, prefix, method, paths, { group = '', guards = [] } = {}) {
    for (const path of paths) {
      const servicePath = prefix + '/' + path;
      const modelPath = '/' + group + path;
      app[method](servicePath, requireSession, ...guards, proxyToService(prefix, client));
      app[method](modelPath, requireSession, ...guards, proxyToService(modelPath, client, servicePath));
    }
  }
  commands(clients.story, '/api/stories', 'get', ['story/get', 'story/list']);
  commands(clients.story, '/api/stories', 'post', [
    'story/create',
    'story/update',
    'story/publish',
    'story/deleteDraft',
    'story/delete',
    'scene/create',
    'scene/update',
    'scene/delete',
    'decision/create',
    'decision/update',
    'decision/delete',
  ]);
  commands(clients.gameplay, '/api/playthroughs', 'get', ['list', 'get'], { group: 'playthrough/' });
  commands(clients.gameplay, '/api/playthroughs', 'post', ['start', 'chooseDecision'], { group: 'playthrough/' });
  commands(clients.discovery, '/api/discovery', 'get', ['rating/getStats', 'rating/getMine', 'story/search']);
  commands(clients.discovery, '/api/discovery', 'post', ['rating/create']);
  commands(clients.audit, '/api/audit', 'get', ['audit/list'], { guards: [requireProfile('Authorities')] });

  app.use('/api/stories', proxyToService('/api/stories', clients.story));
  app.use('/api/playthroughs', proxyToService('/api/playthroughs', clients.gameplay));
  app.use('/api/discovery', proxyToService('/api/discovery', clients.discovery));

  if (serveClient) mountClient(app);
  return finishHttpApp(app);
}
