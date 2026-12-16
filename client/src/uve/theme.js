import { createTheme } from '@mui/material/styles';

// Look based on the team's wireframes: light surfaces, thin borders, bold headings,
// outlined badges and dialogs with a close button. Brand colour violet, accent amber.
const border = '#dfe1e8';

export const theme = createTheme({
  palette: {
    primary: { main: '#5b3fc4', dark: '#4330a0', light: '#ece8fb' },
    secondary: { main: '#e0892c' },
    success: { main: '#217547' },
    info: { main: '#2f6fd6' },
    background: { default: '#f4f5f9', paper: '#ffffff' },
    divider: border,
    text: { primary: '#1f2330', secondary: '#5d6273' },
  },
  shape: { borderRadius: 10 },
  typography: {
    fontFamily: '"Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
    h1: { fontSize: '1.75rem', fontWeight: 700, lineHeight: 1.25 },
    h2: { fontSize: '1.25rem', fontWeight: 700 },
    h3: { fontSize: '1.05rem', fontWeight: 700 },
    overline: { fontWeight: 700, letterSpacing: '0.08em', lineHeight: 1.6 },
    button: { textTransform: 'none', fontWeight: 600 },
  },
  components: {
    MuiCssBaseline: { styleOverrides: { body: { overflowWrap: 'anywhere' } } },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: { root: { borderRadius: 8, paddingInline: 16 } },
    },
    MuiToggleButton: { styleOverrides: { root: { color: '#53596a' } } },
    MuiPaper: { styleOverrides: { outlined: { borderColor: border } } },
    MuiAppBar: { styleOverrides: { root: { borderBottom: `1px solid ${border}` } } },
    MuiDialog: {
      styleOverrides: {
        paper: {
          borderRadius: 14,
          border: `1px solid ${border}`,
          '@media (max-width: 599px)': { margin: 12, width: 'calc(100% - 24px)', maxHeight: 'calc(100% - 24px)' },
        },
      },
    },
    MuiDialogTitle: { styleOverrides: { root: { fontWeight: 700, fontSize: '1.3rem', paddingRight: 56 } } },
    MuiDialogActions: { styleOverrides: { root: { padding: '8px 24px 20px', gap: 8, flexWrap: 'wrap' } } },
    MuiChip: { defaultProps: { size: 'small', variant: 'outlined' }, styleOverrides: { root: { fontWeight: 600 } } },
    MuiTableCell: {
      styleOverrides: {
        head: {
          fontWeight: 700,
          fontSize: '0.75rem',
          textTransform: 'uppercase',
          letterSpacing: '0.05em',
          backgroundColor: '#f1f2f6',
        },
      },
    },
    MuiAlert: {
      styleOverrides: {
        root: { borderRadius: 10, '@media (max-width: 599px)': { flexWrap: 'wrap' } },
        message: { minWidth: 0, '@media (max-width: 599px)': { flex: '1 1 70%' } },
      },
    },
  },
});
