import { Box, Typography } from '@mui/material';

// Page heading as in the wireframes: title, a grey line below ("Typ: Běžná · Příběh: Ztracený důkaz")
// and actions on the right (e.g. "+ Přidat rozhodnutí").
export default function PageHeader({ title, meta, actions }) {
  const parts = [].concat(meta ?? []).filter(Boolean);
  return (
    <Box
      sx={{
        display: 'flex',
        gap: 2,
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        mb: 3,
      }}
    >
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="h1">{title}</Typography>
        {parts.length > 0 && (
          <Typography color="text.secondary" sx={{ mt: 0.5 }}>
            {parts.join(' · ')}
          </Typography>
        )}
      </Box>
      {actions && <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', minWidth: 0 }}>{actions}</Box>}
    </Box>
  );
}
