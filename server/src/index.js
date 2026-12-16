import { createApp } from './app.js';
import { authorities, port, gatewayHost, serveClient, serviceToken } from './config.js';
import { startProfileAudit } from './gateway/profileAudit.js';
import { createServiceClients } from './shared/serviceClients.js';
import { listen } from './shared/listen.js';

const clients = createServiceClients();
const authRouter = process.argv.includes('--local-demo')
  ? (await import('../scripts/demo-auth.mjs')).createDemoRouter(clients)
  : undefined;
const server = listen(createApp({ serveClient, clients, authRouter }), { name: 'gateway', port, host: gatewayHost });
if (serviceToken) {
  server.once('listening', () => server.once('close', startProfileAudit(clients.audit, authorities)));
}
