import { errorText } from '../components/ErrorMessage.jsx';
import { isApiError } from '../api/apiClient.js';

// Error messages from the business use cases, by the backend's error code.
// `retry`: the same action may succeed when tried again (technical errors).

// BUC Start Playthrough, alternative flows A1–A5.
export const START_ERRORS = {
  storyNotFound: { title: 'Příběh nebyl nalezen.', text: 'Příběh nebyl nalezen.' }, // A1
  storyNotPublished: { title: 'Příběh není dostupný', text: 'Tento příběh momentálně není dostupný pro hraní.' }, // A2
  initialSceneNotFound: {
    title: 'Chybí úvodní scéna',
    text: 'Příběh nelze spustit, protože nemá definovanou úvodní scénu.',
  }, // A3
  playthroughCreateFailed: {
    title: 'Chyba při zahájení hraní',
    text: 'Hraní příběhu se nepodařilo zahájit. Zkuste to prosím znovu.',
    retry: true,
  }, // A4
  sceneLoadFailed: {
    title: 'Chyba při načítání scény',
    text: 'Scénu se nepodařilo načíst. Zkuste to prosím znovu.',
    retry: true,
  }, // A5
};

// BUC Continue Playthrough, alternative flows A2–A6 (A1, no playthroughs, is an empty list, not an error).
export const CONTINUE_ERRORS = {
  userNotAuthorized: { title: 'Nedostatečné oprávnění', text: 'Nemáte oprávnění pokračovat v tomto hraní.' }, // A2
  playthroughNotInProgress: {
    title: 'Příběh již byl dokončen',
    text: 'Toto hraní je už dokončené. Můžete začít hrát znovu od začátku.',
  }, // A3
  playthroughAbandoned: {
    title: 'Hraní bylo ukončeno',
    text: 'Toto hraní bylo ukončeno, protože jste příběh začali hrát znovu od začátku.',
  },
  playthroughNotFound: { title: 'Hraní nebylo nalezeno', text: 'Hraní nebylo nalezeno.' },
  storyUnavailable: {
    title: 'Nedostupný příběh',
    text: 'V hraní nelze pokračovat, protože příběh nebo uložená scéna již nejsou dostupné.',
  }, // A4
  storyNotFound: {
    title: 'Nedostupný příběh',
    text: 'V hraní nelze pokračovat, protože příběh nebo uložená scéna již nejsou dostupné.',
  }, // A4
  playthroughLoadFailed: {
    title: 'Chyba při načítání hraní',
    text: 'Nepodařilo se načíst uložený postup. Zkuste to prosím znovu.',
    retry: true,
  }, // A5
  sceneLoadFailed: {
    title: 'Chyba při načítání hraní',
    text: 'Nepodařilo se načíst uložený postup. Zkuste to prosím znovu.',
    retry: true,
  }, // A5
};

// The first choice on the story detail and later choices on Play can both be out of date.
export const isStaleChoice = (error) =>
  isApiError(error) && ['playthroughChanged', 'decisionNotFound', 'playthroughNotInProgress'].includes(error.code);

// Saving a decision (BUC Continue Playthrough A6). The last saved scene stays on the screen.
export const CHOOSE_ERRORS = {
  ...CONTINUE_ERRORS,
  decisionSaveFailed: {
    title: 'Chyba při ukládání postupu',
    text: 'Nepodařilo se uložit váš postup. Zkuste to prosím znovu.',
    retry: true,
  },
  sceneLoadFailed: {
    title: 'Chyba při ukládání postupu',
    text: 'Nepodařilo se uložit váš postup. Zkuste to prosím znovu.',
    retry: true,
  },
  historyLimitExceeded: {
    title: 'Hraní je příliš dlouhé',
    text: 'Hraní dosáhlo maximálního počtu kroků. Začněte prosím znovu.',
  },
  playthroughChanged: {
    title: 'Hraní se mezitím změnilo',
    text: 'Hraní se mezitím změnilo (např. v jiném okně). Načetli jsme jeho aktuální stav.',
  },
};

// { title, text, retry } for an error; unknown codes and network errors keep the backend's message.
export function describeError(error, messages) {
  const known = isApiError(error) ? messages[error.code] : null;
  if (known) return known;
  const technical = !isApiError(error) || error.status >= 500 || error.status === 0;
  return { title: 'Něco se nepovedlo', text: errorText(error), retry: technical };
}
