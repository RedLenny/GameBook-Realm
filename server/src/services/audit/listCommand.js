import { z } from 'zod';
import { commandInput, objectIdInput, pagingInput } from '../../shared/commandInput.js';
import { AppError, asyncHandler } from '../../shared/errors.js';
import { gatewayPlayer } from '../../shared/internalAuth.js';
import { createAuditRecordDao } from './dao/auditRecordDao.js';

const OPERATION = 'audit/list';
// Limity podle auditLogSchema (Limit List): maxPageSize 100. Výchozí pageSize 20 jako u ostatních seznamů.
export const auditListLimits = Object.freeze({ defaultPageSize: 20, maxPageSize: 100 });
const paging = pagingInput(auditListLimits.defaultPageSize);
const text = z.string().trim().min(1).max(200);

// Filtr podle DAO metody list (Persistence Layer): actorId, storyId, entityType, result. Vše nepovinné.
export const auditListSchema = paging.extend({
  pageInfo: paging.optional(),
  actorId: text.optional(),
  storyId: objectIdInput.optional(),
  entityType: z.enum(['story', 'scene', 'decision', 'playthrough', 'rating', 'profile']).optional(),
  result: z.enum(['success', 'denied', 'error']).optional(),
});

// GET /api/audit/audit/list (přes gateway), profil Authorities.
// Jen čtení: stránkovaný seznam záznamů audit logu od nejnovějších. Samo čtení se neaudituje.
// Profil ověřuje gateway (requireProfile) a služba ještě jednou z x-player-profiles,
// aby audit log nešel přečíst ani při chybně nastavené gateway.
export function mountAuditList(router, db, token) {
  const records = createAuditRecordDao(db);
  router.get(
    '/audit/list',
    gatewayPlayer(token),
    (req, _res, next) => {
      if (!req.playerProfiles.includes('Authorities')) {
        return next(
          new AppError(403, 'userNotAuthorized', 'Pro čtení audit logu nemáte oprávnění.', {
            requiredProfile: 'Authorities',
          }),
        );
      }
      next();
    },
    commandInput(auditListSchema, 'query'),
    asyncHandler(async (req, res) => {
      const { actorId, storyId, entityType, result } = req.dtoIn;
      const { pageIndex, pageSize } = req.dtoIn.pageInfo ?? req.dtoIn;
      try {
        const { items, total } = await records.list({ actorId, storyId, entityType, result }, { pageIndex, pageSize });
        res.json({ itemList: items, pageInfo: { pageIndex, pageSize, total }, uuAppErrorMap: req.uuAppErrorMap });
      } catch (error) {
        console.error({ requestId: req.requestId, operation: OPERATION, error: error.message });
        throw new AppError(500, 'auditListFailed', 'Audit log se nepodařilo načíst. Zkuste to prosím znovu.');
      }
    }),
  );
}
