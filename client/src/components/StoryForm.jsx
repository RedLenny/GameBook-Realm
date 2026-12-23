import { useState } from 'react';
import { Autocomplete, Box, Button, Stack, TextField } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { storyLimits } from '../api/limits.js';
import { storyKey, storyListKey } from '../playthrough/queries.js';
import { useApi } from '../uve/ApiContext.jsx';
import { paths } from '../uve/paths.js';
import ErrorMessage from './ErrorMessage.jsx';
import FormDialog from './FormDialog.jsx';
import { useMessages } from './Messages.jsx';
import { invalidFields, updateDraft, useCreationKey } from './authoring.js';
import { AddIcon } from './icons.jsx';

const genres = [
  'Detektivka',
  'Dobrodružný',
  'Fantasy',
  'Historický',
  'Horor',
  'Komedie',
  'Romantický',
  'Sci-fi',
  'Thriller',
];

function validateStory({ name, description, genre }, original) {
  const errors = {};
  if (!name.trim()) errors.name = 'Zadejte název příběhu.';
  else if (name.length > storyLimits.maxNameLength && name !== original?.name)
    errors.name = `Název může mít nejvýše ${storyLimits.maxNameLength} znaků.`;
  if (description.length > storyLimits.maxDescriptionLength && description !== original?.description) {
    errors.description = `Popis může mít nejvýše ${storyLimits.maxDescriptionLength} znaků.`;
  }
  if (genre.length > storyLimits.maxGenreLength)
    errors.genre = `Žánr může mít nejvýše ${storyLimits.maxGenreLength} znaků.`;
  return errors;
}

// The same fields create a draft on My Stories and edit its header in the editor.
function StoryForm({ story: currentStory, onClose }) {
  const { api } = useApi();
  const creationKey = useCreationKey();
  const messages = useMessages();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // Keep the version the author started editing across background refreshes.
  const [story] = useState(currentStory);
  const [values, setValues] = useState({
    name: story?.name ?? '',
    description: story?.description ?? '',
    genre: story?.genre ?? '',
  });
  const [errors, setErrors] = useState({});
  const save = useMutation({
    mutationFn: (input) => (story ? updateDraft(api, { story }, input) : api.storyCreate(input, creationKey(input))),
    onSuccess: async ({ story: saved }) => {
      const key = storyKey(saved.id);
      await queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData(key, (current) => ({
        ...current,
        sceneList: current?.sceneList ?? [],
        story: { ...current?.story, ...saved },
      }));
      queryClient.invalidateQueries({ queryKey: storyListKey });
      if (story) queryClient.invalidateQueries({ queryKey: key });
      messages.success(story ? 'Příběh byl uložen.' : 'Příběh byl vytvořen.');
      onClose();
      if (!story) navigate(paths.storyEditor(saved.id));
    },
    onError: (error) => {
      if (story && ['userNotAuthorized', 'storyNotEditable', 'storyNotFound'].includes(error.code)) {
        messages.warning(error.message);
        queryClient.invalidateQueries({ queryKey: storyKey(story.id) });
        onClose();
        return;
      }
      setErrors(invalidFields(error, ['name', 'description', 'genre']));
    },
  });
  const conflict = save.error?.code === 'storyChanged';
  const cancel = () => {
    if (conflict) queryClient.invalidateQueries({ queryKey: storyKey(story.id) });
    onClose();
  };
  const change = (field, value) => {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors(({ [field]: _removed, ...rest }) => rest);
    if (!conflict) save.reset();
  };
  const submit = (event) => {
    event.preventDefault();
    if (save.isPending) return;
    const input = {
      name: values.name === story?.name ? values.name : values.name.trim(),
      description: values.description === story?.description ? values.description : values.description.trim(),
      genre: values.genre.trim(),
    };
    const found = validateStory(input, story);
    setErrors(found);
    if (!Object.keys(found).length) save.mutate({ ...input, genre: input.genre || null });
  };
  const counter = (field, limit) => {
    const value = values[field];
    if (value.length > limit && value === story?.[field]) {
      return `Původní text zůstane zachován. Při úpravě platí limit ${limit} znaků.`;
    }
    return `${value.length} / ${limit}`;
  };
  const busy = save.isPending;
  const title = story ? 'Upravit příběh' : 'Vytvořit příběh';

  return (
    <FormDialog title={title} busy={busy} onCancel={cancel}>
      <Stack component="form" noValidate onSubmit={submit} spacing={2.5} sx={{ pt: 1 }}>
        <TextField
          autoFocus
          required
          label="Název příběhu"
          value={values.name}
          disabled={busy}
          onChange={(event) => change('name', event.target.value)}
          error={Boolean(errors.name)}
          helperText={errors.name ?? counter('name', storyLimits.maxNameLength)}
        />
        <TextField
          multiline
          minRows={3}
          maxRows={7}
          label="Popis"
          value={values.description}
          disabled={busy}
          onChange={(event) => change('description', event.target.value)}
          error={Boolean(errors.description)}
          helperText={errors.description ?? counter('description', storyLimits.maxDescriptionLength)}
        />
        <Autocomplete
          freeSolo
          options={genres}
          inputValue={values.genre}
          disabled={busy}
          onInputChange={(_event, value) => change('genre', value)}
          renderInput={(params) => (
            <TextField
              {...params}
              label="Žánr"
              error={Boolean(errors.genre)}
              helperText={errors.genre ?? 'Vyberte žánr nebo napište vlastní.'}
            />
          )}
        />
        {save.isError && !Object.keys(errors).length && <ErrorMessage error={save.error} />}
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 1 }}>
          <Button variant="outlined" color="inherit" disabled={busy} onClick={cancel}>
            {conflict ? 'Zahodit změny a načíst příběh' : 'Zrušit'}
          </Button>
          <Button variant="contained" type="submit" disabled={busy}>
            {busy ? 'Ukládám…' : story ? 'Uložit příběh' : title}
          </Button>
        </Box>
      </Stack>
    </FormDialog>
  );
}

export default function StoryFormButton({ story }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant={story ? 'outlined' : 'contained'}
        onClick={() => setOpen(true)}
        startIcon={!story && <AddIcon />}
      >
        {story ? 'Upravit příběh' : 'Nový příběh'}
      </Button>
      {open && <StoryForm story={story} onClose={() => setOpen(false)} />}
    </>
  );
}
