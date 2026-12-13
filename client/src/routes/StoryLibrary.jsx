import { useEffect, useState } from 'react';
import {
  Box, Card, CardActionArea, CardContent, Chip, InputAdornment, LinearProgress, Pagination, TextField, Typography,
} from '@mui/material';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import ErrorMessage from '../components/ErrorMessage.jsx';
import Loading from '../components/Loading.jsx';
import PageHeader from '../components/PageHeader.jsx';
import { BookIcon, StarIcon } from '../components/icons.jsx';
import { useApi } from '../uve/ApiContext.jsx';
import { paths } from '../uve/paths.js';

// Limits of the searchStories command (Application Model): query up to 120 characters, 20 stories per page.
export const MAX_QUERY_LENGTH = 120;
export const PAGE_SIZE = 20;
const DEBOUNCE_MS = 300;

export const storySearchKey = (query, pageIndex) => ['storySearch', query, pageIndex];

const formatRating = (value) => value.toLocaleString('cs-CZ', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function Rating({ averageRating, ratingCount }) {
  if (!ratingCount || averageRating == null) {
    return <Typography variant="body2" color="text.secondary">Zatím bez hodnocení</Typography>;
  }
  return (
    <Typography variant="body2" color="text.secondary" sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
      <StarIcon sx={{ fontSize: 16, color: 'secondary.main' }} aria-hidden />
      <Box component="strong" sx={{ color: 'text.primary' }}>{formatRating(averageRating)}</Box>
      ({ratingCount} hodnocení)
    </Typography>
  );
}

function StoryCard({ story }) {
  return (
    <Card variant="outlined" component="li" sx={{ listStyle: 'none' }}>
      <CardActionArea component={Link} to={paths.story(story.id)} sx={{ height: '100%', alignItems: 'stretch' }}>
        <CardContent sx={{ display: 'grid', gap: 1 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <BookIcon sx={{ color: 'primary.main' }} aria-hidden />
            <Typography variant="h2" sx={{ fontSize: '1.15rem', fontWeight: 700 }}>{story.name}</Typography>
          </Box>
          {story.genre && <Chip label={story.genre} size="small" sx={{ justifySelf: 'start' }} />}
          <Typography color="text.secondary" sx={{
            display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden',
          }}>
            {story.description || 'Příběh nemá popis.'}
          </Typography>
          <Rating averageRating={story.averageRating} ratingCount={story.ratingCount} />
        </CardContent>
      </CardActionArea>
    </Card>
  );
}

// Story Library (BUC Search Stories): search of published stories by name, results as cards that open
// the story detail. Query and page live in the URL (?q=…&page=…), so a search can be shared and Back works.
// An empty query lists all published stories; an empty result is a message, not an error.
export default function StoryLibrary() {
  const { api } = useApi();
  const [params, setParams] = useSearchParams();
  const query = (params.get('q') ?? '').trim().slice(0, MAX_QUERY_LENGTH);
  const pageIndex = Math.max(0, (Number.parseInt(params.get('page') ?? '1', 10) || 1) - 1);
  const [input, setInput] = useState(query);

  // Back/forward or a link changed the URL: show its query in the field.
  useEffect(() => setInput(query), [query]);

  // Search a moment after the user stops typing; a new query starts on the first page.
  useEffect(() => {
    const next = input.trim();
    if (next === query) return undefined;
    const timer = setTimeout(() => setParams(next ? { q: next } : {}, { replace: true }), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [input, query, setParams]);

  const search = useQuery({
    queryKey: storySearchKey(query, pageIndex),
    queryFn: ({ signal }) => api.storySearch({ query, pageIndex, pageSize: PAGE_SIZE }, { signal }),
    placeholderData: keepPreviousData,
  });

  const total = search.data?.pageInfo.total ?? 0;
  const pageCount = Math.ceil(total / PAGE_SIZE);
  const goToPage = (_event, page) => {
    const next = query ? { q: query } : {};
    if (page > 1) next.page = String(page);
    setParams(next);
  };

  return (
    <>
      <PageHeader title="Katalog příběhů" meta="Vyhledávání publikovaných příběhů podle názvu" />
      <TextField
        type="search" fullWidth label="Hledat příběh podle názvu" value={input}
        onChange={(event) => setInput(event.target.value)}
        slotProps={{
          htmlInput: { maxLength: MAX_QUERY_LENGTH },
          input: {
            endAdornment: input.length > MAX_QUERY_LENGTH - 20
              ? <InputAdornment position="end">{input.length}/{MAX_QUERY_LENGTH}</InputAdornment>
              : null,
          },
        }}
        sx={{ mb: 1 }}
      />
      <Box sx={{ height: 4, mb: 2 }}>{search.isFetching && !search.isPending && <LinearProgress aria-label="Hledám" />}</Box>

      {search.isPending && <Loading label="Hledám příběhy…" />}
      {search.isError && (
        <ErrorMessage error={search.error} title="Příběhy se nepodařilo vyhledat" onRetry={() => search.refetch()} />
      )}
      {search.data && !search.isError && (
        <>
          <Typography color="text.secondary" sx={{ mb: 2 }} role="status">
            {total === 0
              ? (query ? `Pro „${query}“ jsme nenašli žádný příběh.` : 'Zatím tu není žádný publikovaný příběh.')
              : `Nalezeno příběhů: ${total}`}
          </Typography>
          <Box component="ul" sx={{
            p: 0, m: 0, display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(3, 1fr)' },
          }}>
            {search.data.itemList.map((story) => <StoryCard key={story.id} story={story} />)}
          </Box>
          {pageCount > 1 && (
            <Pagination count={pageCount} page={pageIndex + 1} onChange={goToPage}
              sx={{ mt: 3, display: 'flex', justifyContent: 'center' }} />
          )}
        </>
      )}
    </>
  );
}
