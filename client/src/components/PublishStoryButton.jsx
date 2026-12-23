import { useEffect, useRef } from 'react';
import { Alert, AlertTitle, Box, Button } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { isUncertainWrite } from '../api/apiClient.js';
import { storyKey, storyListKey, storySearchListKey } from '../playthrough/queries.js';
import { useApi } from '../uve/ApiContext.jsx';
import { useConfirm } from './ConfirmDialog.jsx';
import { useMessages } from './Messages.jsx';
import { refreshStory } from './authoring.js';

const issueText = {
  missingInitialScene: 'Přidejte úvodní scénu.',
  missingFinalScene: 'Přidejte alespoň jednu koncovou scénu.',
  invalidDecision: 'Scéna obsahuje volbu, která v ní není povolená nebo vede do neexistující scény.',
  deadEndScene: 'Z této scény nevede cesta k žádnému konci.',
};

// Shown right above the story graph. The publish button is at the top of the editor, so a failed check
// scrolls the page here; the author then sees the problems together with the graph.
export function PublicationIssues({ issues, scenes, onSelect }) {
  const box = useRef(null);
  useEffect(() => {
    if (!issues.length) return;
    box.current?.focus({ preventScroll: true });
    box.current?.scrollIntoView?.({ block: 'start' });
  }, [issues]);
  if (!issues.length) return null;
  return (
    <Alert ref={box} tabIndex={-1} severity="error" sx={{ mt: 3, scrollMarginTop: 120 }}>
      <AlertTitle>Příběh nelze publikovat</AlertTitle>
      <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
        {issues.map(({ code, sceneId, decisionId, message }) => {
          const scene = scenes.find(({ id }) => id === sceneId);
          const decision = scene?.decisions.find(({ id }) => id === decisionId);
          return (
            <li key={JSON.stringify([code, sceneId, decisionId])}>
              {scene && (
                <Button
                  size="small"
                  color="inherit"
                  onClick={() => onSelect(scene.id)}
                  sx={{
                    p: 0,
                    minWidth: 0,
                    mr: 1,
                    verticalAlign: 'baseline',
                    textTransform: 'none',
                    textDecoration: 'underline',
                  }}
                >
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

// A scene can have a valid route to an ending but still be unreachable from the start.
// Warn before locking the draft. The publication rules permit disconnected branches.
function publicationDetails(scenes) {
  const details = ['Scény a volby už pak nebude možné upravovat.'];
  const start = scenes.find((scene) => scene.type === 'initial');
  if (!start) return details;
  const byId = new Map(scenes.map((scene) => [scene.id, scene]));
  const reachable = new Set([start.id]);
  for (const id of reachable) {
    for (const decision of byId.get(id).decisions) {
      if (byId.has(decision.targetSceneId)) reachable.add(decision.targetSceneId);
    }
  }
  const unseen = scenes.filter((scene) => !reachable.has(scene.id));
  if (unseen.length) {
    const names = unseen
      .slice(0, 4)
      .map((scene) => '„' + scene.name + '“')
      .join(', ');
    details.unshift(
      `Z úvodní scény se nelze dostat do těchto scén: ${names}${unseen.length > 4 ? '…' : '.'}`,
      'Hráči proto nemohou navštívit všechny scény. Před publikací můžete doplnit chybějící volby.',
    );
  }
  return details;
}

export default function PublishStoryButton({ storyId, scenes = [], onIssues }) {
  const { api } = useApi();
  const confirm = useConfirm();
  const messages = useMessages();
  const queryClient = useQueryClient();
  const key = storyKey(storyId);
  const refreshLists = () => {
    queryClient.invalidateQueries({ queryKey: storyListKey });
    queryClient.invalidateQueries({ queryKey: storySearchListKey });
  };
  const publish = useMutation({
    mutationFn: () => api.storyPublish(storyId),
    onMutate: () => onIssues([]),
    onSuccess: async ({ story, uuAppErrorMap }) => {
      await queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData(key, (current) => ({ ...current, story: { ...current?.story, ...story } }));
      queryClient.invalidateQueries({ queryKey: key });
      refreshLists();
      if (uuAppErrorMap?.storyIndexUpdateFailed) {
        messages.warning('Příběh byl publikován. V katalogu se zobrazí později.');
      } else {
        messages.success('Příběh byl publikován.');
      }
    },
    onError: async (error) => {
      if (isUncertainWrite(error)) {
        const fresh = await refreshStory(api, queryClient, storyId);
        if (fresh?.story.state === 'published') {
          refreshLists();
          messages.success('Příběh je publikovaný.');
          return;
        }
      }
      if (error.code === 'publishCheckFailed' && error.details?.issueList?.length) {
        // The check may refer to a scene that was just added or renamed in another window.
        queryClient.invalidateQueries({ queryKey: key });
        onIssues(error.details.issueList);
        return;
      }
      if (error.code === 'storyAlreadyPublished') {
        queryClient.invalidateQueries({ queryKey: key });
        refreshLists();
      }
      messages.error(error);
    },
  });

  const request = async () => {
    if (
      await confirm({
        title: 'Publikovat příběh?',
        message: 'Po publikaci si příběh budou moci zahrát ostatní hráči.',
        details: publicationDetails(scenes),
        confirmLabel: 'Publikovat',
      })
    )
      publish.mutate();
  };
  return (
    <Button variant="contained" disabled={publish.isPending} onClick={request}>
      {publish.isPending ? 'Publikuji…' : 'Publikovat příběh'}
    </Button>
  );
}
