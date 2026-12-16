import { timingSafeEqual } from 'node:crypto';
import { AppError } from './errors.js';

export function internalAuth(token, { required = false } = {}) {
  return (req, _res, next) => {
    if (!token) {
      if (required) return next(new AppError(503, 'SERVICE_AUTH_NOT_CONFIGURED', 'Chybí servisní token'));
      return next();
    }
    const expected = Buffer.from(token);
    const actual = Buffer.from(req.get('x-service-token') || '');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      return next(new AppError(401, 'INVALID_SERVICE_TOKEN', 'Neplatné přihlašovací údaje služby'));
    }
    next();
  };
}

const PROFILES = ['Users', 'Authorities'];

// Profiles from the gateway. Unknown values are ignored; every signed-in user has Users,
// even when the header is missing (calls without profiles, e.g. from older tests).
export function parsePlayerProfiles(header) {
  const values =
    typeof header === 'string'
      ? header
          .slice(0, 200)
          .split(',')
          .map((item) => item.trim())
      : [];
  return PROFILES.filter((profile) => profile === 'Users' || values.includes(profile));
}

const MAX_NAME_LENGTH = 200;
// eslint-disable-next-line no-control-regex -- strip ASCII control characters from the name in the audit log
const controlCharacters = /[\u0000-\u001f\u007f]/g;

// Name of the signed-in user from the gateway (URI-encoded x-player-name). A missing or
// invalid header falls back to the player id, so actorName in the audit log is never empty.
export function parsePlayerName(header, playerId) {
  if (typeof header !== 'string' || !header) return playerId;
  let name;
  try {
    name = decodeURIComponent(header.slice(0, MAX_NAME_LENGTH * 9));
  } catch {
    return playerId;
  }
  name = name.replace(controlCharacters, ' ').trim().slice(0, MAX_NAME_LENGTH).trim();
  return name || playerId;
}

// Only the gateway supplies these headers, after verifying the signed session.
export function gatewayPlayer(token) {
  return [
    internalAuth(token, { required: true }),
    (req, _res, next) => {
      const playerId = req.get('x-player-id');
      if (!playerId || !/^[a-zA-Z0-9_-]{1,200}$/.test(playerId)) {
        return next(new AppError(401, 'NOT_AUTHENTICATED', 'Nejste přihlášen.'));
      }
      req.playerId = playerId;
      req.playerProfiles = parsePlayerProfiles(req.get('x-player-profiles'));
      req.playerName = parsePlayerName(req.get('x-player-name'), playerId);
      next();
    },
  ];
}
