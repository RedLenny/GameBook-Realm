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
import { createAuthRouter } from './gateway/googleAuth.js';
import { createSessionMiddleware, createSessionRouter, requireProfile } from './gateway/session.js';

export function createApp({
  itemsStore = createItemsStore(),
  clients = createServiceClients(),
  sessionConfig = googleAuth,
  authorities = authorityConfig,
  authRouter = createAuthRouter({ clients, config: sessionConfig }),
} = {}) {
  const app = createHttpApp();

  app.use(cors({ origin: corsOrigins }));
  app.use(express.json({ limit: '100kb' }));

  app.use('/api/health', healthRouter);
  app.get('/api/ready', readiness('gateway', ['story', 'gameplay', 'discovery', 'audit'], clients));
  app.use('/api/items', createItemsRouter(itemsStore));
  // /me and /logout first: they work without Google configuration (authRouter then answers 503).
  app.use('/api/auth', createSessionRouter({ config: sessionConfig, authorities }));
  app.use('/api/auth', authRouter);

  // Commands that need a signed-in user. The gateway verifies the session, resolves the profiles
  // and passes the id and profiles to the service in x-player-id and x-player-profiles (see proxyToService).
  const requireSession = createSessionMiddleware({ config: sessionConfig, authorities });
  app.get([
    '/api/stories/story/get', '/api/stories/story/list',
    '/api/playthroughs/list', '/api/playthroughs/get', '/api/discovery/rating/getStats', '/api/discovery/story/search',
  ], requireSession);
  app.post([
    '/api/stories/story/create', '/api/stories/scene/create', '/api/stories/decision/create',
    '/api/stories/scene/update', '/api/stories/scene/delete', '/api/stories/story/publish',
    '/api/playthroughs/start', '/api/playthroughs/chooseDecision', '/api/discovery/rating/create',
  ], requireSession);

  app.use('/api/stories', proxyToService('/api/stories', clients.story));
  app.use('/api/playthroughs', proxyToService('/api/playthroughs', clients.gameplay));
  app.use('/api/discovery', proxyToService('/api/discovery', clients.discovery));
  // Audit Service: veřejný je jen audit/list a jen pro Authorities, zbytek /api/audit zůstává 404.
  app.get('/api/audit/audit/list', requireSession, requireProfile('Authorities'),
    proxyToService('/api/audit', clients.audit));

  return finishHttpApp(app);
}
