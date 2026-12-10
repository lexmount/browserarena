import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const source = fileURLToPath(new URL('../../', import.meta.url));

test('a source host can build both services, retain source data, and stop on build failure', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'arena-source-'));
  try {
    for (const dir of ['scripts', 'bin', 'results/nested', 'seed-results']) await fs.mkdir(path.join(root, dir), { recursive: true });
    await fs.copyFile(path.join(source, 'scripts/build-service.sh'), path.join(root, 'scripts/build-service.sh'));
    await fs.writeFile(path.join(root, 'results/nested/sample.json'), '{"source":"reviewed"}\n');
    await fs.writeFile(path.join(root, 'seed-results/stale.json'), 'old build');
    await fs.writeFile(path.join(root, 'bin/npm'), '#!/bin/sh\nprintf "%s|%s\\n" "$*" "${NODE_ENV:-}" >> "$TRACE"\nif [ "$*" = "$FAIL_STEP" ]; then exit 42; fi\n', { mode: 0o755 });
    const env = { ...process.env, PATH: path.join(root, 'bin') + path.delimiter + process.env.PATH, TRACE: path.join(root, 'trace'), NODE_ENV: 'development', FAIL_STEP: '' };
    const run = spawnSync('sh', ['scripts/build-service.sh'], { cwd: root, env, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual((await fs.readFile(env.TRACE, 'utf8')).trim().split('\n'), ['--prefix web ci --include=dev|development', 'run build|development', '--prefix web run build|production']);
    assert.equal(await fs.readFile(path.join(root, 'seed-results/nested/sample.json'), 'utf8'), await fs.readFile(path.join(root, 'results/nested/sample.json'), 'utf8'));
    await assert.rejects(fs.stat(path.join(root, 'seed-results/stale.json')), { code: 'ENOENT' });
    await fs.writeFile(env.TRACE, '');
    const failed = spawnSync('sh', ['scripts/build-service.sh'], { cwd: root, env: { ...env, FAIL_STEP: 'run build' }, encoding: 'utf8' });
    assert.equal(failed.status, 42);
    assert.equal((await fs.readFile(env.TRACE, 'utf8')).trim().split('\n').length, 2);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('npm start serves the website in production even without a service selector', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'arena-npm-start-'));
  try {
    for (const dir of ['scripts', 'web/node_modules/.bin', 'seed-results', 'persistent']) await fs.mkdir(path.join(root, dir), { recursive: true });
    await fs.copyFile(path.join(source, 'package.json'), path.join(root, 'package.json'));
    await fs.copyFile(path.join(source, 'scripts/start-service.sh'), path.join(root, 'scripts/start-service.sh'));
    await fs.writeFile(path.join(root, 'web/node_modules/.bin/next'), '#!/bin/sh\nprintf "website:%s:%s:%s\\n" "$NODE_ENV" "$BROWSERARENA_SERVICE" "$*"\n', { mode: 0o755 });
    await fs.writeFile(path.join(root, 'seed-results/sample.json'), 'baseline');
    await fs.writeFile(path.join(root, 'persistent/sample.json'), 'paid measurement');
    const env = { ...process.env, NODE_ENV: 'development', BROWSERARENA_SERVICE: '', BROWSERARENA_DATA_DIR: path.join(root, 'data'), BROWSERARENA_RESULTS_DIR: path.join(root, 'persistent'), PORT: '8080' };
    const run = spawnSync('npm', ['start', '--silent'], { cwd: root, env, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /website:production:web:start --hostname 0.0.0.0 --port 8080/);
    assert.equal(await fs.readFile(path.join(root, 'persistent/sample.json'), 'utf8'), 'paid measurement');
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
