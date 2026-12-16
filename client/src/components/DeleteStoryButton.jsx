import { Button } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  playthroughListKey,
  ratingStatsKey,
  storyKey,
  storyListKey,
  storySearchListKey,
  storyVoteKey,
} from '../playthrough/queries.js';
import { useApi } from '../uve/ApiContext.jsx';
import { paths } from '../uve/paths.js';
import { useCurrentUser } from '../uve/useCurrentUser.js';
import { useConfirm } from './ConfirmDialog.jsx';
import { useMessages } from './Messages.jsx';

export default function DeleteStoryButton({ story, inList = false }) {
  const { user, hasProfile } = useCurrentUser();
  const { api } = useApi();
  const queryClient = useQueryClient();
  const messages = useMessages();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const { id } = story;
  const own = user?.id === story.authorId;
  const ownDraft = own && story.state === 'draft';
  const refresh = () => {
    for (const queryKey of [storyListKey, storySearchListKey, playthroughListKey, ['audit']]) {
      queryClient.invalidateQueries({ queryKey });
    }
  };
  const remove = useMutation({
    mutationFn: () => (ownDraft ? api.storyDeleteDraft(id) : api.storyDelete(id)),
    onSuccess: (result) => {
      if (!inList) navigate(own ? paths.myStories : paths.storyLibrary, { replace: true });
      queryClient.removeQueries({ queryKey: storyKey(id) });
      queryClient.removeQueries({ queryKey: ratingStatsKey(id) });
      queryClient.removeQueries({ queryKey: storyVoteKey(user?.id, id) });
      queryClient.removeQueries({ predicate: (query) => query.state.data?.playthrough?.storyId === id });
      refresh();
      if (result.pending) messages.info('Příběh je skrytý. Mazání souvisejících dat bude dokončeno automaticky.');
      else messages.success(ownDraft ? 'Koncept byl smazán.' : 'Příběh byl smazán.');
    },
    onError: (error) => {
      messages.error(error);
      queryClient.invalidateQueries({ queryKey: storyKey(id) });
      refresh();
    },
  });
  if (!ownDraft && !hasProfile('Authorities')) return null;
  const label = ownDraft ? 'Smazat koncept' : 'Smazat příběh';
  const ask = async () => {
    if (
      await confirm({
        title: label + '?',
        message: `Opravdu chcete trvale smazat „${story.name}“?`,
        details: [
          ownDraft
            ? 'Smažou se všechny scény a rozhodnutí tohoto konceptu.'
            : 'Jako moderátor odstraníte celý příběh včetně scén, uložených hraní a hodnocení.',
          'Tuto akci nelze vrátit.',
        ],
        destructive: true,
        confirmLabel: 'Smazat',
      })
    )
      remove.mutate();
  };
  return (
    <Button
      color="error"
      size={inList ? 'small' : 'medium'}
      variant={inList ? 'text' : 'outlined'}
      aria-label={inList ? `${label} „${story.name}“` : label}
      disabled={remove.isPending}
      onClick={ask}
    >
      {label}
    </Button>
  );
}
