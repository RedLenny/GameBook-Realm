import { setTimeout as delay } from 'node:timers/promises';
import { services, serviceHost, serviceToken } from './config.js';
import { listen } from './shared/listen.js';
import { serviceDatabase } from './shared/db.js';
import { createStoryApp } from './services/story/app.js';
import { createGameplayApp } from './services/gameplay/app.js';
import { createDiscoveryApp } from './services/discovery/app.js';
import { createAuditApp } from './services/audit/app.js';
import { createServiceClients } from './shared/serviceClients.js';
import { createStoryIndexDao } from './services/discovery/dao/storyIndexDao.js';
import { startIndexSync } from './services/discovery/syncIndex.js';

const factories = {
  story: createStoryApp,
  gameplay: createGameplayApp,
  discovery: createDiscoveryApp,
  audit: createAuditApp,
};
const name = process.argv[2];
if (!Object.hasOwn(factories, name)) {
  console.error('Usage: node src/run-service.js <story|gameplay|discovery|audit>');
  process.exit(1);
}
const db = serviceDatabase(name);
const clients = createServiceClients();
const app = factories[name]({ db, clients });
const server = listen(app, {
  name,
  port: services[name].port,
  host: serviceHost,
  onClose: () => db.client.close(),
});

// Health remains available while MongoDB starts. A failed initial connection
// closes the driver's topology, so retry connect() explicitly on the same client.
server.once('listening', async () => {
  let retryMs = 1000;
  while (server.listening) {
    try {
      await db.client.connect();
      break;
    } catch (error) {
      if (!server.listening) return;
      console.warn(`[${name}] MongoDB connection failed, retrying in ${retryMs} ms`, error.name);
      await delay(retryMs, undefined, { ref: false });
      retryMs = Math.min(retryMs * 2, 30000);
    }
  }
  if (server.listening && serviceToken) {
    for (const job of app.locals.jobs) {
      server.once('close', job.stop);
      job.schedule(0);
    }
  }
  if (server.listening && name === 'discovery' && serviceToken) {
    const stopSync = startIndexSync(createStoryIndexDao(db), clients.story);
    server.once('close', stopSync);
  }
});
