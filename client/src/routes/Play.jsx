import { useParams } from 'react-router-dom';
import PlaythroughView from '../playthrough/PlaythroughView.jsx';

// Playthrough screen. The scene, decisions and errors are in PlaythroughView (Continue Playthrough);
// Route - Play adds the rest of the page around it (e.g. rating at the end via the `end` prop).
export default function Play() {
  const { playthroughId } = useParams();
  return <PlaythroughView key={playthroughId} playthroughId={playthroughId} />;
}
