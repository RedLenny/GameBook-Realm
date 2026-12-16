import { useEffect, useRef, useState } from 'react';
import { Box, Button, IconButton, InputAdornment, MenuItem, TextField } from '@mui/material';
import { CloseIcon, SearchIcon } from './icons.jsx';

// Longest query the backend accepts (searchStories, server/src/services/discovery/commands/storySearch.js).
export const maxSearchLength = 120;

/**
 * Search field of the story catalogue. It reports the trimmed text with onSearch(query), after a short pause
 * in typing, at once on Enter and with '' when cleared. The same query is never reported twice in a row.
 *   <StorySearchBar value={query} onSearch={setQuery} />
 * `value` is the current query of the screen (e.g. from the address); when it changes the field follows it.
 */
export default function StorySearchBar({
  genre = '',
  genreList = [],
  onGenreChange,
  value = '',
  onSearch,
  delay = 400,
  label = 'Hledat příběh podle názvu',
  disabled = false,
  autoFocus = false,
}) {
  const [text, setText] = useState(value);
  const reported = useRef(value.trim());
  const timer = useRef(null);
  const onSearchRef = useRef(onSearch);
  onSearchRef.current = onSearch;

  const cancelPause = () => {
    clearTimeout(timer.current);
    timer.current = null;
  };

  const report = (raw) => {
    const query = raw.trim();
    if (query === reported.current) return;
    reported.current = query;
    onSearchRef.current?.(query);
  };

  // The screen changed the query (back button, a link): follow it without reporting it again.
  useEffect(() => {
    cancelPause();
    reported.current = value.trim();
    setText(value);
  }, [value]);

  useEffect(() => cancelPause, []);

  // The pause is started by typing and cancelled by Enter, clear and a change from the screen, so an old text is never reported late.
  const change = (event) => {
    const next = event.target.value;
    setText(next);
    cancelPause();
    timer.current = setTimeout(() => report(next), delay);
  };

  const submit = (event) => {
    event.preventDefault();
    cancelPause();
    report(text);
  };

  const clear = () => {
    cancelPause();
    setText('');
    report('');
  };

  return (
    <Box
      component="form"
      role="search"
      onSubmit={submit}
      sx={{
        display: 'flex',
        alignItems: 'stretch',
        gap: 1.5,
        flexWrap: 'wrap',
        minWidth: 0,
      }}
    >
      <TextField
        sx={{ flex: '1 1 270px', minWidth: 0 }}
        type="search"
        fullWidth
        label={label}
        value={text}
        disabled={disabled}
        autoFocus={autoFocus}
        onChange={change}
        slotProps={{
          htmlInput: { maxLength: maxSearchLength },
          input: {
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon color="action" />
              </InputAdornment>
            ),
            endAdornment: text && (
              <InputAdornment position="end">
                <IconButton size="small" aria-label="Vymazat hledání" onClick={clear} edge="end">
                  <CloseIcon fontSize="small" />
                </IconButton>
              </InputAdornment>
            ),
          },
        }}
      />
      {onGenreChange && (
        <TextField
          select
          label="Žánr"
          disabled={disabled}
          value={genre}
          slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
          onChange={(event) => onGenreChange(event.target.value)}
          sx={{ flex: '1 1 160px', minWidth: 0 }}
        >
          <MenuItem value="">Všechny žánry</MenuItem>
          {[...new Set([...genreList, genre].filter(Boolean))].map((item) => (
            <MenuItem key={item} value={item} sx={{ whiteSpace: 'normal' }}>
              {item}
            </MenuItem>
          ))}
        </TextField>
      )}
      <Button variant="outlined" type="submit" disabled={disabled}>
        Hledat
      </Button>
    </Box>
  );
}
