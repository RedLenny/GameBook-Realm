import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Chip, List, ListItemButton, ListItemText, Paper, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import PageHeader from '../components/PageHeader.jsx';
import AddDecisionButton, { DecisionActions } from '../components/DecisionForm.jsx';
import ClampedText from '../components/ClampedText.jsx';
import DeleteStoryButton from '../components/DeleteStoryButton.jsx';
import DeleteSceneButton from '../components/DeleteSceneButton.jsx';
import PublishStoryButton, { PublicationIssues } from '../components/PublishStoryButton.jsx';
import SceneForm, { sceneTypeLabels } from '../components/SceneForm.jsx';
import StoryFormButton from '../components/StoryForm.jsx';
import StoryGraph from '../components/StoryGraph.jsx';
import { AddIcon } from '../components/icons.jsx';
import QueryState from '../components/QueryState.jsx';
import { storyKey } from '../playthrough/queries.js';
import { useApi } from '../uve/ApiContext.jsx';
import { useBreadcrumbSlot } from '../uve/Breadcrumbs.jsx';
import { paths } from '../uve/paths.js';
import { useCurrentUser } from '../uve/useCurrentUser.js';

export const sceneTypeLabel = (type) => sceneTypeLabels[type] ?? type;

// Story Editor route (/editor/:storyId): loads the story with its scenes (story/get, the same query as the
// story detail, so a change invalidates both with storyKey(storyId)), checks access,
// and lays out the scene list (left) and the selected scene with its decisions (right).
// The selected scene is in the URL (?scene=<id>), so a scene can be linked and survives a reload.
export default function StoryEditor() {
  const { storyId } = useParams();
  const { api } = useApi();
  const story = useQuery({ queryKey: storyKey(storyId), queryFn: ({ signal }) => api.storyGet(storyId, { signal }) });
  useBreadcrumbSlot('story', story.data?.story.name);
  return (
    <QueryState query={story} loadingLabel="Načítám příběh…" errorTitle="Příběh se nepodařilo načíst">
      {(data) => <Editor key={data.story.id} story={data.story} sceneList={data.sceneList} />}
    </QueryState>
  );
}

function Editor({ story, sceneList }) {
  const { user, hasProfile } = useCurrentUser();
  const [publishIssues, setPublishIssues] = useState([]);
  const [addingScene, setAddingScene] = useState(false);
  const detail = useRef(null);
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('scene');
  const scenes = sceneList ?? [];
  const selected = scenes.find((scene) => scene.id === selectedId);
  const select = (id) => setParams(id ? { scene: id } : {}, { replace: true });
  // For links below the scene detail (graph, publication issues): also bring the detail into view.
  const showScene = (id) => {
    select(id);
    detail.current?.focus({ preventScroll: true });
    detail.current?.scrollIntoView?.({ block: 'nearest' });
  };
  const own = Boolean(user && story.authorId === user.id && Array.isArray(sceneList));
  const canRead = own || (hasProfile('Authorities') && Array.isArray(sceneList));
  const draft = story.state === 'draft';
  // Changes are allowed only to the author and only in a draft (the backend checks the same).
  const editable = own && draft;
  const initial = scenes.find((scene) => scene.type === 'initial');
  const clearIssues = () => setPublishIssues([]);
  const addScene = editable && (
    <Button
      startIcon={<AddIcon />}
      variant={scenes.length ? 'outlined' : 'contained'}
      onClick={() => setAddingScene(true)}
    >
      Přidat scénu
    </Button>
  );

  // No scene (or one that no longer exists, e.g. after deleting it) selected: show the initial scene, else the first one.
  useEffect(() => {
    if (!canRead || selected) return;
    const fallback = initial ?? scenes[0];
    if (fallback || selectedId) select(fallback?.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canRead, selected, selectedId, scenes.length]);

  const header = (
    <PageHeader
      title={story.name}
      meta={[
        `Stav: ${draft ? 'Koncept' : 'Publikovaný'}`,
        story.genre && `Žánr: ${story.genre}`,
        `Scén: ${scenes.length}`,
      ]}
      actions={
        <>
          <Button variant="outlined" color="inherit" component={Link} to={paths.story(story.id)}>
            Detail příběhu
          </Button>
          {editable && <StoryFormButton story={story} />}
          {editable && <PublishStoryButton storyId={story.id} scenes={scenes} onIssues={setPublishIssues} />}
          {canRead && <DeleteStoryButton story={story} />}
        </>
      }
    />
  );

  if (!canRead) {
    return (
      <>
        {header}
        <Alert severity="warning">Tento příběh nemůžete upravovat, upravovat ho může jen jeho autor.</Alert>
      </>
    );
  }

  return (
    <>
      {header}
      {story.description && (
        <ClampedText
          key={story.id}
          text={story.description}
          sx={{ mt: -2, mb: 3 }}
          textSx={{ color: 'text.secondary' }}
        />
      )}
      {!draft && (
        <Alert severity="info" sx={{ mb: 3 }}>
          Příběh je publikovaný, jeho scény a rozhodnutí už nelze měnit.
        </Alert>
      )}
      {!own && draft && (
        <Alert severity="info" sx={{ mb: 3 }}>
          Koncept jiného autora je pouze ke čtení.
        </Alert>
      )}
      {editable && addingScene && (
        <SceneForm
          dialog
          scene={{ storyId: story.id, type: initial ? 'regular' : 'initial' }}
          hasInitial={Boolean(initial)}
          onCancel={() => setAddingScene(false)}
          onSaved={(scene) => {
            setAddingScene(false);
            clearIssues();
            select(scene.id);
          }}
        />
      )}
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '280px minmax(0, 1fr)' },
          gap: 3,
          alignItems: 'start',
        }}
      >
        <SceneList scenes={scenes} selectedId={selected?.id} onSelect={select} action={scenes.length > 0 && addScene} />
        <Box ref={detail} tabIndex={-1} sx={{ minWidth: 0, display: 'grid', gap: 3, scrollMarginTop: 120 }}>
          {selected ? (
            <SceneDetail
              key={selected.id}
              scene={selected}
              sceneList={scenes}
              editable={editable}
              onSelect={select}
              onChanged={clearIssues}
            />
          ) : (
            <Paper variant="outlined" sx={{ p: 3 }}>
              <Typography color="text.secondary">
                {editable ? 'Příběh zatím nemá žádnou scénu. Začněte úvodní scénou.' : 'Příběh nemá žádnou scénu.'}
              </Typography>
              {!scenes.length && editable && <Box sx={{ mt: 2 }}>{addScene}</Box>}
            </Paper>
          )}
        </Box>
      </Box>
      {editable && <PublicationIssues issues={publishIssues} scenes={scenes} onSelect={showScene} />}
      {scenes.length > 0 && <StoryGraph scenes={scenes} selectedId={selected?.id} onSelect={showScene} />}
    </>
  );
}

function SceneList({ scenes, selectedId, onSelect, action }) {
  return (
    <Paper variant="outlined" component="nav" aria-label="Scény příběhu">
      <Box sx={{ px: 2, py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
        <Typography variant="h2" sx={{ fontSize: '1.05rem', fontWeight: 700 }}>
          Scény ({scenes.length})
        </Typography>
      </Box>
      {action && <Box sx={{ px: 2, py: 1.5 }}>{action}</Box>}
      <List dense disablePadding sx={{ maxHeight: { xs: 220, md: '60vh' }, overflowY: 'auto' }}>
        {scenes.map((scene) => (
          <li key={scene.id}>
            <ListItemButton
              selected={scene.id === selectedId}
              onClick={() => onSelect(scene.id)}
              aria-current={scene.id === selectedId ? 'true' : undefined}
            >
              <ListItemText
                primary={scene.name}
                secondary={`${sceneTypeLabel(scene.type)} · rozhodnutí: ${scene.decisions.length}`}
              />
            </ListItemButton>
          </li>
        ))}
      </List>
    </Paper>
  );
}

function SceneDetail({ scene, sceneList, editable, onSelect, onChanged }) {
  const target = (id) => sceneList.find((item) => item.id === id);
  // Edit Scene: the scene text turns into the SceneForm (scene/update); saving refreshes the story (storyKey).
  const [editing, setEditing] = useState(false);
  return (
    <>
      <Paper variant="outlined" component="section" aria-label={`Scéna ${scene.name}`} sx={{ p: 3 }}>
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 2,
            mb: 2,
          }}
        >
          <Typography variant="h2" sx={{ fontSize: '1.25rem', fontWeight: 700 }}>
            {scene.name}
          </Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
            <Chip
              label={sceneTypeLabel(scene.type)}
              size="small"
              color={scene.type === 'final' ? 'success' : 'default'}
            />
            {editable && !editing && (
              <Button size="small" variant="outlined" onClick={() => setEditing(true)}>
                Upravit scénu
              </Button>
            )}
            {editable && !editing && (
              <DeleteSceneButton scene={scene} sceneList={sceneList} onDeleted={onChanged} onSelect={onSelect} />
            )}
          </Box>
        </Box>
        {editable && editing ? (
          <SceneForm
            scene={scene}
            onSaved={() => {
              setEditing(false);
              onChanged();
            }}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <Typography sx={{ whiteSpace: 'pre-line', lineHeight: 1.7 }}>{scene.content}</Typography>
        )}
      </Paper>

      <Paper variant="outlined" component="section" aria-label="Rozhodnutí scény" sx={{ p: 3 }}>
        <Typography variant="h2" sx={{ fontSize: '1.1rem', fontWeight: 700, mb: 1.5 }}>
          Rozhodnutí ({scene.decisions.length})
        </Typography>
        {scene.decisions.length === 0 ? (
          <Typography color="text.secondary">
            {scene.type === 'final'
              ? 'Koncová scéna nemá rozhodnutí, příběh v ní končí.'
              : 'Scéna zatím nemá žádné rozhodnutí.'}
          </Typography>
        ) : (
          <Box component="ul" sx={{ m: 0, pl: 2.5, display: 'grid', gap: 0.75 }}>
            {scene.decisions.map((decision) => {
              const to = target(decision.targetSceneId);
              return (
                <li key={decision.id}>
                  <Box
                    sx={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      alignItems: 'baseline',
                      gap: 0.5,
                    }}
                  >
                    <Box sx={{ minWidth: 0 }}>
                      <strong>{decision.text}</strong>
                      {' → '}
                      {to ? (
                        <Button
                          size="small"
                          onClick={() => onSelect(to.id)}
                          sx={{ p: 0, minWidth: 0, verticalAlign: 'baseline' }}
                        >
                          {to.name}
                        </Button>
                      ) : (
                        <Typography component="span" color="error">
                          neexistující scéna
                        </Typography>
                      )}
                    </Box>
                    {editable && !editing && (
                      <DecisionActions decision={decision} scene={scene} sceneList={sceneList} onSaved={onChanged} />
                    )}
                  </Box>
                </li>
              );
            })}
          </Box>
        )}
        {editable && !editing && <AddDecisionButton scene={scene} sceneList={sceneList} onSaved={onChanged} />}
      </Paper>
    </>
  );
}
