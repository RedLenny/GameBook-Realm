import { useState } from 'react';
import { Button, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { storyKey } from '../playthrough/queries.js';
import { storyListKey } from '../routes/MyStories.jsx';
import { useApi } from '../uve/ApiContext.jsx';
import { useConfirm } from './ConfirmDialog.jsx';
import { useMessages } from './Messages.jsx';

export default function DeleteSceneButton({ scene, sceneList }) {
  const { api } = useApi();
  const confirm = useConfirm();
  const messages = useMessages();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  if (scene.type === 'initial') {
    return <Typography variant="caption" color="text.secondary">Úvodní scénu nelze smazat.</Typography>;
  }

  const incoming = sceneList.flatMap((source) => source.id === scene.id ? [] : source.decisions
    .filter((decision) => decision.targetSceneId === scene.id)
    .map((decision) => ({ sceneName: source.name, text: decision.text })));

  const confirmDeletion = (references) => confirm({
    title: 'Smazat scénu?',
    message: `Opravdu chcete smazat scénu „${scene.name}“?`,
    details: references.length ? [
      'Spolu se scénou se smažou i všechny volby, které do ní vedou.',
      ...new Set(references.map(({ sceneName, text }) => `${sceneName} → ${text}`)),
      'Tuto akci nelze vrátit.',
    ] : 'Tuto akci nelze vrátit.',
    destructive: true,
    confirmLabel: references.length ? 'Smazat scénu i volby' : 'Smazat',
  });

  const remove = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (!await confirmDeletion(incoming)) return;
      let result;
      try {
        result = await api.sceneDelete({ id: scene.id, removeIncomingDecisions: incoming.length > 0 });
      } catch (error) {
        if (error.code !== 'sceneHasIncomingDecisions') throw error;
        const references = error.details?.incomingDecisionList ?? [];
        if (!references.length) throw error;
        if (!await confirmDeletion(references)) return;
        result = await api.sceneDelete({ id: scene.id, removeIncomingDecisions: true });
      }

      const key = storyKey(result.storyId);
      await queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData(key, (current) => {
        if (!current?.sceneList) return current;
        const sceneList = current.sceneList.filter(({ id }) => id !== result.deletedSceneId).map((other) => ({
          ...other, decisions: other.decisions.filter(({ targetSceneId }) => targetSceneId !== result.deletedSceneId),
        }));
        return { ...current, sceneList, story: { ...current.story, sceneCount: sceneList.length } };
      });
      queryClient.invalidateQueries({ queryKey: key });
      queryClient.invalidateQueries({ queryKey: storyListKey });
      const count = result.removedIncomingDecisionCount;
      messages.success(count ? `Scéna byla smazána. Odstraněné příchozí volby: ${count}.` : 'Scéna byla smazána.');
    } catch (error) {
      messages.error(error);
    } finally {
      setBusy(false);
    }
  };

  return <Button size="small" variant="outlined" color="error" disabled={busy} onClick={remove}>Smazat scénu</Button>;
}
