import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, populate } from 'dotenv';

export const serverDir = fileURLToPath(new URL('../', import.meta.url));
export const defaultKeyFile = join(homedir(), '.config', 'gamebook-realm', 'server.key');

function readOptional(path) {
  try {
    return readFileSync(path);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

// Klíč je mimo repozitář. Před načtením hodnot ověříme celý obsah souboru.
export function sealSettings(data, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([iv, encrypted, cipher.getAuthTag()]).toString('base64');
}

export function openSettings(value, key) {
  const data = Buffer.from(value, 'base64');
  if (data.length < 29 || key.length !== 32) throw new Error('Neplatný klíč nebo formát server/.env.');
  const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
  decipher.setAuthTag(data.subarray(-16));
  return Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()]);
}

// Proměnné procesu mají přednost. Vlastní .env.local funguje i bez sdíleného klíče.
export function loadEnvironment(directory = serverDir, env = process.env, defaultKey = defaultKeyFile) {
  const local = readOptional(join(directory, '.env.local'));
  const source = local ?? readOptional(join(directory, '.env'));
  if (!source) return 'missing';
  const values = parse(source);
  if (!Object.hasOwn(values, 'GAMEBOOK_ENV_V1')) {
    populate(env, values);
    return 'local';
  }
  const key = readOptional(env.GAMEBOOK_KEY_FILE || defaultKey);
  if (!key && !env.GAMEBOOK_KEY_FILE) return 'locked';
  if (!key) throw new Error('Soubor GAMEBOOK_KEY_FILE nebyl nalezen.');
  let decrypted;
  try {
    decrypted = openSettings(values.GAMEBOOK_ENV_V1, key);
  } catch {
    throw new Error('Nelze ověřit server/.env. Zkontrolujte soubor a klíč.');
  }
  populate(env, parse(decrypted));
  return 'shared';
}
