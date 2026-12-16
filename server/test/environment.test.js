import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadEnvironment, openSettings, sealSettings } from '../src/environment.js';

function setup(t) {
  const directory = mkdtempSync(join(tmpdir(), 'gamebook-env-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const keyFile = join(directory, 'test.key');
  const key = randomBytes(32);
  const data = Buffer.from('GREETING="Příběh s mezerami"\r\nPORT=3001\r\n');
  const envelope = sealSettings(data, key);
  writeFileSync(join(directory, '.env'), 'GAMEBOOK_ENV_V1=' + envelope + '\n');
  return { directory, keyFile, key, data, envelope };
}

test('encrypted server settings restore exact bytes and respect environment overrides', (t) => {
  const { directory, keyFile, key, data, envelope } = setup(t);
  assert.deepEqual(openSettings(envelope, key), data);
  assert.notEqual(sealSettings(data, key), envelope);
  const env = { PORT: '13001' };
  assert.equal(loadEnvironment(directory, env, keyFile), 'locked');
  assert.deepEqual(env, { PORT: '13001' });
  writeFileSync(keyFile, key);
  assert.equal(loadEnvironment(directory, env, keyFile), 'shared');
  assert.deepEqual(env, { GREETING: 'Příběh s mezerami', PORT: '13001' });
});

test('wrong keys and modified ciphertext fail before populating any values', (t) => {
  const { directory, keyFile, key, envelope } = setup(t);
  const env = { GAMEBOOK_KEY_FILE: keyFile };
  assert.throws(() => loadEnvironment(directory, env), /GAMEBOOK_KEY_FILE/);
  writeFileSync(keyFile, randomBytes(32));
  assert.throws(() => loadEnvironment(directory, env), /Nelze ověřit/);
  writeFileSync(keyFile, key);
  const changed = Buffer.from(envelope, 'base64');
  changed[13] ^= 1;
  writeFileSync(join(directory, '.env'), 'GAMEBOOK_ENV_V1=' + changed.toString('base64'));
  assert.throws(() => loadEnvironment(directory, env), /Nelze ověřit/);
  assert.deepEqual(env, { GAMEBOOK_KEY_FILE: keyFile });
});

test('local settings can replace the shared settings without needing a key', (t) => {
  const { directory, keyFile } = setup(t);
  const env = {};
  writeFileSync(join(directory, '.env.local'), 'GREETING=Lokální\n');
  assert.equal(loadEnvironment(directory, env, keyFile), 'local');
  assert.deepEqual(env, { GREETING: 'Lokální' });
});
