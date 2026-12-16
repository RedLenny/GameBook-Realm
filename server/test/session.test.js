import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { parseAuthorities } from '../src/config.js';
import {
  createSessionMiddleware,
  requireProfile,
  resolveProfiles,
  verifySessionToken,
} from '../src/gateway/session.js';
import { finishHttpApp, createHttpApp } from '../src/shared/httpApp.js';
import { gatewayPlayer, parsePlayerProfiles } from '../src/shared/internalAuth.js';
import { createServiceClient } from '../src/shared/serviceClient.js';
import { createServiceClients } from '../src/shared/serviceClients.js';

// Token verification and profile resolution (Authorities / Users) in the gateway.
// Story Service is replaced by a fake service that only records what it received from the gateway.
const sessionSecret = 'session-test-secret-session-test-secret';
const serviceToken = 'session-test-service-token';
const authorities = parseAuthorities('Boss@Example.com, g-authority');
const servers = [];
const received = [];
let gateway;

const sign = (claims, options = {}) =>
  jwt.sign({ email: `${claims.sub}@example.com`, name: claims.sub, ...claims }, options.secret ?? sessionSecret, {
    algorithm: 'HS256',
    issuer: 'gamebook-realm-gateway',
    expiresIn: '5m',
    ...options.jwt,
  });
const cookie = (claims, options) => `gr_session=${sign(claims, options)}`;

async function serve(app) {
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}

before(async () => {
  const fakeStory = express();
  fakeStory.use((req, res) => {
    received.push({ path: req.path, playerId: req.get('x-player-id'), profiles: req.get('x-player-profiles') });
    res.json({ ok: true });
  });
  const story = createServiceClient({ name: 'story', url: await serve(fakeStory), token: serviceToken });
  // No Google configuration: /api/auth/google answers 503, but the session works.
  gateway = await serve(
    createApp({
      clients: { ...createServiceClients(), story },
      sessionConfig: { sessionSecret, secureCookies: false },
      authorities,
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
});

const list = (headers = {}) => fetch(`${gateway}/api/stories/story/list`, { headers });
const clearsSession = (res) =>
  res.headers
    .getSetCookie()
    .some((value) => value.startsWith('gr_session=;') && /Expires=Thu, 01 Jan 1970/.test(value));

test('a valid session passes and the service receives the id and the Users profile', async () => {
  const res = await list({ cookie: cookie({ sub: 'petr' }) });
  assert.equal(res.status, 200);
  assert.deepEqual(received.at(-1), { path: '/api/stories/story/list', playerId: 'petr', profiles: 'Users' });
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
});

test('Authorities is resolved by e-mail (case-insensitive) and by Google sub', async () => {
  await list({ cookie: cookie({ sub: 'boss-sub', email: 'boss@EXAMPLE.com' }) });
  assert.equal(received.at(-1).profiles, 'Users,Authorities');
  await list({ cookie: cookie({ sub: 'g-authority', email: 'someone@example.com' }) });
  assert.equal(received.at(-1).profiles, 'Users,Authorities');
  await list({ cookie: cookie({ sub: 'petr', email: 'petr@example.com' }) });
  assert.equal(received.at(-1).profiles, 'Users');
});

test('the client cannot spoof the id or the profiles in headers', async () => {
  const res = await list({
    cookie: cookie({ sub: 'petr' }),
    'x-player-id': 'boss',
    'x-player-profiles': 'Users,Authorities',
  });
  assert.equal(res.status, 200);
  assert.deepEqual(received.at(-1), { path: '/api/stories/story/list', playerId: 'petr', profiles: 'Users' });
});

test('an invalid or expired session returns 401, clears the cookie and does not call the service', async () => {
  const invalid = {
    'other secret': cookie({ sub: 'petr' }, { secret: 'another-secret-another-secret-another' }),
    'other issuer': cookie({ sub: 'petr' }, { jwt: { issuer: 'someone-else' } }),
    expired: cookie({ sub: 'petr' }, { jwt: { expiresIn: -10 } }),
    'invalid id': cookie({ sub: '../petr' }),
    'missing id': `gr_session=${jwt.sign({ email: 'x@example.com' }, sessionSecret, { algorithm: 'HS256', issuer: 'gamebook-realm-gateway' })}`,
    unsigned: `gr_session=${jwt.sign({ sub: 'petr' }, null, { algorithm: 'none', issuer: 'gamebook-realm-gateway' })}`,
    garbage: 'gr_session=abc.def.ghi',
  };
  for (const [name, value] of Object.entries(invalid)) {
    const calls = received.length;
    const res = await list({ cookie: value });
    assert.equal(res.status, 401, name);
    assert.equal((await res.json()).code, 'NOT_AUTHENTICATED', name);
    assert.ok(clearsSession(res), `${name}: the cookie should be cleared`);
    assert.equal(received.length, calls, `${name}: the service should not be called`);
  }

  const res = await list();
  assert.equal(res.status, 401);
  assert.equal(clearsSession(res), false, 'nothing to clear without a cookie');
});

test('/api/auth/me returns the user, profiles and session expiry even without Google configuration', async () => {
  const before = Date.now();
  const res = await fetch(`${gateway}/api/auth/me`, {
    headers: { cookie: cookie({ sub: 'boss-sub', email: 'boss@example.com', name: 'Boss', picture: 'https://pic' }) },
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
  const me = await res.json();
  const { sessionExpiresAt, ...rest } = me;
  assert.deepEqual(rest, {
    id: 'boss-sub',
    name: 'Boss',
    email: 'boss@example.com',
    picture: 'https://pic',
    profileList: ['Users', 'Authorities'],
  });
  const expires = Date.parse(sessionExpiresAt);
  assert.ok(expires > before && expires <= before + 5 * 60 * 1000 + 1000);

  const google = await fetch(`${gateway}/api/auth/google`, { redirect: 'manual' });
  assert.equal(google.status, 503);
});

test('/api/auth/me without a session returns 401, logout clears the cookie', async () => {
  const me = await fetch(`${gateway}/api/auth/me`);
  assert.equal(me.status, 401);
  assert.equal((await me.json()).code, 'NOT_AUTHENTICATED');

  const logout = await fetch(`${gateway}/api/auth/logout`, {
    method: 'POST',
    headers: { cookie: cookie({ sub: 'petr' }) },
  });
  assert.equal(logout.status, 204);
  assert.ok(clearsSession(logout));
});

test('requireProfile lets through only users with the profile', async () => {
  const app = createHttpApp();
  app.get(
    '/audit',
    createSessionMiddleware({ config: { sessionSecret }, authorities }),
    requireProfile('Authorities'),
    (_req, res) => res.json({ ok: true }),
  );
  const url = await serve(finishHttpApp(app));

  const asUser = await fetch(`${url}/audit`, { headers: { cookie: cookie({ sub: 'petr' }) } });
  assert.equal(asUser.status, 403);
  const error = await asUser.json();
  assert.equal(error.code, 'userNotAuthorized');
  assert.deepEqual(error.details, { requiredProfile: 'Authorities' });

  assert.equal((await fetch(`${url}/audit`, { headers: { cookie: cookie({ sub: 'g-authority' }) } })).status, 200);
  assert.equal((await fetch(`${url}/audit`)).status, 401);
  assert.throws(() => requireProfile('Admins'), /Unknown profile/);
});

test('a service accepts profiles only from the gateway and only known values', async () => {
  const app = createHttpApp();
  app.get('/whoami', gatewayPlayer(serviceToken), (req, res) =>
    res.json({ id: req.playerId, profiles: req.playerProfiles }),
  );
  const url = await serve(finishHttpApp(app));
  const ask = (headers) =>
    fetch(`${url}/whoami`, { headers: { 'x-service-token': serviceToken, 'x-player-id': 'petr', ...headers } });

  assert.deepEqual((await (await ask({ 'x-player-profiles': 'Users,Authorities' })).json()).profiles, [
    'Users',
    'Authorities',
  ]);
  assert.deepEqual((await (await ask({})).json()).profiles, ['Users']);
  assert.deepEqual((await (await ask({ 'x-player-profiles': 'Admins, root' })).json()).profiles, ['Users']);
  const spoofed = await fetch(`${url}/whoami`, {
    headers: { 'x-player-id': 'petr', 'x-player-profiles': 'Authorities' },
  });
  assert.equal(spoofed.status, 401);

  assert.deepEqual(parsePlayerProfiles(' Authorities , Users '), ['Users', 'Authorities']);
});

test('AUTHORITIES rejects an invalid entry and verification without a secret accepts nothing', () => {
  assert.throws(() => parseAuthorities('ok@example.com, not valid'), /invalid entry/);
  assert.deepEqual(parseAuthorities(''), { emails: new Set(), subjects: new Set() });
  assert.deepEqual(resolveProfiles({ sub: 'x' }, parseAuthorities('')), ['Users']);
  assert.equal(verifySessionToken(sign({ sub: 'petr' }), ''), null);
  assert.equal(verifySessionToken(undefined, sessionSecret), null);
});

test('AUTHORITIES_EMAILS adds only email addresses and keeps the existing Google subjects', () => {
  const values = parseAuthorities('hana,Jan@EXAMPLE.com', ' jan@example.com, EVA@example.com ');
  assert.deepEqual(values, { emails: new Set(['jan@example.com', 'eva@example.com']), subjects: new Set(['hana']) });
  assert.deepEqual(resolveProfiles({ sub: 'person', email: 'eva@example.com' }, values), ['Users', 'Authorities']);
  assert.throws(() => parseAuthorities('', 'not-an-email'), /AUTHORITIES_EMAILS contains an invalid entry/);
});
