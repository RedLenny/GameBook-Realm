import express from 'express';
import { serviceToken } from '../config.js';
import { createHttpApp, finishHttpApp } from './httpApp.js';
import { internalAuth } from './internalAuth.js';
import { asyncHandler } from './errors.js';
import { readiness } from './readiness.js';
import { createServiceClients } from './serviceClients.js';

export function createServiceApp({
  name,
  prefix,
  dependencies = [],
  clients = createServiceClients(),
  token = serviceToken,
  router,
  internalRouter,
  db,
  audit,
  jobs = [],
}) {
  const app = createHttpApp();
  app.locals.jobs = audit ? [audit.retries, ...jobs] : jobs;
  app.use(express.json({ limit: '100kb' }));
  app.use('/internal', internalAuth(token));

  const health = (_req, res) => res.json({ status: 'ok', service: name, time: new Date().toISOString() });
  app.get('/internal/health', health);
  // A read against the service's own collection checks database permissions too.
  // Never send the document, URI or driver error to the gateway.
  if (db) {
    const collections = { story: 'stories', gameplay: 'playthroughs', discovery: 'storyIndex', audit: 'auditLog' };
    app.get(
      '/internal/database',
      internalAuth(token, { required: true }),
      asyncHandler(async (_req, res) => {
        try {
          await db.collection(collections[name]).findOne({}, { projection: { _id: 1 }, maxTimeMS: 2000 });
          res.json({ status: 'ok', service: name });
        } catch {
          res.status(503).json({ code: 'DATABASE_UNAVAILABLE', error: 'Databáze je dočasně nedostupná.' });
        }
      }),
    );
  }
  app.get('/internal/ready', readiness(name, dependencies, clients));
  if (internalRouter) app.use('/internal', internalRouter);

  if (prefix) {
    app.get(`${prefix}/health`, health);
    app.get(`${prefix}/ready`, readiness(name, dependencies, clients));
    if (router) app.use(prefix, router);
    if (audit) app.use(prefix, audit.auditInvalidInput);
  }
  return finishHttpApp(app);
}
