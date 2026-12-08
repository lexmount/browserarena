import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const source = fileURLToPath(new URL('../../scripts/start-service.sh', import.meta.url));
test('website image starts its installed server and preserves measured results across starts', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'arena-entry-'));
  try {
    for (const directory of ['scripts', 'web/node_modules/.bin', 'seed-results/captcha', 'persistent/captcha']) await fs.mkdir(path.join(root, directory), { recursive: true });
    await fs.copyFile(source, path.join(root, 'scripts/start-service.sh'));
    await fs.writeFile(path.join(root, 'web/node_modules/.bin/next'), '#!/bin/sh\nprintf "server:%s\\n" "$PWD"\nprintf "arg:%s\\n" "$@"\n', { mode: 0o755 });
    await fs.writeFile(path.join(root, 'seed-results/captcha/existing.json'), 'reviewed baseline');
    await fs.writeFile(path.join(root, 'seed-results/captcha/new.json'), 'new baseline');
    await fs.writeFile(path.join(root, 'persistent/captcha/existing.json'), 'measured result');
    const env = { ...process.env, BROWSERARENA_SERVICE: 'web', BROWSERARENA_DATA_DIR: path.join(root, 'data'), BROWSERARENA_RESULTS_DIR: path.join(root, 'persistent'), PORT: '8080' };
    for (let i = 0; i < 2; i++) {
      const run = spawnSync('sh', [path.join(root, 'scripts/start-service.sh')], { encoding: 'utf8', env });
      assert.equal(run.status, 0, run.stderr);
      assert.ok(run.stdout.includes('server:' + path.join(root, 'web'))); assert.match(run.stdout, /arg:8080/);
      assert.equal(await fs.readFile(path.join(root, 'persistent/captcha/existing.json'), 'utf8'), 'measured result');
      assert.equal(await fs.readFile(path.join(root, 'persistent/captcha/new.json'), 'utf8'), 'new baseline');
    }
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
