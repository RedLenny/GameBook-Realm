import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AppError } from '../../shared/errors.js';
import { toObjectId } from '../../shared/db.js';

export const requestKeyInput = z
  .string()
  .regex(/^[a-f0-9]{32}$/)
  .optional();

// Po ztrátě odpovědi přiřadíme stejnému odeslání stejné id. Klíč platí jen pro
// tohoto autora, příkaz a nadřazený objekt. Starší klienti klíč posílat nemusí.
export function creationId(operation, actorId, requestKey, parentId) {
  if (!requestKey) return undefined;
  const input = JSON.stringify([operation, actorId, parentId, requestKey]);
  return toObjectId(createHash('sha256').update(input).digest('hex').slice(0, 24));
}

export const requestKeyConflict = () =>
  new AppError(409, 'requestKeyConflict', 'Pod tímto klíčem už byla uložena jiná data. Obnovte stránku.');

export function checkReplay(saved, input) {
  if (!saved || Object.entries(input).some(([field, value]) => saved[field] !== value)) {
    throw requestKeyConflict();
  }
}
