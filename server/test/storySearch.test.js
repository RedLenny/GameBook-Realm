import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import jwt from 'jsonwebtoken';
import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { createAuditApp } from '../src/services/audit/app.js';
import { createDiscoveryApp } from '../src/services/discovery/app.js';
import { createRatingDao } from '../src/services/discovery/dao/ratingDao.js';
import { createStoryIndexDao } from '../src/services/discovery/dao/storyIndexDao.js';
import { createStoryApp } from '../src/services/story/app.js';
import { createServiceClient } from '../src/shared/serviceClient.js';
import { newId } from '../src/shared/db.js';

// story/search (UC Search Stories): Petr hledá v katalogu publikovaných příběhů.
const token = 'story-search-test-service';
const sessionSecret = 'story-search-test-session-secret';
const servers = [];
const clients = {};
let mongo, client, gateway, index, ratings;

async function serve(app) {
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}
async function service(name, factory) {
  const url = await serve(factory({ db: client.db('storySearch_' + name), token, clients }));
  clients[name] = createServiceClient({ name, url, token });
  return url;
}
const cookie = (sub) =>
  'gr_session=' +
  jwt.sign({ sub }, sessionSecret, {
    algorithm: 'HS256',
    issuer: 'gamebook-realm-gateway',
    expiresIn: '5m',
  });
function search(query = {}, { as = 'petr' } = {}) {
  const qs = new URLSearchParams(query).toString();
  return fetch(gateway + '/api/discovery/story/search' + (qs ? '?' + qs : ''), {
    headers: as ? { cookie: cookie(as) } : {},
  });
}
const names = async (res) => (await res.json()).itemList.map((item) => item.name);

async function publish(name, genre, publishedAt) {
  const id = newId().toHexString();
  await index.put({
    id,
    state: 'published',
    name,
    description: 'Popis ' + name,
    genre,
    authorId: 'jan',
    publishedAt: publishedAt.toISOString(),
  });
  return id;
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  client = await new MongoClient(mongo.getUri()).connect();
  index = createStoryIndexDao(client.db('storySearch_discovery'));
  ratings = createRatingDao(client.db('storySearch_discovery'));
  await service('audit', createAuditApp);
  await service('story', createStoryApp);
  await service('discovery', createDiscoveryApp);
  gateway = await serve(createApp({ clients, sessionConfig: { sessionSecret } }));

  await publish('Ztracený důkaz', 'Detektivka', new Date('2026-11-01'));
  await publish('Ztracený poklad', 'Dobrodružství', new Date('2026-11-02'));
  await publish('Poslední vlak', 'Detektivka', new Date('2026-11-03'));
  // Koncept ani smazaný příběh se v katalogu nikdy neobjeví.
  const deleted = await publish('Ztracený čas', 'Detektivka', new Date('2026-11-04'));
  await index.remove(deleted);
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

test('story/search without criteria lists all published stories, newest first', async () => {
  const res = await search();
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(
    body.itemList.map((item) => item.name),
    ['Poslední vlak', 'Ztracený poklad', 'Ztracený důkaz'],
  );
  assert.deepEqual(body.pageInfo, { pageIndex: 0, pageSize: 20, total: 3 });
  assert.deepEqual(body.uuAppErrorMap, {});
  assert.deepEqual(Object.keys(body.itemList[0]).sort(), [
    'averageRating',
    'description',
    'genre',
    'id',
    'name',
    'publishedAt',
    'ratingCount',
    'state',
  ]);
});

test('story/search matches part of the name case-insensitively', async () => {
  assert.deepEqual(await names(await search({ query: 'ztracený' })), ['Ztracený poklad', 'Ztracený důkaz']);
  assert.deepEqual(await names(await search({ query: ' DŮKAZ ' })), ['Ztracený důkaz']);
});

test('story/search combines title and genre before paging and lists published genres only', async () => {
  const res = await search({ query: 'Ztracený', genre: 'Detektivka', includeGenres: 'true' });
  const body = await res.json();
  assert.deepEqual(
    body.itemList.map((item) => item.name),
    ['Ztracený důkaz'],
  );
  assert.deepEqual(body.genreList, ['Detektivka', 'Dobrodružství']);
  assert.deepEqual(body.uuAppErrorMap, {});
  const filtered = await (await search({ genre: 'Detektivka', pageSize: 1, pageIndex: 1 })).json();
  assert.deepEqual(
    filtered.itemList.map((item) => item.name),
    ['Ztracený důkaz'],
  );
  assert.equal(filtered.pageInfo.total, 2);
  assert.deepEqual(await names(await search({ genre: 'Neznámý' })), []);
  assert.equal((await search({ genre: 'x'.repeat(51) })).status, 400);
});

test('story/search treats blank criteria as no filter', async () => {
  assert.equal((await names(await search({ query: '   ' }))).length, 3);
});

test('story/search takes the name literally, not as a pattern', async () => {
  assert.deepEqual(await names(await search({ query: '.*' })), []);
});

test('story/search returns an empty list when nothing matches', async () => {
  const res = await search({ query: 'neexistuje' });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.itemList, []);
  assert.equal(body.pageInfo.total, 0);
});

test('story/search paginates', async () => {
  const body = await (await search({ pageIndex: '1', pageSize: '2' })).json();
  assert.deepEqual(
    body.itemList.map((item) => item.name),
    ['Ztracený důkaz'],
  );
  assert.deepEqual(body.pageInfo, { pageIndex: 1, pageSize: 2, total: 3 });
});

test('story/search includes the average rating and count', async () => {
  const [story] = (await (await search({ query: 'Poslední' })).json()).itemList;
  await ratings.create({ storyId: story.id, playerId: 'petr', playthroughId: newId().toHexString(), stars: 4 });
  await ratings.create({ storyId: story.id, playerId: 'eva', playthroughId: newId().toHexString(), stars: 5 });
  const [rated] = (await (await search({ query: 'Poslední' })).json()).itemList;
  assert.equal(rated.ratingCount, 2);
  assert.equal(rated.averageRating, 4.5);
});

test('story/search validates dtoIn and requires a session', async () => {
  for (const query of [{ query: 'x'.repeat(121) }, { pageSize: '0' }, { pageSize: '101' }, { pageIndex: '-1' }]) {
    const res = await search(query);
    assert.equal(res.status, 400);
    assert.equal((await res.json()).code, 'invalidDtoIn');
  }
  const anonymous = await search({}, { as: null });
  assert.equal(anonymous.status, 401);
  assert.equal((await anonymous.json()).code, 'NOT_AUTHENTICATED');
});

test('story/search is read-only: it writes nothing to the audit log', async () => {
  const before = await client.db('storySearch_audit').collection('auditLog').countDocuments();
  await search({ query: 'Ztracený' });
  assert.equal(await client.db('storySearch_audit').collection('auditLog').countDocuments(), before);
});
