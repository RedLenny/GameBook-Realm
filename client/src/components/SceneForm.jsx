import { useEffect, useState } from 'react';
import { Alert, Box, Button, CircularProgress, MenuItem, Stack, TextField } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useApi } from '../uve/ApiContext.jsx';
import ErrorMessage from './ErrorMessage.jsx';
import { useMessages } from './Messages.jsx';

// Limits and types as in the backend (server/src/services/limits.js).
export const sceneLimits = Object.freeze({ maxNameLength: 120, maxContentLength: 10000 });
export const sceneTypeLabels = Object.freeze({ initial: 'Úvodní', regular: 'Běžná', final: 'Koncová' });

const empty = { name: '', content: '', type: 'regular' };

// Client-side check before sending; the backend repeats it. Returns { name?, content?, type? } with messages.
export function validateScene({ name, content, type }) {
  const errors = {};
  if (!name.trim()) errors.name = 'Zadejte název scény.';
  else if (name.trim().length > sceneLimits.maxNameLength) errors.name = `Název může mít nejvýše ${sceneLimits.maxNameLength} znaků.`;
  if (!content.trim()) errors.content = 'Zadejte text scény.';
  else if (content.length > sceneLimits.maxContentLength) errors.content = `Text může mít nejvýše ${sceneLimits.maxContentLength} znaků.`;
  if (!(type in sceneTypeLabels)) errors.type = 'Vyberte typ scény.';
  return errors;
}

// Backend errors that belong to one field are shown at that field, everything else in a box above the buttons.
// The messages come from the backend (Application Model → updateScene / createScene).
const FIELD_OF_CODE = { initialSceneAlreadyExists: 'type', finalSceneHasDecisions: 'type' };

function splitServerError(error) {
  const code = error?.code;
  if (code === 'invalidDtoIn' && Array.isArray(error.details?.fields)) {
    const fields = Object.fromEntries(error.details.fields
      .filter((field) => ['name', 'content', 'type'].includes(field))
      .map((field) => [field, 'Hodnota není platná.']));
    if (Object.keys(fields).length) return { fields, general: null };
  }
  if (FIELD_OF_CODE[code]) return { fields: { [FIELD_OF_CODE[code]]: error.message }, general: null };
  return { fields: {}, general: error };
}

/**
 * Form of one scene (name, text, type) for the story editor (Application Model → Components: SceneForm, props scene, readOnly).
 *   <SceneForm scene={scene} readOnly={story.state !== 'draft'} onSaved={(scene) => ...} />   edit → scene/update
 *   <SceneForm scene={{ storyId }} onSaved={...} />                                           new  → scene/create
 * A scene without `id` is a new one. readOnly (published story) shows the scene without the buttons.
 * After saving it shows a message, refreshes the cached story (query key ['story', ...]) and calls onSaved(scene).
 * Deleting a scene (scene/delete) is not part of this form yet.
 */
export default function SceneForm({ scene, readOnly = false, onSaved, onCancel }) {
  const { api } = useApi();
  const messages = useMessages();
  const queryClient = useQueryClient();
  const editing = Boolean(scene?.id);

  const valuesOf = (source) => (source?.id ? { name: source.name, content: source.content, type: source.type } : empty);
  const [values, setValues] = useState(() => valuesOf(scene));
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState(null);

  // A different scene, or the same one saved elsewhere, replaces what is in the form.
  useEffect(() => {
    setValues(valuesOf(scene));
    setErrors({});
    setServerError(null);
  }, [scene?.id, scene?.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useMutation({
    mutationFn: (input) => (editing
      ? api.sceneUpdate({ id: scene.id, ...input })
      : api.sceneCreate({ storyId: scene?.storyId, ...input })),
    onSuccess: async (result) => {
      setServerError(null);
      setErrors({});
      messages.success(editing ? 'Scéna byla uložena.' : 'Scéna byla vytvořena.');
      if (!editing) setValues(empty);
      // Wait for the refreshed story, so a screen that closes the form on onSaved shows the saved scene, not the old one.
      await queryClient.invalidateQueries({ queryKey: ['story'] });
      onSaved?.(result.scene);
    },
    onError: (error) => {
      const { fields, general } = splitServerError(error);
      setErrors(fields);
      setServerError(general);
    },
  });

  const changed = !editing
    || values.name.trim() !== scene.name || values.content !== scene.content || values.type !== scene.type;
  const busy = save.isPending;

  const change = (field) => (event) => {
    setValues((current) => ({ ...current, [field]: event.target.value }));
    // The user is fixing it: drop the old message of this field.
    setErrors(({ [field]: _removed, ...rest }) => rest);
  };

  const submit = (event) => {
    event.preventDefault();
    if (readOnly || busy || !changed) return;
    const found = validateScene(values);
    setErrors(found);
    setServerError(null);
    if (Object.keys(found).length) return;
    save.mutate({ name: values.name.trim(), content: values.content, type: values.type });
  };

  return (
    <Box component="form" noValidate onSubmit={submit} aria-label={editing ? 'Úprava scény' : 'Nová scéna'}>
      <Stack spacing={2.5}>
        <TextField
          label="Název scény" value={values.name} onChange={change('name')} required fullWidth
          disabled={readOnly || busy} error={Boolean(errors.name)}
          helperText={errors.name ?? `${values.name.length} / ${sceneLimits.maxNameLength}`}
        />
        <TextField
          select label="Typ scény" value={values.type} onChange={change('type')} required fullWidth
          disabled={readOnly || busy} error={Boolean(errors.type)}
          helperText={errors.type ?? 'Příběh může mít jen jednu úvodní scénu; koncová scéna nemá rozhodnutí.'}
        >
          {Object.entries(sceneTypeLabels).map(([type, label]) => <MenuItem key={type} value={type}>{label}</MenuItem>)}
        </TextField>
        <TextField
          label="Text scény" value={values.content} onChange={change('content')} required fullWidth multiline minRows={6}
          disabled={readOnly || busy} error={Boolean(errors.content)}
          helperText={errors.content ?? `${values.content.length} / ${sceneLimits.maxContentLength}`}
        />
        {readOnly && <Alert severity="info">Scény publikovaného příběhu nelze upravovat.</Alert>}
        {serverError && <ErrorMessage error={serverError} />}
        {!readOnly && (
          <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
            {onCancel && <Button variant="outlined" color="inherit" onClick={onCancel} disabled={busy}>Zrušit</Button>}
            <Button
              type="submit" variant="contained" disabled={busy || !changed}
              startIcon={busy ? <CircularProgress size={16} color="inherit" /> : null}
            >
              {editing ? 'Uložit scénu' : 'Vytvořit scénu'}
            </Button>
          </Stack>
        )}
      </Stack>
    </Box>
  );
}
