import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const web = fileURLToPath(new URL('../', import.meta.url));

for (const local of [true, false]) test(`a Git-free build supports ${local ? 'persisted local results without a stale index' : 'a commit-pinned hosted index'}`, async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'arena-index-build-'));
  try {
    for (const directory of ['web/scripts', 'web/lib', 'results/hello-browser/provider/2026-12-10/c1']) await fs.mkdir(path.join(root, directory), { recursive: true });
    await fs.writeFile(path.join(root, 'package.json'), '{"type":"module"}');
    await fs.copyFile(path.join(web, 'scripts/write-results-index.ts'), path.join(root, 'web/scripts/write-results-index.ts'));
    await fs.copyFile(path.join(web, 'lib/results-store.ts'), path.join(root, 'web/lib/results-store.ts'));
    const sample = path.join(root, 'results/hello-browser/provider/2026-12-10/c1/results.jsonl');
    await fs.writeFile(sample, '{"success":true}\n');
    const indexFile = path.join(root, 'web/.results-index.json');
    await fs.writeFile(indexFile, '{"stale":true}');
    const env = { ...process.env, BROWSERARENA_RESULTS_DIR: local ? path.join(root, 'results') : '', RESULTS_GITHUB_REPO: 'example/benchmark', VERCEL_GIT_COMMIT_SHA: local ? '' : 'a'.repeat(40) };
    const run = spawnSync(process.execPath, ['--import', require.resolve('tsx'), path.join(root, 'web/scripts/write-results-index.ts')], { cwd: root, env, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(await fs.readFile(sample, 'utf8'), '{"success":true}\n');
    if (local) await assert.rejects(fs.stat(indexFile), { code: 'ENOENT' });
    else assert.deepEqual(JSON.parse(await fs.readFile(indexFile, 'utf8')), { repo: 'example/benchmark', commit: 'a'.repeat(40), files: ['hello-browser/provider/2026-12-10/c1/results.jsonl'] });
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
