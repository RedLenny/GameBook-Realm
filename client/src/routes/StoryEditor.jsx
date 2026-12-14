import { useEffect, useState } from 'react';
import { Alert, Box, Button, Chip, List, ListItemButton, ListItemText, Paper, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import PageHeader from '../components/PageHeader.jsx';
import DeleteSceneButton from '../components/DeleteSceneButton.jsx';
import PublishStoryButton, { PublicationIssues } from '../components/PublishStoryButton.jsx';
import SceneForm from '../components/SceneForm.jsx';
import QueryState from '../components/QueryState.jsx';
import { storyKey } from '../playthrough/queries.js';
import { useApi } from '../uve/ApiContext.jsx';
import { useBreadcrumbSlot } from '../uve/Breadcrumbs.jsx';
import { paths } from '../uve/paths.js';
import { useCurrentUser } from '../uve/useCurrentUser.js';

export const SCENE_TYPES = [
  { value: 'initial', label: 'Úvodní' },
  { value: 'regular', label: 'Běžná' },
  { value: 'final', label: 'Koncová' },
];
export const sceneTypeLabel = (type) => SCENE_TYPES.find((item) => item.value === type)?.label ?? type;

// Story Editor route (/editor/:storyId): loads the story with its scenes (story/get, the same query as the
// story detail, so a change invalidates both with storyKey(storyId)), checks that the user is the author,
// and lays out the scene list (left) and the selected scene with its decisions (right).
// The selected scene is in the URL (?scene=<id>), so a scene can be linked and survives a reload.
//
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
  const { user } = useCurrentUser();
  const [publishIssues, setPublishIssues] = useState([]);
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('scene');
  const scenes = sceneList ?? [];
  const selected = scenes.find((scene) => scene.id === selectedId);
  const select = (id) => setParams(id ? { scene: id } : {}, { replace: true });
  const own = Boolean(user && story.authorId === user.id && Array.isArray(sceneList));
  const draft = story.state === 'draft';
  // Changes are allowed only to the author and only in a draft (the backend checks the same).
  const editable = own && draft;

  // No scene (or one that no longer exists, e.g. after deleting it) selected: show the initial scene, else the first one.
  useEffect(() => {
    if (!own || selected) return;
    const fallback = scenes.find((scene) => scene.type === 'initial') ?? scenes[0];
    if (fallback || selectedId) select(fallback?.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [own, selected, selectedId, scenes.length]);

  const header = (
    <PageHeader
      title={story.name}
      meta={[`Stav: ${draft ? 'Koncept' : 'Publikovaný'}`, story.genre && `Žánr: ${story.genre}`, `Scén: ${scenes.length}`]}
      actions={(
        <>
          <Button variant="outlined" color="inherit" component={Link} to={paths.story(story.id)}>Detail příběhu</Button>
          {editable && <PublishStoryButton storyId={story.id} onIssues={setPublishIssues} />}
        </>
      )}
    />
  );

  if (!own) {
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
        <Typography color="text.secondary" sx={{ mt: -2, mb: 3, whiteSpace: 'pre-line' }}>{story.description}</Typography>
      )}
      {!draft && (
        <Alert severity="info" sx={{ mb: 3 }}>Příběh je publikovaný, jeho scény a rozhodnutí už nelze měnit.</Alert>
      )}
      {editable && <PublicationIssues issues={publishIssues} scenes={scenes} onSelect={select} />}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '280px 1fr' }, gap: 3, alignItems: 'start' }}>
        <SceneList scenes={scenes} selectedId={selected?.id} onSelect={select} />
        <Box sx={{ minWidth: 0, display: 'grid', gap: 3 }}>
          {selected
            ? <SceneDetail key={selected.id} scene={selected} sceneList={scenes} editable={editable} onSelect={select} />
            : (
              <Paper variant="outlined" sx={{ p: 3 }}>
                <Typography color="text.secondary">
                  {editable ? 'Příběh zatím nemá žádnou scénu. Začněte úvodní scénou.' : 'Příběh nemá žádnou scénu.'}
                </Typography>
                {/* Add Scene (FE components) goes here and above the scene list, shown only when `editable`. */}
              </Paper>
            )}
        </Box>
      </Box>
    </>
  );
}

function SceneList({ scenes, selectedId, onSelect }) {
  return (
    <Paper variant="outlined" component="nav" aria-label="Scény příběhu">
      <Box sx={{ px: 2, py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
        <Typography variant="h2" sx={{ fontSize: '1.05rem', fontWeight: 700 }}>Scény ({scenes.length})</Typography>
      </Box>
      <List dense disablePadding>
        {scenes.map((scene) => (
          <ListItemButton key={scene.id} selected={scene.id === selectedId} onClick={() => onSelect(scene.id)}
            aria-current={scene.id === selectedId ? 'true' : undefined}>
            <ListItemText primary={scene.name} secondary={`${sceneTypeLabel(scene.type)} · rozhodnutí: ${scene.decisions.length}`} />
          </ListItemButton>
        ))}
      </List>
    </Paper>
  );
}

function SceneDetail({ scene, sceneList, editable, onSelect }) {
  const target = (id) => sceneList.find((item) => item.id === id);
  // Edit Scene: the scene text turns into the SceneForm (scene/update); saving refreshes the story (storyKey).
  const [editing, setEditing] = useState(false);
  return (
    <>
      <Paper variant="outlined" component="section" aria-label={`Scéna ${scene.name}`} sx={{ p: 3 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, mb: 2 }}>
          <Typography variant="h2" sx={{ fontSize: '1.25rem', fontWeight: 700 }}>{scene.name}</Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
            <Chip label={sceneTypeLabel(scene.type)} size="small" color={scene.type === 'final' ? 'success' : 'default'} />
            {editable && !editing && <Button size="small" variant="outlined" onClick={() => setEditing(true)}>Upravit scénu</Button>}
            {editable && !editing && <DeleteSceneButton scene={scene} sceneList={sceneList} />}
          </Box>
        </Box>
        {editable && editing
          ? <SceneForm scene={scene} onSaved={() => setEditing(false)} onCancel={() => setEditing(false)} />
          : <Typography sx={{ whiteSpace: 'pre-line', lineHeight: 1.7 }}>{scene.content}</Typography>}
      </Paper>

      <Paper variant="outlined" component="section" aria-label="Rozhodnutí scény" sx={{ p: 3 }}>
        <Typography variant="h2" sx={{ fontSize: '1.1rem', fontWeight: 700, mb: 1.5 }}>
          Rozhodnutí ({scene.decisions.length})
        </Typography>
        {scene.decisions.length === 0 ? (
          <Typography color="text.secondary">
            {scene.type === 'final' ? 'Koncová scéna nemá rozhodnutí, příběh v ní končí.' : 'Scéna zatím nemá žádné rozhodnutí.'}
          </Typography>
        ) : (
          <Box component="ul" sx={{ m: 0, pl: 2.5, display: 'grid', gap: 0.75 }}>
            {scene.decisions.map((decision) => {
              const to = target(decision.targetSceneId);
              return (
                <li key={decision.id}>
                  <strong>{decision.text}</strong>{' → '}
                  {to
                    ? <Button size="small" onClick={() => onSelect(to.id)} sx={{ p: 0, minWidth: 0, verticalAlign: 'baseline' }}>{to.name}</Button>
                    : <Typography component="span" color="error">neexistující scéna</Typography>}
                </li>
              );
            })}
          </Box>
        )}
        {/* Add Decision (FE components) goes here, shown only when `editable` and the scene is not final. */}
      </Paper>
    </>
  );
}
