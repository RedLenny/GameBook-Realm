import { Box, Button, MenuItem, TextField } from '@mui/material';
import { useEffect, useState } from 'react';
import { ENTITY_TYPES, OBJECT_ID, RESULTS, hasFilter } from './labels.js';

const ALL = '';
// "Vše" stays visible in a select with no value.
const selectSlots = { select: { displayEmpty: true }, inputLabel: { shrink: true } };

// Filter of the audit log (AuditFilter in the Application book): object type and result apply at once,
// user ID and story ID after "Filtrovat" (Enter). `filter` is the applied filter, onChange gets the new one.
export default function AuditFilter({ filter, onChange }) {
  const [actorId, setActorId] = useState(filter.actorId ?? '');
  const [storyId, setStoryId] = useState(filter.storyId ?? '');
  const [touched, setTouched] = useState(false);
  // A filter set from outside (a row's "Jen tento uživatel", Back) shows up in the fields.
  useEffect(() => {
    setActorId(filter.actorId ?? '');
  }, [filter.actorId]);
  useEffect(() => {
    setStoryId(filter.storyId ?? '');
  }, [filter.storyId]);

  const storyIdInvalid = storyId.trim() !== '' && !OBJECT_ID.test(storyId.trim());
  const apply = (next) => onChange({ ...filter, ...next });
  const submit = (event) => {
    event.preventDefault();
    setTouched(true);
    if (storyIdInvalid) return;
    apply({ actorId: actorId.trim() || undefined, storyId: storyId.trim().toLowerCase() || undefined });
  };

  return (
    <Box
      component="form"
      role="search"
      aria-label="Filtr audit logu"
      noValidate
      onSubmit={submit}
      sx={{
        display: 'grid',
        gap: 2,
        mb: 3,
        alignItems: 'start',
        gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: '10rem 10rem 1fr 1fr auto' },
      }}
    >
      <TextField
        select
        size="small"
        label="Objekt"
        value={filter.entityType ?? ALL}
        slotProps={selectSlots}
        onChange={(event) => apply({ entityType: event.target.value || undefined })}
      >
        <MenuItem value={ALL}>Vše</MenuItem>
        {ENTITY_TYPES.map((item) => (
          <MenuItem key={item.value} value={item.value}>
            {item.label}
          </MenuItem>
        ))}
      </TextField>
      <TextField
        select
        size="small"
        label="Výsledek"
        value={filter.result ?? ALL}
        slotProps={selectSlots}
        onChange={(event) => apply({ result: event.target.value || undefined })}
      >
        <MenuItem value={ALL}>Vše</MenuItem>
        {RESULTS.map((item) => (
          <MenuItem key={item.value} value={item.value}>
            {item.label}
          </MenuItem>
        ))}
      </TextField>
      <TextField
        size="small"
        label="ID uživatele"
        value={actorId}
        slotProps={{ htmlInput: { maxLength: 200 } }}
        onChange={(event) => setActorId(event.target.value)}
      />
      <TextField
        size="small"
        label="ID příběhu"
        value={storyId}
        slotProps={{ htmlInput: { maxLength: 24 } }}
        onChange={(event) => setStoryId(event.target.value)}
        error={touched && storyIdInvalid}
        helperText={touched && storyIdInvalid ? 'ID příběhu má 24 znaků (0–9, a–f).' : undefined}
      />
      <Box sx={{ display: 'flex', gap: 1, gridColumn: { sm: '1 / -1', lg: 'auto' } }}>
        <Button type="submit" variant="contained">
          Filtrovat
        </Button>
        {hasFilter(filter) && (
          <Button
            onClick={() => {
              setTouched(false);
              onChange({});
            }}
          >
            Zrušit filtr
          </Button>
        )}
      </Box>
    </Box>
  );
}
