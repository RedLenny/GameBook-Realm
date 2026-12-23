import { z } from 'zod';
import { toDate } from '../../shared/db.js';

// Editor vrací čas načtené verze. Starší klienti ho posílat nemusí.
export const expectedUpdatedAtInput = z.iso.datetime({ precision: 3 }).optional();

// Verzi kontrolujeme i při samotném zápisu. Dva zápisy ve stejné milisekundě
// musí mít různé časy, aby druhý nemohl přepsat změny prvního.
export function versionedUpdate(filter, now, expectedUpdatedAt) {
  if (expectedUpdatedAt === undefined) return { filter, updatedAt: now };
  const previous = toDate(expectedUpdatedAt);
  return {
    filter: { ...filter, updatedAt: previous },
    updatedAt: now > previous ? now : new Date(previous.getTime() + 1),
  };
}
