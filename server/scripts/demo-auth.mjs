import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { corsOrigins, environmentSource, gatewayHost, googleAuth, mongoDbPrefix, mongoUri } from '../src/config.js';
import { SESSION_COOKIE, SESSION_ISSUER } from '../src/gateway/session.js';
import { AUTHOR_ID } from '../src/seed/ztracenyDukaz.js';
import { createAuditClient } from '../src/shared/auditClient.js';
import { AppError } from '../src/shared/errors.js';

const accounts = {
  jan: { sub: AUTHOR_ID, name: 'Jan' },
  petr: { sub: '100000000000000000002', name: 'Petr' },
  moderator: { sub: 'demo-moderator', name: 'Správce' },
};

// Pouze pro místní vývoj bez klíče, s vlastní databází a klíčem session pro tento běh.
export function createDemoRouter(clients) {
  if (
    process.env.NODE_ENV !== 'development' ||
    environmentSource !== 'locked' ||
    gatewayHost !== '127.0.0.1' ||
    mongoDbPrefix !== 'gamebook_demo' ||
    !/^mongodb:\/\/127\.0\.0\.1:\d+\/$/.test(mongoUri) ||
    googleAuth.clientId ||
    googleAuth.clientSecret ||
    googleAuth.sessionSecret.length < 32
  )
    throw new Error('Testovací účty vyžadují izolovanou místní databázi.');
  const router = Router();
  const audit = createAuditClient(clients.audit, 'gateway');
  router.post('/demo', (req, res, next) => {
    if (!corsOrigins.includes(req.get('origin')) || !req.is('application/json')) {
      return next(new AppError(403, 'userNotAuthorized', 'Přihlaste se z místní aplikace.'));
    }
    const account = req.body?.account;
    if (typeof account !== 'string' || !Object.hasOwn(accounts, account)) {
      return next(new AppError(400, 'invalidDtoIn', 'Neznámý testovací účet.'));
    }
    const user = accounts[account];
    const session = jwt.sign(user, googleAuth.sessionSecret, {
      algorithm: 'HS256',
      issuer: SESSION_ISSUER,
      expiresIn: '8h',
    });
    res.cookie(SESSION_COOKIE, session, { httpOnly: true, sameSite: 'lax', maxAge: 8 * 60 * 60 * 1000 });
    void audit
      .record(
        {
          type: 'auth.login',
          entityId: user.sub,
          data: { method: 'demo', outcome: 'success' },
        },
        { requestId: req.requestId },
      )
      .catch((error) => console.error({ operation: 'demo/login', code: error.code }));
    res.status(204).end();
  });
  return router;
}
