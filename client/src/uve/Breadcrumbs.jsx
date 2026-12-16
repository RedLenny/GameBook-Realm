import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Breadcrumbs as MuiBreadcrumbs, Link as MuiLink, Typography } from '@mui/material';
import { Link, useMatches } from 'react-router-dom';
import { ChevronIcon } from '../components/icons.jsx';

const SlotContext = createContext(null);

// Holds names the screens fill in, e.g. the story name between "Moje příběhy" and "Editor příběhu".
export function BreadcrumbProvider({ children }) {
  const [slots, setSlots] = useState({});
  const value = useMemo(() => ({ slots, setSlots }), [slots]);
  return <SlotContext.Provider value={value}>{children}</SlotContext.Provider>;
}

// Fills a breadcrumb slot from a screen: useBreadcrumbSlot('story', story?.name).
export function useBreadcrumbSlot(name, label) {
  const context = useContext(SlotContext);
  const setSlots = context?.setSlots;
  useEffect(() => {
    if (!setSlots) return undefined;
    setSlots((current) => ({ ...current, [name]: label }));
    return () =>
      setSlots((current) => {
        const { [name]: _removed, ...rest } = current;
        return rest;
      });
  }, [name, label, setSlots]);
}

// Crumbs come from `handle.crumbs` of the deepest route: { label, to } or { slot: 'story' };
// the last item is the current page (handle.title). Slots without a value are skipped.
export default function AppBreadcrumbs() {
  const matches = useMatches();
  const slots = useContext(SlotContext)?.slots ?? {};
  const handle = [...matches].reverse().find((match) => match.handle?.crumbs || match.handle?.title)?.handle;
  if (!handle) return null;

  const items = (handle.crumbs ?? [])
    .map((item) => (item.slot ? { label: slots[item.slot] } : item))
    .filter((item) => item.label);
  if (handle.title && items.at(-1)?.label !== handle.title) items.push({ label: handle.title });

  return (
    <MuiBreadcrumbs
      aria-label="Drobečková navigace"
      separator={<ChevronIcon sx={{ fontSize: 18 }} />}
      sx={{ minWidth: 0, '& .MuiBreadcrumbs-li': { minWidth: 0, maxWidth: '100%' } }}
    >
      {items.map((item, index) => {
        const last = index === items.length - 1;
        if (last || !item.to) {
          return (
            <Typography
              key={index}
              color={last ? 'text.primary' : 'text.secondary'}
              noWrap
              sx={{ fontSize: '0.9rem', fontWeight: last ? 600 : 400 }}
              aria-current={last ? 'page' : undefined}
            >
              {item.label}
            </Typography>
          );
        }
        return (
          <MuiLink
            key={index}
            component={Link}
            to={item.to}
            underline="hover"
            color="text.secondary"
            noWrap
            sx={{ fontSize: '0.9rem' }}
          >
            {item.label}
          </MuiLink>
        );
      })}
    </MuiBreadcrumbs>
  );
}
