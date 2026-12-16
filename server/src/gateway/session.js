import cookieParser from 'cookie-parser';
import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { authorities as defaultAuthorities, googleAuth } from '../config.js';
import { AppError } from '../shared/errors.js';

/**
 * Token verification and profile resolution (Authorities / Users).
 *
 * The gateway verifies the session cookie on every request and resolves the user's profiles.
 * Services receive the id, the profiles and the name in the x-player-id, x-player-profiles
 * and x-player-name headers (the name is URI-encoded, HTTP headers allow only ASCII)
 * (only the gateway sets them, see proxyToService and gatewayPlayer).
 *
 *   GET  /api/auth/me      signed-in user: { id, name, email, picture, profileList, sessionExpiresAt }
 *                          401 NOT_AUTHENTICATED when the session is missing, invalid or expired
 *   POST /api/auth/logout  clears the session and returns 204
 *   A tab expecting another account gets 401 SESSION_CHANGED without clearing the cookie.
 *
 * Both commands also work without Google configuration (SESSION_SECRET is enough),
 * so they can be used with a session from `npm run dev:session`.
 */

export const SESSION_COOKIE = 'gr_session';
export const SESSION_ISSUER = 'gamebook-realm-gateway';
export const PROFILES = Object.freeze(['Users', 'Authorities']);
const SUBJECT = /^[a-zA-Z0-9_-]{1,200}$/;

// Token verification: HS256 signature, issuer, expiry and the format of the user id.
export function verifySessionToken(token, sessionSecret) {
  if (typeof token !== 'string' || !token || !sessionSecret) return null;
  try {
    const claims = jwt.verify(token, sessionSecret, { issuer: SESSION_ISSUER, algorithms: ['HS256'] });
    if (typeof claims.sub !== 'string' || !SUBJECT.test(claims.sub)) return null;
    return claims;
  } catch {
    return null;
  }
}

// Profile resolution: every signed-in user has Users, accounts listed in AUTHORITIES or AUTHORITIES_EMAILS also Authorities.
// Profiles are resolved on every request, so a change of AUTHORITIES applies without a new login.
export function resolveProfiles(claims, authorities = defaultAuthorities) {
  const email = typeof claims.email === 'string' ? claims.email.toLowerCase() : null;
  const isAuthority = authorities.subjects.has(claims.sub) || (email !== null && authorities.emails.has(email));
  return isAuthority ? ['Users', 'Authorities'] : ['Users'];
}

function sessionUser(claims, authorities) {
  return {
    id: claims.sub,
    name: typeof claims.name === 'string' ? claims.name : null,
    email: typeof claims.email === 'string' ? claims.email : null,
    picture: typeof claims.picture === 'string' ? claims.picture : null,
    profileList: resolveProfiles(claims, authorities),
    sessionExpiresAt: typeof claims.exp === 'number' ? new Date(claims.exp * 1000).toISOString() : null,
  };
}

function cookieOptions(config) {
  return { httpOnly: true, sameSite: 'lax', secure: Boolean(config.secureCookies) };
}

/**
 * Middleware for commands that need a signed-in user.
 * Sets req.user and, for the proxy, req.authenticatedPlayerId, req.authenticatedProfiles
 * and req.authenticatedPlayerName.
 * Clears an invalid or expired cookie so that the browser stops sending it.
 */
export function createSessionMiddleware({
  config = googleAuth,
  authorities = defaultAuthorities,
  required = true,
} = {}) {
  const parse = cookieParser();
  return [
    parse,
    (req, res, next) => {
      res.set('Cache-Control', 'private, no-store');
      const token = req.cookies?.[SESSION_COOKIE];
      const claims = verifySessionToken(token, config.sessionSecret);
      if (!claims) {
        if (token) res.clearCookie(SESSION_COOKIE, cookieOptions(config));
        if (required) return next(new AppError(401, 'NOT_AUTHENTICATED', 'Nejste přihlášen.'));
        return next();
      }
      // The cookie is shared by tabs. A stale tab may reject a changed account, never select one.
      const expected = req.get('x-session-user');
      if (expected && expected !== claims.sub) {
        return next(new AppError(401, 'SESSION_CHANGED', 'V jiné záložce se změnil přihlášený uživatel.'));
      }
      req.user = sessionUser(claims, authorities);
      req.authenticatedPlayerId = req.user.id;
      req.authenticatedProfiles = req.user.profileList;
      // Jméno ze session (Google profil); služby ho zapisují do audit logu jako actorName.
      req.authenticatedPlayerName = req.user.name;
      next();
    },
  ];
}

// For commands limited to one profile, e.g. audit/list for Authorities only.
// Must be used after createSessionMiddleware.
export function requireProfile(profile) {
  if (!PROFILES.includes(profile)) throw new Error(`Unknown profile: ${profile}`);
  return (req, _res, next) => {
    if (!req.user) return next(new AppError(401, 'NOT_AUTHENTICATED', 'Nejste přihlášen.'));
    if (!req.user.profileList.includes(profile)) {
      return next(
        new AppError(403, 'userNotAuthorized', 'Pro tuto akci nemáte oprávnění.', { requiredProfile: profile }),
      );
    }
    next();
  };
}

export function createSessionRouter({ config = googleAuth, authorities = defaultAuthorities } = {}) {
  const router = Router();

  router.get('/me', createSessionMiddleware({ config, authorities }), (req, res) => {
    res.json(req.user);
  });

  router.post('/logout', createSessionMiddleware({ config, authorities, required: false }), (_req, res) => {
    res.set('Cache-Control', 'private, no-store');
    res.clearCookie(SESSION_COOKIE, cookieOptions(config));
    res.status(204).end();
  });

  return router;
}
