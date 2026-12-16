import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardActionArea,
  CardActions,
  CardContent,
  Chip,
  MenuItem,
  Pagination,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import DeleteStoryButton from '../components/DeleteStoryButton.jsx';
import PageHeader from '../components/PageHeader.jsx';
import QueryState from '../components/QueryState.jsx';
import StorySearchBar, { maxSearchLength } from '../components/StorySearchBar.jsx';
import { StoryRating } from '../components/StoryCard.jsx';
import StoryFormButton from '../components/StoryForm.jsx';
import { BookIcon } from '../components/icons.jsx';
import { formatLastPlayed } from '../playthrough/lastPlayed.js';
import { storyListKey } from '../playthrough/queries.js';
import { useApi } from '../uve/ApiContext.jsx';
import { readPageIndex, usePageCount } from '../uve/pagination.js';
import { paths } from '../uve/paths.js';

export const PAGE_SIZE = 20;

const FILTERS = [
  { value: 'all', label: 'Vše' },
  { value: 'draft', label: 'Koncepty' },
  { value: 'published', label: 'Publikované' },
];
const ORDER = {
  updated: 'Naposledy upravené',
  newest: 'Nejnovější',
  oldest: 'Nejstarší',
  name: 'Podle názvu',
};
const EMPTY = {
  all: 'Zatím nemáte žádný příběh. Založte nový a začněte psát.',
  draft: 'Nemáte žádný rozpracovaný koncept.',
  published: 'Zatím jste nepublikovali žádný příběh.',
};

const sceneCountLabel = (count) => {
  if (count === 1) return '1 scéna';
  if (count >= 2 && count <= 4) return `${count} scény`;
  return `${count ?? 0} scén`;
};

// One story of the author: name, state, genre, scene count and last change. Opens the Story Editor
// (a draft can be edited, a published story is shown read-only there).
export function MyStoryCard({ story }) {
  const navigate = useNavigate();
  const draft = story.state === 'draft';
  const editor = paths.storyEditor(story.id);
  return (
    <Card
      variant="outlined"
      component="li"
      sx={{ listStyle: 'none', minWidth: 0, display: 'flex', flexDirection: 'column' }}
    >
      <CardActionArea component={Link} to={editor} sx={{ flex: 1, alignItems: 'stretch' }}>
        <CardContent sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 1 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <BookIcon sx={{ color: 'primary.main' }} aria-hidden />
            <Typography variant="h2" sx={{ fontSize: '1.15rem', fontWeight: 700, flex: 1, minWidth: 0 }} noWrap>
              {story.name}
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <Chip
              size="small"
              label={draft ? 'Koncept' : 'Publikovaný'}
              color={draft ? 'default' : 'success'}
              variant={draft ? 'outlined' : 'filled'}
            />
            {story.genre && <Chip size="small" label={story.genre} />}
          </Box>
          <Typography
            color="text.secondary"
            sx={{
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}
          >
            {story.description || 'Příběh nemá popis.'}
          </Typography>
          {!draft && story.ratingCount > 0 && (
            <StoryRating averageRating={story.averageRating} ratingCount={story.ratingCount} />
          )}
          <Typography variant="body2" color="text.secondary">
            {[sceneCountLabel(story.sceneCount), story.updatedAt && `Upraveno: ${formatLastPlayed(story.updatedAt)}`]
              .filter(Boolean)
              .join(' · ')}
          </Typography>
        </CardContent>
      </CardActionArea>
      {draft && (
        <CardActions disableSpacing sx={{ px: 2, pt: 0, pb: 2, gap: 1, flexWrap: 'wrap' }}>
          <Button
            size="small"
            variant="outlined"
            aria-label={`Upravit v editoru „${story.name}“`}
            onClick={() => navigate(editor)}
          >
            Upravit v editoru
          </Button>
          <DeleteStoryButton story={story} inList />
        </CardActions>
      )}
    </Card>
  );
}

// My Stories route (/my/stories, US1 Create Story): the signed-in author's stories via story/list
// (drafts and published, newest change first) and the entry to create a new one. The filter and page
// live in the URL (?state=draft&page=2), so Back works.
export default function MyStories() {
  const { api } = useApi();
  const [params, setParams] = useSearchParams();
  const [reset, setReset] = useState(0);
  const filter = FILTERS.some((item) => item.value === params.get('state')) ? params.get('state') : 'all';
  const name = (params.get('q') ?? '').trim().slice(0, maxSearchLength);
  const genre = (params.get('genre') ?? '').trim().slice(0, 50);
  const sort = Object.hasOwn(ORDER, params.get('sort')) ? params.get('sort') : 'updated';
  const pageIndex = readPageIndex(params);
  const state = filter === 'all' ? undefined : filter;

  const list = useQuery({
    queryKey: [...storyListKey, filter, pageIndex, name, genre, sort],
    queryFn: ({ signal }) =>
      api.storyList(
        {
          state,
          ...(name && { name }),
          ...(genre && { genre }),
          ...(sort !== 'updated' && { sort }),
          pageIndex,
          pageSize: PAGE_SIZE,
        },
        { signal, includeGenres: true },
      ),
    placeholderData: keepPreviousData,
  });
  const pageCount = usePageCount(list, PAGE_SIZE);

  const update = (next, replace = false) => {
    const merged = { state: filter, name, genre, sort, page: '1', ...next };
    setParams(
      {
        ...(merged.state !== 'all' && { state: merged.state }),
        ...(merged.name && { q: merged.name }),
        ...(merged.genre && { genre: merged.genre }),
        ...(merged.sort !== 'updated' && { sort: merged.sort }),
        ...(merged.page !== '1' && { page: merged.page }),
      },
      { replace },
    );
  };

  return (
    <>
      <PageHeader title="Moje příběhy" meta="Vaše koncepty i publikované příběhy." actions={<StoryFormButton />} />
      <Box component="section" aria-label="Filtry příběhů" sx={{ display: 'grid', gap: 1.5, mb: 3 }}>
        <StorySearchBar
          key={reset}
          value={name}
          onSearch={(value) => update({ name: value }, true)}
          genre={genre}
          genreList={list.data?.genreList}
          onGenreChange={(value) => update({ genre: value })}
        />
        <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1.5 }}>
          <ToggleButtonGroup
            exclusive
            size="small"
            value={filter}
            aria-label="Filtr podle stavu"
            onChange={(_, value) => value && update({ state: value })}
          >
            {FILTERS.map((item) => (
              <ToggleButton key={item.value} value={item.value}>
                {item.label}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
          <TextField
            select
            label="Třídění"
            size="small"
            value={sort}
            sx={{ minWidth: 200 }}
            onChange={(event) => update({ sort: event.target.value })}
          >
            {Object.entries(ORDER).map(([key, label]) => (
              <MenuItem key={key} value={key}>
                {label}
              </MenuItem>
            ))}
          </TextField>
          <Button
            onClick={() => {
              setReset((value) => value + 1);
              setParams({});
            }}
          >
            Vymazat filtry
          </Button>
        </Box>
      </Box>
      <QueryState query={list} loadingLabel="Načítám vaše příběhy…" errorTitle="Příběhy se nepodařilo načíst">
        {({ itemList }) => {
          if (!itemList.length) {
            return (
              <Alert severity="info">
                {name || genre ? 'Žádný příběh neodpovídá zvoleným filtrům.' : EMPTY[filter]}
              </Alert>
            );
          }
          return (
            <>
              <Box
                component="ul"
                aria-label="Seznam mých příběhů"
                sx={{
                  p: 0,
                  m: 0,
                  display: 'grid',
                  gap: 2,
                  gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(3, 1fr)' },
                }}
              >
                {itemList.map((story) => (
                  <MyStoryCard key={story.id} story={story} />
                ))}
              </Box>
              {pageCount > 1 && (
                <Pagination
                  sx={{ mt: 3, display: 'flex', justifyContent: 'center' }}
                  count={pageCount}
                  page={pageIndex + 1}
                  onChange={(_, value) => update({ page: String(value) })}
                />
              )}
            </>
          );
        }}
      </QueryState>
    </>
  );
}
