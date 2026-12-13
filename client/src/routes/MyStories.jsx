import {
  Alert, Box, Button, Card, CardActionArea, CardContent, Chip, Pagination, ToggleButton, ToggleButtonGroup, Tooltip,
  Typography,
} from '@mui/material';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import PageHeader from '../components/PageHeader.jsx';
import QueryState from '../components/QueryState.jsx';
import { BookIcon } from '../components/icons.jsx';
import { formatLastPlayed } from '../playthrough/lastPlayed.js';
import { useApi } from '../uve/ApiContext.jsx';
import { paths } from '../uve/paths.js';

export const PAGE_SIZE = 20;
// Every list of the author's stories starts with this key, so creating or publishing a story can invalidate it.
export const storyListKey = ['stories'];

const FILTERS = [
  { value: 'all', label: 'Vše' },
  { value: 'draft', label: 'Koncepty' },
  { value: 'published', label: 'Publikované' },
];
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

// "Nový příběh". The form itself belongs to the PBS task "Create Story - FE components" (CreateStoryForm,
// story/create); until it exists the button is only shown. That task replaces this component.
function NewStoryButton() {
  return (
    <Tooltip title="Formulář pro založení příběhu doplní úkol Create Story - FE components">
      <span><Button variant="contained" disabled>Nový příběh</Button></span>
    </Tooltip>
  );
}

// One story of the author: name, state, genre, scene count and last change. Opens the Story Editor
// (a draft can be edited, a published story is shown read-only there).
export function MyStoryCard({ story }) {
  const draft = story.state === 'draft';
  return (
    <Card variant="outlined" component="li" sx={{ listStyle: 'none' }}>
      <CardActionArea component={Link} to={paths.storyEditor(story.id)} sx={{ height: '100%', alignItems: 'stretch' }}>
        <CardContent sx={{ display: 'grid', gap: 1 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <BookIcon sx={{ color: 'primary.main' }} aria-hidden />
            <Typography variant="h2" sx={{ fontSize: '1.15rem', fontWeight: 700, flex: 1, minWidth: 0 }} noWrap>
              {story.name}
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <Chip size="small" label={draft ? 'Koncept' : 'Publikovaný'} color={draft ? 'default' : 'success'}
              variant={draft ? 'outlined' : 'filled'} />
            {story.genre && <Chip size="small" label={story.genre} />}
          </Box>
          <Typography color="text.secondary" sx={{
            display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
          }}>
            {story.description || 'Příběh nemá popis.'}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {[sceneCountLabel(story.sceneCount), story.updatedAt && `Upraveno: ${formatLastPlayed(story.updatedAt)}`]
              .filter(Boolean).join(' · ')}
          </Typography>
        </CardContent>
      </CardActionArea>
    </Card>
  );
}

// My Stories route (/my/stories, US1 Create Story): the signed-in author's stories via story/list
// (drafts and published, newest change first) and the entry to create a new one. The filter and page
// live in the URL (?state=draft&page=2), so Back works.
export default function MyStories() {
  const { api } = useApi();
  const [params, setParams] = useSearchParams();
  const filter = FILTERS.some((item) => item.value === params.get('state')) ? params.get('state') : 'all';
  const pageIndex = Math.max(0, (Number.parseInt(params.get('page') ?? '1', 10) || 1) - 1);
  const state = filter === 'all' ? undefined : filter;

  const list = useQuery({
    queryKey: [...storyListKey, filter, pageIndex],
    queryFn: ({ signal }) => api.storyList({ state, pageIndex, pageSize: PAGE_SIZE }, { signal }),
    placeholderData: keepPreviousData,
  });

  const update = (next) => {
    const merged = { state: filter, page: String(pageIndex + 1), ...next };
    setParams({
      ...(merged.state !== 'all' && { state: merged.state }),
      ...(merged.page !== '1' && { page: merged.page }),
    });
  };

  return (
    <>
      <PageHeader title="Moje příběhy" meta="Vaše koncepty i publikované příběhy." actions={<NewStoryButton />} />
      <ToggleButtonGroup exclusive size="small" value={filter} aria-label="Filtr podle stavu" sx={{ mb: 2 }}
        onChange={(_, value) => value && update({ state: value, page: '1' })}>
        {FILTERS.map((item) => <ToggleButton key={item.value} value={item.value}>{item.label}</ToggleButton>)}
      </ToggleButtonGroup>
      <QueryState query={list} loadingLabel="Načítám vaše příběhy…" errorTitle="Příběhy se nepodařilo načíst">
        {({ itemList, pageInfo }) => {
          if (itemList.length === 0) return <Alert severity="info">{EMPTY[filter]}</Alert>;
          const pageCount = Math.ceil((pageInfo?.total ?? itemList.length) / PAGE_SIZE);
          return (
            <>
              <Box component="ul" aria-label="Seznam mých příběhů" sx={{
                p: 0, m: 0, display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(3, 1fr)' },
              }}>
                {itemList.map((story) => <MyStoryCard key={story.id} story={story} />)}
              </Box>
              {pageCount > 1 && (
                <Pagination sx={{ mt: 3, display: 'flex', justifyContent: 'center' }} count={pageCount}
                  page={pageIndex + 1} onChange={(_, value) => update({ page: String(value) })} />
              )}
            </>
          );
        }}
      </QueryState>
    </>
  );
}
