import { Alert, AlertTitle, Box, Button } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { storyKey, storySearchListKey } from '../playthrough/queries.js';
import { storyListKey } from '../routes/MyStories.jsx';
import { useApi } from '../uve/ApiContext.jsx';
import { useConfirm } from './ConfirmDialog.jsx';
import { useMessages } from './Messages.jsx';

const issueText = {
  missingInitialScene: 'Přidejte úvodní scénu.',
  missingFinalScene: 'Přidejte alespoň jednu koncovou scénu.',
  invalidDecision: 'Scéna obsahuje volbu, která v ní není povolená nebo vede do neexistující scény.',
  deadEndScene: 'Z této scény nevede cesta k žádnému konci.',
};

export function PublicationIssues({ issues, scenes, onSelect }) {
  if (!issues.length) return null;
  return (
    <Alert severity="error" sx={{ mb: 3 }}>
      <AlertTitle>Příběh nelze publikovat</AlertTitle>
      <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
        {issues.map(({ code, sceneId, decisionId, message }) => {
          const scene = scenes.find(({ id }) => id === sceneId);
          const decision = scene?.decisions.find(({ id }) => id === decisionId);
          return (
            <li key={JSON.stringify([code, sceneId, decisionId])}>
              {scene && (
                <Button size="small" color="inherit" onClick={() => onSelect(scene.id)}
                  sx={{ p: 0, minWidth: 0, mr: 1, verticalAlign: 'baseline', textTransform: 'none', textDecoration: 'underline' }}>
                  {scene.name}
                </Button>
              )}
              {decision && <strong>„{decision.text}“ </strong>}
              {issueText[code] ?? message ?? 'Zkontrolujte strukturu příběhu.'}
            </li>
          );
        })}
      </Box>
    </Alert>
  );
}

export default function PublishStoryButton({ storyId, onIssues }) {
  const { api } = useApi();
  const confirm = useConfirm();
  const messages = useMessages();
  const queryClient = useQueryClient();
  const key = storyKey(storyId);
  const publish = useMutation({
    mutationFn: () => api.storyPublish(storyId),
    onMutate: () => onIssues([]),
    onSuccess: async ({ story, uuAppErrorMap }) => {
      await queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData(key, (current) => ({ ...current, story: { ...current?.story, ...story } }));
      queryClient.invalidateQueries({ queryKey: key });
      queryClient.invalidateQueries({ queryKey: storyListKey });
      queryClient.invalidateQueries({ queryKey: storySearchListKey });
      if (uuAppErrorMap?.storyIndexUpdateFailed) {
        messages.warning('Příběh byl publikován. V katalogu se zobrazí později.');
      } else {
        messages.success('Příběh byl publikován.');
      }
    },
    onError: (error) => {
      if (error.code === 'publishCheckFailed' && error.details?.issueList?.length) {
        onIssues(error.details.issueList);
        return;
      }
      if (error.code === 'storyAlreadyPublished') queryClient.invalidateQueries({ queryKey: key });
      messages.error(error);
    },
  });

  const request = async () => {
    if (await confirm({
      title: 'Publikovat příběh?',
      message: 'Po publikaci si příběh budou moci zahrát ostatní hráči.',
      details: 'Scény a volby už pak nebude možné upravovat.',
      confirmLabel: 'Publikovat',
    })) publish.mutate();
  };
  return (
    <Button variant="contained" disabled={publish.isPending} onClick={request}>
      {publish.isPending ? 'Publikuji…' : 'Publikovat příběh'}
    </Button>
  );
}
