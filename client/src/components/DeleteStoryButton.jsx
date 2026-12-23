import { Button } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { isUncertainWrite } from '../api/apiClient.js';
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
    mutationFn: async () => {
      try {
        return await (ownDraft ? api.storyDeleteDraft(id) : api.storyDelete(id));
      } catch (error) {
        if (!isUncertainWrite(error)) throw error;
        // A missing story may still be awaiting cleanup. Never repeat a delete to find out.
        try {
          await api.storyGet(id);
        } catch (readError) {
          if (readError.status === 404 && readError.code === 'storyNotFound') return { unavailable: true };
        }
        throw error;
      }
    },
    onSuccess: (result) => {
      if (!inList) navigate(own ? paths.myStories : paths.storyLibrary, { replace: true });
      queryClient.removeQueries({ queryKey: storyKey(id) });
      queryClient.removeQueries({ queryKey: ratingStatsKey(id) });
      queryClient.removeQueries({ queryKey: storyVoteKey(user?.id, id) });
      queryClient.removeQueries({ predicate: (query) => query.state.data?.playthrough?.storyId === id });
      refresh();
      if (result.unavailable) messages.info(ownDraft ? 'Koncept už není k dispozici.' : 'Příběh už není k dispozici.');
      else if (result.pending) messages.info('Příběh je skrytý. Mazání souvisejících dat bude dokončeno automaticky.');
      else messages.success(ownDraft ? 'Koncept byl smazán.' : 'Příběh byl smazán.');
    },
    onError: (error) => {
      messages.error(error);
      if (isUncertainWrite(error)) return;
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
