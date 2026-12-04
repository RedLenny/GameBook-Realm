import { useState } from 'react';
import {
  Box, Button, List, ListItemButton, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography,
} from '@mui/material';
import {
  ConfirmDialog, ErrorMessage, Loading, PageHeader, SceneTypeBadge, StoryStateBadge, sceneTypeLabel,
  storyStateLabel, useConfirm, useMessages,
} from '../components/index.js';
import { ApiError } from '../api/apiClient.js';
import { useBreadcrumbSlot } from '../uve/Breadcrumbs.jsx';

// Static sample data (no API calls, so the page never changes real data).
const story = { name: 'Ztracený důkaz', state: 'draft' };
const sampleScenes = [
  { id: 's1', name: 'Příchod do kavárny', type: 'initial', content: 'Vcházíš do zakouřené kavárny. U okna sedí muž v šedém kabátě.', decisions: [
    { id: 'd1', text: 'Přisednout si k muži', targetSceneId: 's2' },
    { id: 'd2', text: 'Projít do zadní místnosti', targetSceneId: 's3' },
  ] },
  { id: 's2', name: 'Rozhovor v kavárně', type: 'regular', content: 'Muž zvedne oči od novin. „Hledáte něco, detektive?“', decisions: [
    { id: 'd3', text: 'Zeptat se na ztracený důkaz', targetSceneId: 's4' },
    { id: 'd4', text: 'Odejít bez odpovědi', targetSceneId: 's5' },
  ] },
  { id: 's3', name: 'Zadní místnost', type: 'regular', content: 'V zadní místnosti je tma a pach kávy.', decisions: [] },
  { id: 's4', name: 'Důkaz nalezen', type: 'final', content: 'Muž ti podá obálku. Případ je vyřešen.', decisions: [] },
  { id: 's5', name: 'Důkaz ztracen', type: 'final', content: 'Odcházíš do deště. Důkaz je navždy pryč.', decisions: [] },
];
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// Development only: shared components put together like the Story Editor wireframe.
// A reference for building screens, not a screen of the app.
export default function ComponentShowcase() {
  useBreadcrumbSlot('story', story.name);
  return <Editor />;
}

function Editor() {
  const [scenes, setScenes] = useState(sampleScenes);
  const [selectedId, setSelectedId] = useState('s2');
  const [deleting, setDeleting] = useState(false);
  const confirm = useConfirm();
  const messages = useMessages();
  const scene = scenes.find((item) => item.id === selectedId) ?? scenes[0];
  const sceneName = (id) => scenes.find((item) => item.id === id)?.name ?? '—';
  if (!scene) return <Typography>Příběh nemá žádné scény.</Typography>;

  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '300px 1fr' }, gap: 3, alignItems: 'start' }}>
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Typography variant="overline" color="text.secondary">Scény příběhu</Typography>
        <List disablePadding sx={{ display: 'grid', gap: 1, mt: 1 }}>
          {scenes.map((item) => (
            <ListItemButton key={item.id} selected={item.id === scene.id} onClick={() => setSelectedId(item.id)}
              sx={{
                border: 1, borderColor: item.id === scene.id ? 'primary.main' : 'divider', borderRadius: 2,
                justifyContent: 'space-between', gap: 1, '&.Mui-selected': { bgcolor: 'primary.light' },
              }}>
              <Typography sx={{ fontWeight: item.id === scene.id ? 700 : 500, lineHeight: 1.3 }}>{item.name}</Typography>
              <SceneTypeBadge value={item.type} />
            </ListItemButton>
          ))}
        </List>
        <Button variant="outlined" sx={{ mt: 2 }} onClick={() => messages.info('Přidání scény doplní úkol „Add Scene - FE components“.')}>
          + Přidat scénu
        </Button>
      </Paper>

      <Box sx={{ minWidth: 0 }}>
        <PageHeader
          title={scene.name}
          meta={[`Typ: ${sceneTypeLabel(scene.type)}`, `Příběh: ${story.name} (${storyStateLabel(story.state)})`]}
          actions={<>
            <StoryStateBadge value={story.state} />
            <Button variant="outlined" color="error" onClick={() => setDeleting(true)}>Odstranit scénu</Button>
          </>}
        />
        <Paper variant="outlined" sx={{ p: 2.5, mb: 3, borderStyle: 'dashed' }}>
          <Typography>{scene.content}</Typography>
        </Paper>

        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}>
          <Typography variant="h2">Rozhodnutí scény ({scene.decisions.length})</Typography>
          <Button variant="contained" onClick={async () => {
            if (await confirm({ title: 'Přidat rozhodnutí', message: 'Formulář doplní úkol „Add Decision - FE components“.', confirmLabel: 'Rozumím' })) {
              messages.success('Rozhodnutí bylo uloženo.');
            }
          }}>
            + Přidat rozhodnutí
          </Button>
        </Box>
        <TableContainer component={Paper} variant="outlined" sx={{ mb: 3 }}>
          <Table size="small">
            <TableHead>
              <TableRow><TableCell>Text volby</TableCell><TableCell>Cílová scéna</TableCell></TableRow>
            </TableHead>
            <TableBody>
              {scene.decisions.length === 0 && (
                <TableRow><TableCell colSpan={2} sx={{ color: 'text.secondary' }}>Scéna nemá žádná rozhodnutí.</TableCell></TableRow>
              )}
              {scene.decisions.map((decision) => (
                <TableRow key={decision.id}>
                  <TableCell>{decision.text}</TableCell>
                  <TableCell>{sceneName(decision.targetSceneId)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>

        <Typography variant="h2" sx={{ mb: 1.5 }}>Stavy načítání a chyby</Typography>
        <Paper variant="outlined" sx={{ p: 2, display: 'grid', gap: 2 }}>
          <Loading label="Načítám scénu…" />
          <ErrorMessage
            error={new ApiError({ status: 503, code: 'sceneLoadFailed', message: 'Scénu se nepodařilo načíst.', requestId: 'ukazka-1' })}
            onRetry={() => messages.error('Backend není dostupný')}
          />
        </Paper>
      </Box>

      <ConfirmDialog
        open={deleting}
        title="Odstranit scénu"
        message={`Opravdu chcete odstranit scénu „${scene.name}“?`}
        details={['Scénu lze odstranit pouze z nevypublikovaného příběhu.', 'Tuto akci nelze vrátit.']}
        confirmLabel="Odstranit"
        destructive
        onConfirm={async () => {
          await wait(500);
          setScenes((list) => list.filter((item) => item.id !== scene.id));
        }}
        onClose={(done) => {
          setDeleting(false);
          if (done) messages.success('Scéna byla odstraněna.');
        }}
      />
    </Box>
  );
}
