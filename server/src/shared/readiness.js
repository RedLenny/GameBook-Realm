import { AppError, asyncHandler } from './errors.js';

export function readiness(name, dependencies, clients) {
  return asyncHandler(async (req, res) => {
    // The launcher needs to check HTTP startup even while MongoDB is still connecting.
    const path = name === 'gateway' && req.query.database === 'true' ? '/internal/database' : '/internal/health';
    const checks = await Promise.all(
      dependencies.map(async (dependency) => {
        try {
          const result = await clients[dependency].request(path, { requestId: req.requestId });
          if (result?.status !== 'ok' || result.service !== dependency) {
            return [dependency, { status: 'unavailable', code: 'INVALID_SERVICE_RESPONSE' }];
          }
          return [dependency, { status: 'ok' }];
        } catch (error) {
          return [dependency, { status: 'unavailable', code: error.code || 'SERVICE_UNAVAILABLE' }];
        }
      }),
    );
    const services = Object.fromEntries(checks);
    if (checks.some(([, result]) => result.status !== 'ok')) {
      throw new AppError(503, 'DEPENDENCY_UNAVAILABLE', 'Některé služby nejsou dostupné', services);
    }
    res.json({ status: 'ok', service: name, services });
  });
}
