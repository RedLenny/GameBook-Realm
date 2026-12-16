import assert from 'node:assert/strict';

// Read-only checks for the public origin. Stop at Google's redirect so this
// script needs no accounts, access tokens or data in the production database.
async function check(url) {
  const base = new URL(url);
  assert.ok(
    ['http:', 'https:'].includes(base.protocol) && base.href === base.origin + '/',
    'Zadejte základní URL aplikace.',
  );
  const get = async (path, expected = 200) => {
    const response = await fetch(new URL(path, base), { redirect: 'manual', signal: AbortSignal.timeout(10000) });
    assert.equal(response.status, expected, path + ' vrátil HTTP ' + response.status);
    return response;
  };

  const health = await (await get('/api/health')).json();
  assert.equal(health.status, 'ok');
  const ready = await (await get('/api/ready?database=true')).json();
  assert.equal(ready.service, 'gateway');
  assert.equal(ready.status, 'ok');
  for (const service of ['story', 'gameplay', 'discovery', 'audit']) {
    assert.equal(ready.services?.[service]?.status, 'ok', 'Služba není dostupná – ' + service);
  }
  console.log('Gateway a čtyři služby odpovídají, čtení z databází funguje.');

  const html = await (await get('/stories')).text();
  assert.match(html, /<div id="root">/);
  const entry = html.match(/<script[^>]+src="(\/assets\/[\w.-]+\.js)"/)?.[1];
  assert.ok(entry, 'Chybí skript klienta.');
  const script = await get(entry);
  assert.match(script.headers.get('content-type') ?? '', /javascript/);
  assert.ok((await script.arrayBuffer()).byteLength > 0);
  console.log('Přímý odkaz na katalog a sestavený klient fungují.');

  const guest = await (await get('/api/auth/me', 401)).json();
  assert.equal(guest.code, 'NOT_AUTHENTICATED');
  const login = await get('/api/auth/google', 302);
  const redirect = new URL(login.headers.get('location'));
  assert.equal(redirect.origin, 'https://accounts.google.com');
  assert.equal(redirect.searchParams.get('redirect_uri'), base.origin + '/api/auth/google/callback');
  await login.body?.cancel();
  console.log('Kontrola session a přesměrování na Google fungují.');
}

try {
  if (!process.argv[2]) throw new Error('Použití: npm run smoke -- https://adresa-aplikace');
  await check(process.argv[2]);
} catch (error) {
  console.error('Kontrola selhala – ' + error.message);
  process.exitCode = 1;
}
