import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import jwt from 'jsonwebtoken';
import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { parseAuthorities } from '../src/config.js';
import { initDatabase } from '../src/db/init.js';
import { story as seedStory } from '../src/seed/ztracenyDukaz.js';
import { createAuditApp } from '../src/services/audit/app.js';
import { createGameplayApp } from '../src/services/gameplay/app.js';
import { createStoryApp } from '../src/services/story/app.js';
import { createServiceClient } from '../src/shared/serviceClient.js';

// Profiles resolved by the gateway reach the audit log (actorProfiles).
const token = 'session-profiles-service';
const sessionSecret = 'session-profiles-secret-session-profiles';
const prefix = 'sessionprofiles_';
const servers = [];
const clients = {};
let mongo, client, gateway;

const db = (name) => client.db(prefix + name);
async function serve(app) {
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}
async function service(name, factory) {
  const url = await serve(factory({ db: db(name), token, clients }));
  clients[name] = createServiceClient({ name, url, token });
}
const cookie = (sub, email) =>
  'gr_session=' +
  jwt.sign({ sub, email, name: sub }, sessionSecret, {
    algorithm: 'HS256',
    issuer: 'gamebook-realm-gateway',
    expiresIn: '5m',
  });
const start = (sub, email) =>
  fetch(gateway + '/api/playthroughs/start', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: cookie(sub, email) },
    body: JSON.stringify({ storyId: seedStory.id }),
  });

before(async () => {
  mongo = await MongoMemoryServer.create();
  client = await new MongoClient(mongo.getUri()).connect();
  await initDatabase(client, { seed: true, dbName: (name) => prefix + name });
  await service('audit', createAuditApp);
  await service('story', createStoryApp);
  await service('gameplay', createGameplayApp);
  gateway = await serve(
    createApp({
      clients,
      sessionConfig: { sessionSecret },
      authorities: parseAuthorities('hana@example.com'),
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

test('the audit log stores the profiles resolved by the gateway', async () => {
  const asAuthority = await start('hana', 'Hana@Example.com');
  assert.equal(asAuthority.status, 201);
  const asUser = await start('ota', 'ota@example.com');
  assert.equal(asUser.status, 201);

  const records = db('audit').collection('auditLog');
  const hana = await records.findOne({ operation: 'playthrough/start', actorId: 'hana', result: 'success' });
  const ota = await records.findOne({ operation: 'playthrough/start', actorId: 'ota', result: 'success' });
  assert.deepEqual(hana.actorProfiles, ['Users', 'Authorities']);
  assert.deepEqual(ota.actorProfiles, ['Users']);
});
