import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

// První spuštění po klonování. Existující instalaci ponecháme beze změny.
for (const cwd of ['.', 'server', 'client']) {
  if (existsSync(join(cwd, 'node_modules'))) continue;
  console.log(`Instaluji závislosti (${cwd})…`);
  const result = spawnSync(process.execPath, [process.env.npm_execpath, 'ci', '--include=dev'], {
    cwd,
    stdio: 'inherit',
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
