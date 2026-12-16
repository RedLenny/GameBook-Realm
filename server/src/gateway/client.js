import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';

const dist = fileURLToPath(new URL('../../../client/dist/', import.meta.url));

// Optional same-origin deployment. Only Vite's hashed assets are immutable.
// A bookmark in the SPA needs the latest index.html on every new release.
export function mountClient(app) {
  const index = join(dist, 'index.html');
  if (!existsSync(index)) throw new Error('Chybí client/dist/index.html. Spusťte npm run build.');
  app.use('/assets', express.static(join(dist, 'assets'), { immutable: true, maxAge: '1y', redirect: false }));
  const images = ["'self'", 'data:', 'https://*.googleusercontent.com'];
  const policy = helmet.contentSecurityPolicy({ directives: { imgSrc: images } });
  // WebKit upgrades even loopback asset URLs when this directive is present on a local HTTP server.
  const localPolicy = helmet.contentSecurityPolicy({
    directives: { imgSrc: images, upgradeInsecureRequests: null },
  });
  app.get(
    '*',
    (req, res, next) => {
      const local = !req.secure && ['localhost', '127.0.0.1', '[::1]'].includes(req.hostname);
      (local ? localPolicy : policy)(req, res, next);
    },
    (req, res, next) => {
      // Missing API endpoints and assets must keep their normal 404 response.
      if (/^\/(api|internal|assets)(\/|$)/i.test(req.path) || !req.accepts('html')) return next();
      if (req.path !== '/index.html' && req.path.includes('.')) return next();
      res.set('Cache-Control', 'no-cache');
      res.sendFile(index);
    },
  );
}
