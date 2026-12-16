import assert from 'node:assert/strict';
import { test } from 'node:test';
import { corsOrigins } from '../src/config.js';
import { expectError, expectOk, useStack } from './helpers/stack.js';

const stack = useStack('sessionChange', { seed: false });

test('only the configured web origin can read a credentialed API response across ports', async () => {
  const origin = corsOrigins[0];
  const headers = { origin, cookie: stack.cookie('jan'), 'x-session-user': 'jan' };
  const me = await fetch(stack.gateway + '/api/auth/me', { headers });
  assert.equal(me.status, 200);
  assert.equal(me.headers.get('access-control-allow-credentials'), 'true');
  assert.equal(me.headers.get('access-control-allow-origin'), origin);
  const preflight = await fetch(stack.gateway + '/api/stories/story/create', {
    method: 'OPTIONS',
    headers: {
      origin,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type,x-session-user',
    },
  });
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get('access-control-allow-headers'), /x-session-user/);
  const unknown = await fetch(stack.gateway + '/api/auth/me', {
    headers: { ...headers, origin: 'https://other.invalid' },
  });
  assert.equal(unknown.headers.get('access-control-allow-origin'), null);
});

test('an old tab cannot write as the new user or sign that user out', async () => {
  const cookie = stack.cookie('eva', { name: 'Eva' });
  for (const path of ['stories/story/create', 'auth/logout', 'auth/me']) {
    const response = await fetch(stack.gateway + '/api/' + path, {
      method: path === 'auth/me' ? 'GET' : 'POST',
      headers: { cookie, 'x-session-user': 'jan', 'content-type': 'application/json' },
      body: path === 'auth/me' ? undefined : JSON.stringify({ name: 'Rozpracovaný text' }),
    });
    await expectError(response, 401, 'SESSION_CHANGED');
    assert.equal(response.headers.get('set-cookie'), null);
  }
  assert.equal(await stack.daos.story.stories.collection.countDocuments(), 0);
  const current = await expectOk(
    await fetch(stack.gateway + '/api/auth/me', { headers: { cookie, 'x-session-user': 'eva' } }),
  );
  assert.equal(current.name, 'Eva');
});

test('the author display name is supplied by the session, never an id, email or untrusted form value', async () => {
  for (const name of [null, '   ', 'jan@example.test', 'Jan Novák']) {
    const cookie = stack.cookie('jan', { name, email: 'jan@example.test' });
    const { story } = await expectOk(
      await fetch(stack.gateway + '/api/stories/story/create', {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Příběh', authorName: 'Cizí jméno' }),
      }),
      201,
    );
    assert.equal(story.authorName, name === 'Jan Novák' ? name : undefined);
    assert.equal(story.authorId, 'jan');
  }
});
