import { Alert, Box, Button, CircularProgress, Divider, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import ClampedText from '../components/ClampedText.jsx';
import DeleteStoryButton from '../components/DeleteStoryButton.jsx';
import PageHeader from '../components/PageHeader.jsx';
import QueryState from '../components/QueryState.jsx';
import { BookIcon, PlayIcon, StarIcon } from '../components/icons.jsx';
import InProgressDialog from '../playthrough/InProgressDialog.jsx';
import PlaythroughError from '../playthrough/PlaythroughError.jsx';
import Progress from '../playthrough/Progress.jsx';
import SceneCard from '../playthrough/SceneCard.jsx';
import { CHOOSE_ERRORS, START_ERRORS } from '../playthrough/messages.js';
import { ratingStatsKey, storyKey } from '../playthrough/queries.js';
import { useStartPlaythrough } from '../playthrough/useStartPlaythrough.js';
import { useApi } from '../uve/ApiContext.jsx';
import { useBreadcrumbSlot } from '../uve/Breadcrumbs.jsx';
import { paths } from '../uve/paths.js';
import { useCurrentUser } from '../uve/useCurrentUser.js';

const formatRating = (value) => value.toLocaleString('cs-CZ', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// "Hodnocení: 4,6 ★ (128 hodnocení)". Rating is optional: the detail works without it.
function RatingText({ stats }) {
  if (!stats) return null;
  if (!stats.ratingCount || stats.averageRating == null) return <span>Zatím bez hodnocení</span>;
  return (
    <span>
      Hodnocení:{' '}
      <Box component="strong" sx={{ color: 'text.primary' }}>
        {formatRating(stats.averageRating)}
      </Box>
      <StarIcon
        sx={{ fontSize: 16, verticalAlign: '-2px', mx: 0.25, color: 'secondary.main' }}
        aria-label="hvězdiček"
      />
      ({stats.ratingCount} hodnocení)
    </span>
  );
}

// Story detail (wireframe Start Playthrough): name, author, genre, rating, description and "Začít hrát".
// After the start the initial scene is shown below; choosing a decision opens the playthrough screen.
export default function StoryDetail() {
  const { storyId } = useParams();
  const { api } = useApi();
  const story = useQuery({ queryKey: storyKey(storyId), queryFn: ({ signal }) => api.storyGet(storyId, { signal }) });
  useBreadcrumbSlot('story', story.data?.story.name);
  return (
    <QueryState query={story} loadingLabel="Načítám příběh…" errorTitle="Příběh se nepodařilo načíst">
      {(data) => <Detail key={data.story.id} story={data.story} />}
    </QueryState>
  );
}

function Detail({ story }) {
  const { api } = useApi();
  const { user, hasProfile } = useCurrentUser();
  const navigate = useNavigate();
  const published = story.state === 'published';
  const stats = useQuery({
    queryKey: ratingStatsKey(story.id),
    queryFn: ({ signal }) => api.ratingGetStats(story.id, { signal }),
    enabled: published,
    retry: false,
  });
  const play = useStartPlaythrough(story.id);
  const own = user && story.authorId === user.id;

  const meta = [
    own ? 'Autor: vy' : story.authorName ? `Autor: ${story.authorName}` : null,
    story.genre ? `Žánr: ${story.genre}` : null,
    stats.data ? <RatingText key="rating" stats={stats.data} /> : null,
  ].filter(Boolean);

  return (
    <>
      <PageHeader
        title={story.name}
        actions={hasProfile('Authorities') || (own && !published) ? <DeleteStoryButton story={story} /> : null}
      />
      {meta.length > 0 && (
        <Typography color="text.secondary" sx={{ mt: -2, mb: 3 }}>
          {meta.map((part, index) => (
            <span key={index}>
              {index > 0 && ' · '}
              {part}
            </span>
          ))}
        </Typography>
      )}

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '180px 1fr' }, gap: 3, alignItems: 'start' }}>
        <Box
          aria-hidden
          sx={{
            height: 180,
            borderRadius: 2,
            border: 1,
            borderColor: 'divider',
            bgcolor: 'primary.light',
            display: { xs: 'none', sm: 'grid' },
            placeItems: 'center',
            color: 'primary.main',
          }}
        >
          <BookIcon sx={{ fontSize: 72, opacity: 0.7 }} />
        </Box>
        <Box>
          <ClampedText
            key={story.id}
            text={story.description || 'Příběh nemá popis.'}
            sx={{ mb: 3 }}
            textSx={{ fontSize: '1.05rem' }}
          />

          {published ? (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
              <Button
                variant="contained"
                size="large"
                onClick={play.start}
                disabled={play.starting || Boolean(play.started)}
                startIcon={play.starting ? <CircularProgress size={18} color="inherit" /> : <PlayIcon />}
                sx={{ px: 3, py: 1.25, fontSize: '1.05rem' }}
              >
                Začít hrát
              </Button>
              <Typography color="text.secondary">Hraní začne od úvodní scény příběhu.</Typography>
            </Box>
          ) : (
            <Alert
              severity="info"
              action={
                (own || hasProfile('Authorities')) && (
                  <Button color="inherit" size="small" component={Link} to={paths.storyEditor(story.id)}>
                    {own ? 'Do editoru' : 'Zobrazit koncept'}
                  </Button>
                )
              }
            >
              Příběh zatím není publikovaný, hrát ho bude možné po publikaci.
            </Alert>
          )}

          {play.startError && (
            <Box sx={{ mt: 2 }}>
              <PlaythroughError
                error={play.startError}
                messages={START_ERRORS}
                onRetry={play.start}
                actions={
                  <Button size="small" color="inherit" component={Link} to={paths.storyLibrary}>
                    Zpět na seznam příběhů
                  </Button>
                }
              />
            </Box>
          )}
        </Box>
      </Box>

      {play.started && (
        <>
          <Divider sx={{ my: 4 }} />
          <Typography variant="h2" sx={{ fontSize: '1.35rem', fontWeight: 700, mb: 2 }}>
            Hraní příběhu
          </Typography>
          {play.started.progress && <Progress progress={play.started.progress} />}
          <SceneCard scene={play.started.currentScene} onChoose={play.choose} choosingId={play.choosingId}>
            {play.chooseError && (
              <PlaythroughError error={play.chooseError} messages={CHOOSE_ERRORS} onRetry={play.retryChoice} />
            )}
          </SceneCard>
        </>
      )}

      <InProgressDialog
        open={play.inProgressId !== undefined}
        storyName={story.name}
        restarting={play.starting}
        onClose={play.closeInProgress}
        onRestart={play.restart}
        onContinue={() => navigate(play.inProgressId ? paths.play(play.inProgressId) : paths.myPlaythroughs)}
      />
    </>
  );
}
