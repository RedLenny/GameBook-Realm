import { Box, Pagination } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import QueryState from '../components/QueryState.jsx';
import { useApi } from '../uve/ApiContext.jsx';
import { readPageIndex, usePageCount } from '../uve/pagination.js';
import { playthroughListKey } from './queries.js';

const PAGE_SIZE = 50;
const address = (state, number) => ({
  ...(state === 'finished' && { state }),
  ...(number > 1 && { page: String(number) }),
});

// The URL uses one-based pages. Each tab gets its own query and starts on page one.
export default function PlaythroughList({ state, loadingLabel, errorTitle, empty, children }) {
  const { api } = useApi();
  const [params, setParams] = useSearchParams();
  const pageIndex = readPageIndex(params);
  const list = useQuery({
    queryKey: [...playthroughListKey, state, pageIndex],
    queryFn: ({ signal }) => api.playthroughList({ state, pageIndex, pageSize: PAGE_SIZE }, { signal }),
  });
  const pageCount = usePageCount(list, PAGE_SIZE);

  return (
    <QueryState query={list} loadingLabel={loadingLabel} errorTitle={errorTitle}>
      {({ itemList }) =>
        itemList.length === 0 ? (
          empty
        ) : (
          <>
            <Box sx={{ display: 'grid', gap: 1.5 }}>{children(itemList, pageIndex)}</Box>
            {pageCount > 1 && (
              <Pagination
                count={pageCount}
                page={pageIndex + 1}
                aria-label="Stránky hraní"
                onChange={(_event, value) => setParams(address(state, value))}
                sx={{ mt: 3, display: 'flex', justifyContent: 'center' }}
              />
            )}
          </>
        )
      }
    </QueryState>
  );
}
