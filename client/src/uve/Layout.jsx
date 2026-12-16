import { useState } from 'react';
import {
  AppBar,
  Avatar,
  Box,
  Button,
  Chip,
  Container,
  Divider,
  Drawer,
  FormControlLabel,
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  Menu,
  MenuItem,
  Switch,
  Tab,
  Tabs,
  Toolbar,
  Typography,
} from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { BookIcon, MenuIcon } from '../components/icons.jsx';
import { useMessages } from '../components/Messages.jsx';
import { useApi } from './ApiContext.jsx';
import AppBreadcrumbs from './Breadcrumbs.jsx';
import { paths } from './paths.js';
import { APP_NAME } from './Root.jsx';
import { currentUserKey, signedOutKey, useCurrentUser } from './useCurrentUser.js';

// Main navigation. `profile` hides an item from users without that profile.
export const navigation = [
  { to: paths.storyLibrary, label: 'Katalog příběhů' },
  { to: paths.myStories, label: 'Moje příběhy' },
  { to: paths.myPlaythroughs, label: 'Moje hraní' },
  { to: paths.auditLog, label: 'Audit log', profile: 'Authorities' },
];

const initials = (name = '') =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('') || '?';

function Brand() {
  return (
    <Box
      component={Link}
      to={paths.storyLibrary}
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        color: 'text.primary',
        textDecoration: 'none',
        flexShrink: 0,
      }}
    >
      <Box
        sx={{
          width: 32,
          height: 32,
          borderRadius: 2,
          display: 'grid',
          placeItems: 'center',
          color: '#fff',
          background: 'linear-gradient(135deg, #5b3fc4 0%, #8a5cf0 60%, #e0892c 140%)',
        }}
      >
        <BookIcon sx={{ fontSize: 20 }} />
      </Box>
      <Typography sx={{ fontWeight: 800, fontSize: { xs: '1rem', sm: '1.1rem' }, whiteSpace: 'nowrap' }}>
        {APP_NAME}
      </Typography>
    </Box>
  );
}

function useLogout(onDone) {
  const { api } = useApi();
  const messages = useMessages();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: () => api.logout(),
    onSuccess: async () => {
      await queryClient.cancelQueries();
      // Marked as an explicit logout: the auth guard then does not add ?returnTo= for the next user.
      queryClient.setQueryData(signedOutKey, true);
      queryClient.setQueryData(currentUserKey, null);
      queryClient.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'auth' });
      onDone?.();
      navigate(paths.login, { replace: true });
    },
    onError: () => {
      // The session cookie may still be valid. Let the user try again.
      onDone?.();
      messages.error('Odhlášení se nepodařilo ověřit. Zkuste to prosím znovu.');
    },
  });
}

// Development only: switch between mock data and the backend (also on the login page).
export function DataSourceSwitch({ onSwitch }) {
  const { mock, setMock, canSwitchSource } = useApi();
  if (!canSwitchSource || !setMock) return null;
  const change = (event) => {
    onSwitch?.();
    setMock(event.target.checked);
  };
  return (
    <FormControlLabel
      sx={{ mx: 0 }}
      control={<Switch size="small" checked={mock} onChange={change} />}
      label={<Typography variant="body2">Mock data</Typography>}
    />
  );
}

// Avatar with a menu: who is signed in, profiles, data source (development) and logout.
function UserMenu() {
  const { user, isLoading } = useCurrentUser();
  const [anchor, setAnchor] = useState(null);
  const logout = useLogout(() => setAnchor(null));

  if (isLoading) return null;
  // Signed out (or backend down): the data source switch stays reachable next to the sign-in button.
  if (!user) {
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
        <DataSourceSwitch />
        <Button variant="contained" component={Link} to={paths.login}>
          Přihlásit
        </Button>
      </Box>
    );
  }
  const displayName = user.name?.trim() || user.email || 'Přihlášený uživatel';
  const letters = initials(displayName);
  const label = letters.length > 1 ? `Uživatel ${displayName} · ${letters}` : `Uživatel ${displayName}`;
  return (
    <>
      <IconButton onClick={(event) => setAnchor(event.currentTarget)} aria-label={label} sx={{ p: 0.5 }}>
        <Avatar
          src={user.picture ?? undefined}
          alt={displayName}
          sx={{ width: 36, height: 36, bgcolor: 'primary.main', fontSize: '0.95rem' }}
        >
          {letters}
        </Avatar>
      </IconButton>
      <Menu
        anchorEl={anchor}
        open={Boolean(anchor)}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { minWidth: 240, mt: 1 } } }}
      >
        <Box sx={{ px: 2, py: 1 }}>
          <Typography sx={{ fontWeight: 700 }}>{displayName}</Typography>
          {user.email && user.email !== displayName && (
            <Typography variant="body2" color="text.secondary">
              {user.email}
            </Typography>
          )}
          <Box sx={{ display: 'flex', gap: 0.5, mt: 1, flexWrap: 'wrap' }}>
            {user.profileList?.map((profile) => (
              <Chip key={profile} label={profile} color={profile === 'Authorities' ? 'secondary' : 'primary'} />
            ))}
          </Box>
        </Box>
        <Divider />
        <Box sx={{ px: 2, py: 0.5 }}>
          <DataSourceSwitch onSwitch={() => setAnchor(null)} />
        </Box>
        <MenuItem
          onClick={() => logout.mutate()}
          disabled={logout.isPending}
          sx={{ color: 'error.main', fontWeight: 600 }}
        >
          Odhlásit
        </MenuItem>
      </Menu>
    </>
  );
}

// UVE layout: header (brand, breadcrumbs, user), navigation tabs and the current route below.
export default function Layout() {
  const { hasProfile, user } = useCurrentUser();
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const logout = useLogout(() => setMenuOpen(false));
  const items = navigation.filter((item) => !item.profile || hasProfile(item.profile));
  const active =
    items.find((item) => location.pathname === item.to || location.pathname.startsWith(`${item.to}/`))?.to ?? false;
  const closeMenu = () => setMenuOpen(false);

  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <AppBar position="sticky" color="inherit" elevation={0}>
        <Toolbar sx={{ gap: { xs: 0.5, sm: 2 }, minHeight: { xs: 60 } }}>
          <IconButton
            edge="start"
            aria-label="Otevřít menu"
            onClick={() => setMenuOpen(true)}
            sx={{ display: { md: 'none' } }}
          >
            <MenuIcon />
          </IconButton>
          <Brand />
          <Divider orientation="vertical" flexItem sx={{ my: 1.5, display: { xs: 'none', sm: 'block' } }} />
          <Box sx={{ flexGrow: 1, minWidth: 0, display: { xs: 'none', sm: 'block' } }}>
            <AppBreadcrumbs />
          </Box>
          <Box sx={{ flexGrow: 1, display: { xs: 'block', sm: 'none' } }} />
          <UserMenu />
        </Toolbar>
        <Box component="nav" aria-label="Hlavní navigace" sx={{ display: { xs: 'none', md: 'block' }, px: 2 }}>
          <Tabs value={active} textColor="primary" indicatorColor="primary" sx={{ minHeight: 44 }}>
            {items.map((item) => (
              <Tab
                key={item.to}
                value={item.to}
                label={item.label}
                component={NavLink}
                to={item.to}
                sx={{ minHeight: 44, textTransform: 'none', fontWeight: 600 }}
              />
            ))}
          </Tabs>
        </Box>
      </AppBar>

      <Drawer open={menuOpen} onClose={closeMenu}>
        <Box sx={{ width: 280 }} role="presentation">
          <Box sx={{ p: 2 }}>
            <Brand />
          </Box>
          <Divider />
          <List component="nav" aria-label="Hlavní navigace">
            {items.map((item) => (
              <ListItemButton
                key={item.to}
                component={NavLink}
                to={item.to}
                onClick={closeMenu}
                selected={active === item.to}
              >
                <ListItemText primary={item.label} slotProps={{ primary: { sx: { fontWeight: 600 } } }} />
              </ListItemButton>
            ))}
          </List>
          {user && (
            <>
              <Divider />
              <Box sx={{ p: 2, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                <Typography sx={{ fontWeight: 600 }} noWrap>
                  {user.name?.trim() || user.email || 'Přihlášený uživatel'}
                </Typography>
                <Button color="error" onClick={() => logout.mutate()} disabled={logout.isPending}>
                  Odhlásit
                </Button>
              </Box>
              <Box sx={{ px: 2, pb: 2 }}>
                <DataSourceSwitch />
              </Box>
            </>
          )}
        </Box>
      </Drawer>

      <Container component="main" maxWidth="lg" sx={{ py: 3, flexGrow: 1 }}>
        <Box sx={{ display: { xs: 'block', sm: 'none' }, mb: 2 }}>
          <AppBreadcrumbs />
        </Box>
        <Outlet />
      </Container>
    </Box>
  );
}
