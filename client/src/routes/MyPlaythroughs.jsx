import { Box, Tab, Tabs } from '@mui/material';
import { useSearchParams } from 'react-router-dom';
import PageHeader from '../components/PageHeader.jsx';
import FinishedPlaythroughs from '../playthrough/FinishedPlaythroughs.jsx';
import InProgressPlaythroughs from '../playthrough/InProgressPlaythroughs.jsx';

const TABS = [
  {
    value: 'inProgress',
    label: 'Rozehrané',
    title: 'Moje rozehrané příběhy',
    meta: 'Vyberte si příběh a pokračujte v hraní od posledního uloženého postupu.',
  },
  {
    value: 'finished',
    label: 'Dohrané',
    title: 'Moje dohrané příběhy',
    meta: 'Příběhy, které jste dohráli do konce. Z konce příběhu ho můžete ohodnotit.',
  },
];

// My Playthroughs route (/my/playthroughs): the player's playthroughs from playthrough/list in two tabs,
// "Rozehrané" (Continue Playthrough, default) and "Dohrané". The tab lives in the URL (?state=finished).
export default function MyPlaythroughs() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((item) => item.value === params.get('state')) ?? TABS[0];
  return (
    <>
      <PageHeader title={tab.title} meta={tab.meta} />
      <Box sx={{ borderBottom: 1, borderColor: 'divider', mb: 2 }}>
        <Tabs
          value={tab.value}
          aria-label="Stav hraní"
          onChange={(_, value) => setParams(value === 'inProgress' ? {} : { state: value }, { replace: true })}
        >
          {TABS.map((item) => (
            <Tab key={item.value} value={item.value} label={item.label} />
          ))}
        </Tabs>
      </Box>
      {tab.value === 'finished' ? <FinishedPlaythroughs /> : <InProgressPlaythroughs />}
    </>
  );
}
