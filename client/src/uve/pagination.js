import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';

// The URL numbers pages from one. The gateway expects a zero-based, bounded pageIndex.
export function readPageIndex(params) {
  const raw = params.get('page');
  const page = Number(raw);
  return /^\d+$/.test(raw) && page >= 1 && page <= Math.floor(Number.MAX_SAFE_INTEGER / 100) ? page - 1 : 0;
}

// A saved URL may point past the end, for example after publishing the last draft
// on a page. Keep all filters and wait for the new result before correcting the URL.
export function usePageCount(query, pageSize) {
  const [params, setParams] = useSearchParams();
  const total = query.data?.pageInfo?.total;
  const pageCount = Math.max(1, Math.ceil((total ?? 0) / pageSize));
  const settled = query.isSuccess && !query.isPlaceholderData && !query.isFetching && total != null;
  useEffect(() => {
    if (!settled || readPageIndex(params) < pageCount) return;
    const next = new URLSearchParams(params);
    if (pageCount > 1) next.set('page', String(pageCount));
    else next.delete('page');
    setParams(next, { replace: true });
  }, [pageCount, params, setParams, settled]);
  return pageCount;
}
