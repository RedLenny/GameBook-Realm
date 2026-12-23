import { once } from 'node:events';
import { after, before } from 'node:test';
import jwt from 'jsonwebtoken';
import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { parseAuthorities } from '../../src/config.js';
import { initDatabase } from '../../src/db/init.js';
import { createAuditApp } from '../../src/services/audit/app.js';
import { createDiscoveryApp } from '../../src/services/discovery/app.js';
import { createGameplayApp } from '../../src/services/gameplay/app.js';
import { createStoryApp } from '../../src/services/story/app.js';
import { createServiceClient } from '../../src/shared/serviceClient.js';

// Shared harness for the BE command tests (Sprint 2 testing tasks).
// Starts MongoDB in memory, the four services and the gateway, the same way the stack runs:
// every call goes through the gateway with a signed session cookie.
//
//   const stack = useStack('sceneDelete');
//   const res = await stack.post('/api/stories/scene/delete', { id }, { as: 'jan' });
//
// User 'moderator' has the Authorities profile, everyone else only Users.

const factories = {
  audit: createAuditApp,
  story: createStoryApp,
  gameplay: createGameplayApp,
  discovery: createDiscoveryApp,
};
export const MODERATOR = 'moderator';

export function useStack(prefix, { seed = true, serveClient = false } = {}) {
  const token = `${prefix}-test-service`;
  const sessionSecret = `${prefix}-test-session-secret-0123456789`;
  const servers = [];
  const clients = {};
  const stack = { token, sessionSecret, clients, urls: {} };
  let mongo, client;

  stack.db = (service) => client.db(`${prefix}_${service}`);
  stack.auditLog = () => stack.db('audit').collection('auditLog');
  stack.cookie = (sub, claims = {}) =>
    'gr_session=' +
    jwt.sign({ sub, name: sub, ...claims }, sessionSecret, {
      algorithm: 'HS256',
      issuer: 'gamebook-realm-gateway',
      expiresIn: '5m',
    });
  stack.serve = async (app) => {
    const server = app.listen(0, '127.0.0.1');
    servers.push(server);
    for (const job of app.locals?.jobs ?? []) server.once('close', job.stop);
    await once(server, 'listening');
    return 'http://127.0.0.1:' + server.address().port;
  };
  const headers = (as, body) => ({
    ...(body !== undefined && { 'content-type': 'application/json' }),
    ...(as && { cookie: stack.cookie(as) }),
  });
  stack.post = (path, body, { as = 'jan' } = {}) =>
    fetch(stack.gateway + path, {
      method: 'POST',
      headers: headers(as, body),
      body: JSON.stringify(body),
    });
  stack.get = (path, query = {}, { as = 'jan' } = {}) =>
    fetch(`${stack.gateway}${path}?${new URLSearchParams(query)}`, { headers: headers(as) });
  // Silences the expected console.error output of failure scenarios.
  stack.quietly = async (fn) => {
    const original = console.error;
    console.error = () => {};
    try {
      return await fn();
    } finally {
      console.error = original;
    }
  };

  before(async () => {
    mongo = await MongoMemoryServer.create();
    client = await new MongoClient(mongo.getUri()).connect();
    stack.daos = await initDatabase(client, { seed, dbName: (name) => `${prefix}_${name}` });
    for (const [name, factory] of Object.entries(factories)) {
      const url = await stack.serve(factory({ db: stack.db(name), token, clients }));
      stack.urls[name] = url;
      clients[name] = createServiceClient({ name, url, token });
    }
    stack.gateway = await stack.serve(
      createApp({
        clients,
        serveClient,
        sessionConfig: { sessionSecret },
        authorities: parseAuthorities(MODERATOR),
      }),
    );
  });
  after(async () => {
    await Promise.all(
      servers.map(
        (server) =>
          new Promise((resolve) => {
            server.close(resolve);
            server.closeAllConnections();
          }),
      ),
    );
    await client?.close();
    await mongo?.stop();
  });
  return stack;
}

export async function expectError(res, status, code, details) {
  const body = await res.json();
  if (res.status !== status || body.code !== code) {
    throw new Error(`Expected ${status} ${code}, got ${res.status} ${JSON.stringify(body)}`);
  }
  if (details !== undefined) {
    const { deepStrictEqual } = await import('node:assert/strict');
    deepStrictEqual(body.details, details);
  }
  return body;
}

export async function expectOk(res, status = 200) {
  const body = await res.json();
  if (res.status !== status) throw new Error(`Expected ${status}, got ${res.status} ${JSON.stringify(body)}`);
  return body;
}
