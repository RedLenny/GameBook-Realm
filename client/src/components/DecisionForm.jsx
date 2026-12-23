import { useEffect, useRef, useState } from 'react';
import { Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { isUncertainWrite } from '../api/apiClient.js';
import { sceneLimits } from '../api/limits.js';
import { storyKey, storyListKey } from '../playthrough/queries.js';
import { useApi } from '../uve/ApiContext.jsx';
import ErrorMessage from './ErrorMessage.jsx';
import FormDialog from './FormDialog.jsx';
import { useMessages } from './Messages.jsx';
import { useConfirm } from './ConfirmDialog.jsx';
import { invalidFields, refreshStory, savedScene, updateDraft, useCreationKey } from './authoring.js';
import { AddIcon } from './icons.jsx';

const { maxDecisionTextLength, maxDecisionsPerScene } = sceneLimits;

function DecisionForm({ scene, decision, targets, onSaved, onCancel }) {
  const { api } = useApi();
  const messages = useMessages();
  const queryClient = useQueryClient();
  const creationKey = useCreationKey();
  const [original] = useState({ scene, decision });
  const [text, setText] = useState(decision?.text ?? '');
  const [targetSceneId, setTargetSceneId] = useState(decision?.targetSceneId ?? '');
  const [errors, setErrors] = useState({});
  const target = targets.find((item) => item.id === targetSceneId);
  const save = useMutation({
    mutationFn: (input) =>
      decision ? updateDraft(api, original, input) : api.decisionCreate(input, creationKey(input)),
    onSuccess: async (result) => {
      await savedScene(queryClient, result.scene);
      messages.success(decision ? 'Rozhodnutí bylo upraveno.' : 'Rozhodnutí bylo úspěšně přidáno.');
      onSaved();
    },
    onError: (error) => {
      // The story may have been published or a scene removed in another window.
      const refresh = () => queryClient.invalidateQueries({ queryKey: storyKey(scene.storyId) });
      if (
        [
          'userNotAuthorized',
          'storyNotEditable',
          'storyNotFound',
          'sceneNotFound',
          'decisionNotFound',
          'finalSceneDecisionForbidden',
          'decisionLimitExceeded',
        ].includes(error.code)
      ) {
        messages.warning(error.message);
        refresh();
        onCancel();
      } else if (['targetSceneNotFound', 'targetSceneSameAsSource', 'targetSceneDifferentStory'].includes(error.code)) {
        setTargetSceneId('');
        setErrors({ targetSceneId: error.message });
        refresh();
      } else {
        setErrors(invalidFields(error, ['text', 'targetSceneId']));
      }
    },
  });
  const submit = (event) => {
    event.preventDefault();
    if (save.isPending) return;
    const found = {};
    if (!text.trim()) found.text = 'Zadejte text volby.';
    else if (text.trim().length > maxDecisionTextLength)
      found.text = `Text volby může mít nejvýše ${maxDecisionTextLength} znaků.`;
    if (!target) found.targetSceneId = 'Vyberte cílovou scénu.';
    setErrors(found);
    if (!Object.keys(found).length) {
      const input = { text: text.trim(), targetSceneId };
      save.mutate(decision ? input : { sceneId: scene.id, ...input });
    }
  };
  const conflict = save.error?.code === 'decisionChanged';
  const cancel = () => {
    if (conflict) queryClient.invalidateQueries({ queryKey: storyKey(scene.storyId) });
    onCancel();
  };
  const resetError = (key) => {
    setErrors(({ [key]: _removed, ...rest }) => rest);
    if (!conflict) save.reset();
  };
  const busy = save.isPending;

  return (
    <FormDialog title={decision ? 'Upravit rozhodnutí' : 'Přidat rozhodnutí'} busy={busy} onCancel={cancel}>
      <Stack component="form" noValidate onSubmit={submit} spacing={2.5}>
        <Typography color="textSecondary">
          Výchozí scéna: <strong>{scene.name}</strong>
        </Typography>
        <TextField
          autoFocus
          required
          label="Text volby"
          value={text}
          disabled={busy}
          onChange={(event) => {
            setText(event.target.value);
            resetError('text');
          }}
          error={Boolean(errors.text)}
          helperText={errors.text ?? `${text.length} / ${maxDecisionTextLength}`}
        />
        <TextField
          select
          required
          label="Cílová scéna"
          value={target?.id ?? ''}
          disabled={busy}
          onChange={(event) => {
            setTargetSceneId(event.target.value);
            resetError('targetSceneId');
          }}
          error={Boolean(errors.targetSceneId)}
          helperText={errors.targetSceneId}
        >
          {targets.map((item) => (
            <MenuItem key={item.id} value={item.id} sx={{ whiteSpace: 'normal' }}>
              {item.name}
            </MenuItem>
          ))}
        </TextField>
        {save.isError && !Object.keys(errors).length && <ErrorMessage error={save.error} />}
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 1 }}>
          <Button variant="outlined" color="inherit" disabled={busy} onClick={cancel}>
            {conflict ? 'Zahodit změny a načíst rozhodnutí' : 'Zrušit'}
          </Button>
          <Button variant="contained" type="submit" disabled={busy}>
            {busy ? 'Ukládám…' : 'Uložit rozhodnutí'}
          </Button>
        </Box>
      </Stack>
    </FormDialog>
  );
}

export function DecisionActions({ scene, decision, sceneList, onSaved }) {
  const [open, setOpen] = useState(false);
  const { api } = useApi();
  const confirm = useConfirm();
  const messages = useMessages();
  const queryClient = useQueryClient();
  const removed = () => {
    messages.success('Rozhodnutí bylo odstraněno.');
    onSaved();
  };
  const remove = useMutation({
    mutationFn: () => api.decisionDelete({ sceneId: scene.id, decisionId: decision.id }),
    onSuccess: async (result) => {
      await savedScene(queryClient, result.scene);
      removed();
    },
    onError: async (error) => {
      if (isUncertainWrite(error)) {
        const fresh = await refreshStory(api, queryClient, scene.storyId);
        const source = fresh?.sceneList?.find((item) => item.id === scene.id);
        if (source && !source.decisions.some((item) => item.id === decision.id)) {
          queryClient.invalidateQueries({ queryKey: storyListKey });
          removed();
          return;
        }
      } else {
        queryClient.invalidateQueries({ queryKey: storyKey(scene.storyId) });
      }
      messages.error(error);
    },
  });
  const confirmRemoval = async () => {
    if (
      await confirm({
        title: 'Odstranit rozhodnutí?',
        message: `Opravdu chcete odstranit volbu „${decision.text}“?`,
        details: 'Cílová scéna zůstane zachována.',
        destructive: true,
        confirmLabel: 'Odstranit',
      })
    )
      remove.mutate();
  };

  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
      <Button
        size="small"
        disabled={remove.isPending}
        onClick={() => setOpen(true)}
        aria-label={`Upravit rozhodnutí „${decision.text}“`}
      >
        Upravit
      </Button>
      <Button
        size="small"
        color="error"
        disabled={remove.isPending}
        onClick={confirmRemoval}
        aria-label={`Odstranit volbu „${decision.text}“`}
      >
        Odstranit volbu
      </Button>
      {open && (
        <DecisionForm
          scene={scene}
          decision={decision}
          targets={sceneList.filter((item) => item.id !== scene.id && item.storyId === scene.storyId)}
          onCancel={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            onSaved();
          }}
        />
      )}
    </Box>
  );
}

// US3, A3: an ending cannot have decisions, so offer the author to turn it into a regular scene.
function FinalSceneNotice({ scene, onChanged }) {
  const { api } = useApi();
  const messages = useMessages();
  const queryClient = useQueryClient();
  const change = useMutation({
    mutationFn: () => updateDraft(api, { scene }, { type: 'regular' }),
    onSuccess: async (result) => {
      // Before the refreshed scene replaces this notice, so that the focus can move to the new button.
      onChanged();
      await savedScene(queryClient, result.scene);
      messages.success('Typ scény byl změněn na běžnou.');
    },
    onError: (error) => {
      messages.error(error);
      if (!isUncertainWrite(error)) queryClient.invalidateQueries({ queryKey: storyKey(scene.storyId) });
    },
  });
  return (
    <>
      <Typography variant="body2" color="textSecondary" sx={{ mt: 1.5 }}>
        Z koncové scény nelze přidat rozhodnutí. Změňte typ scény na běžnou.
      </Typography>
      <Button variant="outlined" disabled={change.isPending} onClick={() => change.mutate()} sx={{ mt: 2 }}>
        {change.isPending ? 'Měním typ…' : 'Změnit na běžnou scénu'}
      </Button>
    </>
  );
}

export default function AddDecisionButton({ scene, sceneList, onSaved }) {
  const [open, setOpen] = useState(false);
  // After the type change the add button replaces the focused one, so keyboard users continue from it.
  // A ref and not state: the refreshed scene can be rendered before a state set just before it.
  const addButton = useRef(null);
  const focusAddButton = useRef(false);
  useEffect(() => {
    if (scene.type === 'final' || !focusAddButton.current) return;
    focusAddButton.current = false;
    addButton.current?.focus();
  }, [scene.type]);
  const targets = sceneList.filter((item) => item.id !== scene.id && item.storyId === scene.storyId);
  if (scene.type === 'final') {
    return (
      <FinalSceneNotice
        scene={scene}
        onChanged={() => {
          focusAddButton.current = true;
          onSaved();
        }}
      />
    );
  }
  if (!targets.length || scene.decisions.length >= maxDecisionsPerScene) {
    return (
      <Typography variant="body2" color="textSecondary" sx={{ mt: 1.5 }}>
        {!targets.length
          ? 'Nejprve přidejte další scénu, do které může volba vést.'
          : `Scéna již obsahuje maximální počet rozhodnutí (${maxDecisionsPerScene}).`}
      </Typography>
    );
  }
  return (
    <>
      <Button variant="outlined" ref={addButton} startIcon={<AddIcon />} onClick={() => setOpen(true)} sx={{ mt: 2 }}>
        Přidat rozhodnutí
      </Button>
      {open && (
        <DecisionForm
          scene={scene}
          targets={targets}
          onCancel={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            onSaved();
          }}
        />
      )}
    </>
  );
}
