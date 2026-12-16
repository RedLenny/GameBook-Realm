import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parse } from 'dotenv';
import { defaultKeyFile, openSettings, sealSettings, serverDir } from '../src/environment.js';

// Sdílenou konfiguraci měníme jen výslovným příkazem. Obsah ani klíč nevypisujeme.
const source = join(serverDir, '.env.local');
const target = join(serverDir, '.env');
const keyFile = process.env.GAMEBOOK_KEY_FILE || defaultKeyFile;
const data = readFileSync(source);
const current = existsSync(target) ? readFileSync(target) : null;
const previous = current && parse(current).GAMEBOOK_ENV_V1;
if (!data.length || parse(data).GAMEBOOK_ENV_V1) throw new Error('Zkontrolujte server/.env.local.');
if (current && !previous && !data.equals(current)) throw new Error('server/.env obsahuje jiné místní nastavení.');
if (!existsSync(keyFile)) {
  if (previous || process.env.GAMEBOOK_KEY_FILE) throw new Error('Chybí klíč ke sdílenému nastavení.');
  mkdirSync(dirname(keyFile), { recursive: true, mode: 0o700 });
  writeFileSync(keyFile, randomBytes(32), { flag: 'wx', mode: 0o600 });
}
const key = readFileSync(keyFile);
if (previous) openSettings(previous, key);
const encrypted = sealSettings(data, key);
if (!openSettings(encrypted, key).equals(data)) throw new Error('Ověření šifrování se nezdařilo.');
writeFileSync(
  target,
  '# Místní změny patří do server/.env.local. Klíč nesmí do Gitu.\nGAMEBOOK_ENV_V1=' + encrypted + '\n',
);
console.log('Sdílené nastavení je zašifrované v server/.env.');
