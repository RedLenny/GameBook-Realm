// Czech labels for audit log values (auditLogSchema). Unknown values are shown as they are.

export const ENTITY_TYPES = [
  { value: 'story', label: 'Příběh' },
  { value: 'scene', label: 'Scéna' },
  { value: 'decision', label: 'Rozhodnutí' },
  { value: 'playthrough', label: 'Hraní' },
  { value: 'rating', label: 'Hodnocení' },
  { value: 'profile', label: 'Profil' },
];

export const RESULTS = [
  { value: 'success', label: 'Úspěch', color: 'success' },
  { value: 'denied', label: 'Zamítnuto', color: 'warning' },
  { value: 'error', label: 'Chyba', color: 'error' },
];

const OPERATIONS = {
  'story/create': 'Vytvoření příběhu',
  'story/update': 'Úprava příběhu',
  'story/publish': 'Publikování příběhu',
  'story/delete': 'Smazání příběhu',
  'story/deleteDraft': 'Smazání konceptu',
  'scene/create': 'Přidání scény',
  'scene/update': 'Úprava scény',
  'scene/delete': 'Odstranění scény',
  'decision/create': 'Přidání rozhodnutí',
  'decision/update': 'Úprava rozhodnutí',
  'decision/delete': 'Odstranění rozhodnutí',
  'playthrough/start': 'Zahájení hraní',
  'playthrough/chooseDecision': 'Volba rozhodnutí',
  'playthrough/finish': 'Dohrání příběhu',
  'rating/create': 'Ohodnocení příběhu',
  'profile/update': 'Změna nastavení správců',
};

export const entityTypeLabel = (value) => ENTITY_TYPES.find((item) => item.value === value)?.label ?? value;
export const resultInfo = (value) =>
  RESULTS.find((item) => item.value === value) ?? { value, label: value, color: 'default' };
export const operationLabel = (value) => OPERATIONS[value] ?? value;

// "14. 11. 2026 09:26:05" in local time; the exact ISO time is in the cell's title.
export function formatAuditTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (number) => String(number).padStart(2, '0');
  return (
    `${date.getDate()}. ${date.getMonth() + 1}. ${date.getFullYear()} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

// The filter as it is kept in the URL (?actorId=…&storyId=…&entityType=…&result=…). Unknown values are dropped,
// so a hand-edited address does not end in invalidDtoIn.
export const OBJECT_ID = /^[\da-f]{24}$/i;
export function readFilter(params) {
  const actorId = params.get('actorId')?.trim() || undefined;
  const storyId = params.get('storyId')?.trim();
  const entityType = params.get('entityType');
  const result = params.get('result');
  return {
    actorId: actorId && actorId.length <= 200 ? actorId : undefined,
    storyId: storyId && OBJECT_ID.test(storyId) ? storyId.toLowerCase() : undefined,
    entityType: ENTITY_TYPES.some((item) => item.value === entityType) ? entityType : undefined,
    result: RESULTS.some((item) => item.value === result) ? result : undefined,
  };
}
export const hasFilter = (filter) => Object.values(filter).some(Boolean);
