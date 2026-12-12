import PageHeader from '../components/PageHeader.jsx';
import InProgressPlaythroughs from '../playthrough/InProgressPlaythroughs.jsx';

// "Moje rozehrané příběhy" (Continue Playthrough). Route - My Stories / My Playthroughs can add finished playthroughs.
export default function MyPlaythroughs() {
  return (
    <>
      <PageHeader title="Moje rozehrané příběhy" meta="Vyberte si příběh a pokračujte v hraní od posledního uloženého postupu." />
      <InProgressPlaythroughs />
    </>
  );
}
