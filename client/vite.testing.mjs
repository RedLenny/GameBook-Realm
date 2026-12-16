import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// Tests only call ssrLoadModule. Transform JSX without starting the browser dependency
// optimizer, which would let parallel workers overwrite each other's Vite cache.
export function createTestServer() {
  return createServer({
    root: fileURLToPath(new URL('.', import.meta.url)),
    configFile: false,
    oxc: { jsx: { runtime: 'automatic' } },
    optimizeDeps: { noDiscovery: true },
    appType: 'custom',
    logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, watch: null },
  });
}
