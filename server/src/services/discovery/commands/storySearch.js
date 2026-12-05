import { z } from 'zod';
import { commandInput, pagingInput } from '../../../shared/commandInput.js';
import { AppError, asyncHandler } from '../../../shared/errors.js';
import { gatewayPlayer } from '../../../shared/internalAuth.js';

const OPERATION = 'story/search';
// Limity podle Application Modelu (Command searchStories): query max. 120 znaků, pageSize 1–100 (výchozí 20).
export const searchLimits = Object.freeze({ maxQueryLength: 120, defaultPageSize: 20 });
const paging = pagingInput(searchLimits.defaultPageSize);

// Hledaný výraz se ořízne. Prázdný výraz (i samé mezery) nefiltruje a vrátí výchozí seznam publikovaných příběhů.
export const storySearchSchema = paging.extend({
  pageInfo: paging.optional(),
  query: z.string().trim().max(searchLimits.maxQueryLength).default(''),
});

// Do dtoOut patří jen pole katalogu z Application Modelu.
const catalogueItem = ({ id, name, description, genre, state, publishedAt, averageRating, ratingCount }) => ({
  id, name, description, genre, state, publishedAt, averageRating, ratingCount,
});

// GET /api/discovery/story/search (přes gateway), profily Users a Authorities.
// Jen čtení: hledá v katalogu publikovaných příběhů, koncepty se nikdy nevrátí. Nic se neauditují.
// Prázdný výsledek není chyba (itemList = [], pageInfo.total = 0).
export function mountStorySearch(router, { index, token }) {
  router.get('/story/search', gatewayPlayer(token), commandInput(storySearchSchema, 'query'),
    asyncHandler(async (req, res) => {
      const { query } = req.dtoIn;
      const { pageIndex, pageSize } = req.dtoIn.pageInfo ?? req.dtoIn;
      try {
        const { items, total } = await index.searchByName(query, { pageIndex, pageSize });
        res.json({
          itemList: items.map(catalogueItem),
          pageInfo: { pageIndex, pageSize, total },
          uuAppErrorMap: req.uuAppErrorMap,
        });
      } catch (error) {
        console.error({ requestId: req.requestId, operation: OPERATION, error: error.message });
        throw new AppError(500, 'storySearchFailed', 'Příběhy se nepodařilo vyhledat. Zkuste to prosím znovu.');
      }
    }));
}
