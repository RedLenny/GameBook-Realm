import { useState } from 'react';
import { Box, Button, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { isUncertainWrite } from '../api/apiClient.js';
import { storyKey, storyListKey } from '../playthrough/queries.js';
import { useApi } from '../uve/ApiContext.jsx';
import { useConfirm } from './ConfirmDialog.jsx';
import { useMessages } from './Messages.jsx';
import { refreshStory } from './authoring.js';

export default function DeleteSceneButton({ scene, sceneList, onDeleted, onSelect }) {
  const { api } = useApi();
  const confirm = useConfirm();
  const messages = useMessages();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [showLinks, setShowLinks] = useState(false);

  const finish = () => {
    queryClient.invalidateQueries({ queryKey: storyListKey });
    onDeleted?.();
    messages.success('Scéna byla smazána.');
  };

  if (scene.type === 'initial') {
    return (
      <>
        <Button size="small" variant="outlined" color="error" disabled>
          Smazat scénu
        </Button>
        <Typography variant="caption" color="text.secondary">
          Úvodní scénu nelze smazat.
        </Typography>
      </>
    );
  }

  const incoming = sceneList.flatMap((source) =>
    source.id === scene.id
      ? []
      : source.decisions
          .filter((decision) => decision.targetSceneId === scene.id)
          .map((decision) => ({ sceneId: source.id, sceneName: source.name, decision })),
  );

  if (incoming.length) {
    return (
      <>
        <Button size="small" variant="outlined" color="error" disabled>
          Smazat scénu
        </Button>
        <Button size="small" aria-expanded={showLinks} onClick={() => setShowLinks(!showLinks)}>
          Příchozí volby ({incoming.length})
        </Button>
        {showLinks && (
          <Box sx={{ flexBasis: '100%' }}>
            <Typography variant="body2" color="text.secondary">
              Před smazáním scény nejprve odstraňte nebo přesměrujte tyto volby.
            </Typography>
            {incoming.map(({ sceneId, sceneName, decision }) => (
              <Button
                key={decision.id}
                size="small"
                sx={{ display: 'block', textAlign: 'left' }}
                onClick={() => onSelect(sceneId)}
              >
                {sceneName} → {decision.text}
              </Button>
            ))}
          </Box>
        )}
      </>
    );
  }

  const remove = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (
        !(await confirm({
          title: 'Smazat scénu?',
          message: `Opravdu chcete smazat scénu „${scene.name}“?`,
          details: 'Tuto akci nelze vrátit.',
          destructive: true,
          confirmLabel: 'Smazat',
        }))
      )
        return;
      const result = await api.sceneDelete({ id: scene.id });
      const key = storyKey(result.storyId);
      await queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData(key, (current) => {
        if (!current?.sceneList) return current;
        const sceneList = current.sceneList.filter(({ id }) => id !== result.deletedSceneId);
        return { ...current, sceneList, story: { ...current.story, sceneCount: sceneList.length } };
      });
      queryClient.invalidateQueries({ queryKey: key });
      finish();
    } catch (error) {
      if (isUncertainWrite(error)) {
        const fresh = await refreshStory(api, queryClient, scene.storyId);
        if (fresh?.sceneList && !fresh.sceneList.some(({ id }) => id === scene.id)) {
          finish();
          return;
        }
      }
      // Another editor may have removed the scene, changed its type or published the story.
      if (
        [
          'sceneHasIncomingDecisions',
          'sceneNotFound',
          'sceneIsInitial',
          'storyNotEditable',
          'storyNotFound',
          'sceneDeleteFailed',
        ].includes(error.code)
      ) {
        queryClient.invalidateQueries({ queryKey: storyKey(scene.storyId) });
        queryClient.invalidateQueries({ queryKey: storyListKey });
      }
      messages.error(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button size="small" variant="outlined" color="error" disabled={busy} onClick={remove}>
      Smazat scénu
    </Button>
  );
}
