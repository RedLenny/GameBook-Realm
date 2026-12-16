import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { initDatabase } from '../src/db/init.js';
import { serverDir } from '../src/environment.js';
import { port, services } from '../src/config.js';

// Databáze patří jedinému klonu. Port přidělí systém, data mezi spuštěními zůstanou.
export async function startDemo(env) {
  const dbPath = join(serverDir, '.mongo-data', 'demo');
  mkdirSync(dbPath, { recursive: true });
  const mongo = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1', storageEngine: 'wiredTiger', dbPath } });
  const stop = () => mongo.stop({ doCleanup: false });
  const uri = mongo.getUri();
  const client = new MongoClient(uri);
  const dbName = (name) => 'gamebook_demo_' + name;
  try {
    await client.connect();
    const first = !(await client.db(dbName('story')).listCollections({ name: 'stories' }).hasNext());
    await initDatabase(client, { dbName, seed: first });
  } catch (error) {
    await stop();
    throw error;
  } finally {
    await client.close();
  }

  const uiPort = env.CLIENT_PORT || '5173';
  Object.assign(env, {
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    SERVICE_HOST: '127.0.0.1',
    CORS_ORIGIN: `http://localhost:${uiPort},http://127.0.0.1:${uiPort}`,
    PROXY_TARGET: `http://127.0.0.1:${port}`,
    VITE_API_URL: '',
    VITE_LOCAL_DEMO: 'true',
    MONGODB_URI: uri,
    MONGODB_DB_PREFIX: 'gamebook_demo',
    SESSION_SECRET: randomBytes(32).toString('hex'),
    AUTHORITIES: 'demo-moderator',
    AUTHORITIES_EMAILS: '',
  });
  for (const [name, service] of Object.entries(services)) {
    env[name.toUpperCase() + '_SERVICE_URL'] = 'http://127.0.0.1:' + service.port;
  }
  console.log('[demo] Místní MongoDB a testovací účty. Data zůstávají v server/.mongo-data/demo.');
  return stop;
}
