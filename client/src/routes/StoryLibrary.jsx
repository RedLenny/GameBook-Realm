import { Box, LinearProgress, Pagination, Typography } from '@mui/material';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import ErrorMessage from '../components/ErrorMessage.jsx';
import Loading from '../components/Loading.jsx';
import PageHeader from '../components/PageHeader.jsx';
import StoryList from '../components/StoryList.jsx';
import StorySearchBar, { maxSearchLength } from '../components/StorySearchBar.jsx';
import { storySearchListKey } from '../playthrough/queries.js';
import { useApi } from '../uve/ApiContext.jsx';
import { readPageIndex, usePageCount } from '../uve/pagination.js';

// Limits of the searchStories command (Application Model): query up to 120 characters, 20 stories per page.
export const MAX_QUERY_LENGTH = maxSearchLength;
export const PAGE_SIZE = 20;
const DEBOUNCE_MS = 300;

export const storySearchKey = (query, pageIndex, genre = '') => [...storySearchListKey, query, pageIndex, genre];

// Story Library (BUC Search Stories): search of published stories by name, results as cards that open
// the story detail. Query and page live in the URL (?q=…&page=…), so a search can be shared and Back works.
// An empty query lists all published stories; an empty result is a message, not an error.
export default function StoryLibrary() {
  const { api } = useApi();
  const [params, setParams] = useSearchParams();
  const query = (params.get('q') ?? '').trim().slice(0, MAX_QUERY_LENGTH);
  const genre = (params.get('genre') ?? '').trim().slice(0, 50);
  const pageIndex = readPageIndex(params);
  // A new query starts on the first page; the field follows the URL (Back, links) by itself.
  const filter = (q, selected) => ({ ...(q && { q }), ...(selected && { genre: selected }) });
  const onSearch = (next) => setParams(filter(next, genre), { replace: true });
  const onGenreChange = (next) => setParams(filter(query, next));

  const search = useQuery({
    queryKey: storySearchKey(query, pageIndex, genre),
    queryFn: ({ signal }) =>
      api.storySearch(
        {
          query,
          ...(genre && { genre }),
          pageIndex,
          pageSize: PAGE_SIZE,
        },
        { signal, includeGenres: true },
      ),
    placeholderData: keepPreviousData,
  });

  const total = search.data?.pageInfo.total ?? 0;
  const pageCount = usePageCount(search, PAGE_SIZE);
  const goToPage = (_event, page) => {
    const next = filter(query, genre);
    if (page > 1) next.page = String(page);
    setParams(next);
  };

  return (
    <>
      <PageHeader title="Katalog příběhů" meta="Vyhledávání publikovaných příběhů podle názvu a žánru" />
      <Box sx={{ mb: 1 }}>
        <StorySearchBar
          value={query}
          onSearch={onSearch}
          delay={DEBOUNCE_MS}
          genre={genre}
          genreList={search.data?.genreList}
          onGenreChange={onGenreChange}
        />
      </Box>
      <Box sx={{ height: 4, mb: 2 }}>
        {search.isFetching && !search.isPending && <LinearProgress aria-label="Hledám" />}
      </Box>

      {search.isPending && <Loading label="Hledám příběhy…" />}
      {search.isError && (
        <ErrorMessage error={search.error} title="Příběhy se nepodařilo vyhledat" onRetry={() => search.refetch()} />
      )}
      {search.data && !search.isError && (
        <>
          <Typography color="text.secondary" sx={{ mb: 2 }} role="status">
            {total === 0
              ? query
                ? `Pro „${query}“ jsme nenašli žádný příběh.`
                : genre
                  ? 'V tomto žánru jsme nenašli žádný příběh.'
                  : 'Zatím tu není žádný publikovaný příběh.'
              : `Nalezeno příběhů: ${total}`}
          </Typography>
          {search.data.itemList.length > 0 && <StoryList storyList={search.data.itemList} variant="catalog" />}
          {pageCount > 1 && (
            <Pagination
              count={pageCount}
              page={pageIndex + 1}
              onChange={goToPage}
              sx={{ mt: 3, display: 'flex', justifyContent: 'center' }}
            />
          )}
        </>
      )}
    </>
  );
}
