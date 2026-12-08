import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const repository = fileURLToPath(new URL('../../', import.meta.url));
const worker = fileURLToPath(new URL('./worker.ts', import.meta.url));
async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'arena-worker-'));
  const id = '2026-12-09-hk-abcd';
  await fs.mkdir(path.join(root, 'jobs')); await fs.mkdir(path.join(root, 'active'));
  await fs.writeFile(path.join(root, 'active', 'job'), id);
  await fs.writeFile(path.join(root, 'jobs', id + '.json'), JSON.stringify({ id, rounds: 1, providers: ['lexmount-light'], excludeTypes: ['turnstile', 'hcaptcha', 'recaptcha-v3', 'geetest', 'text', 'perimeterx'], started_at: new Date().toISOString(), status: 'running' }));
  return { root, id };
}
test('an ambiguous create response and missing summary must retain the paid-session lock', async () => {
  const { root, id } = await fixture();
  try {
    const preload = path.join(root, 'faults.mjs');
    await fs.writeFile(preload, `import f from 'node:fs/promises';import {syncBuiltinESMExports} from 'node:module';const write=f.writeFile;f.writeFile=async(p,...args)=>{if(String(p).endsWith('/summary.json'))throw Object.assign(Error('storage failed'),{code:'EIO'});return write(p,...args)};syncBuiltinESMExports();globalThis.fetch=async(url)=>{const u=String(url);if(u==='https://www.google.com/recaptcha/api2/demo')return new Response('6Le-wvkSAAAAAPBMRTvw0Q4Muexq9bi0DJwx_mJ-');if(u.endsWith('/instance/v2'))return Response.json({message:'response lost after create'},{status:503});throw Error('Unexpected external request '+u)};`);
    const run = spawnSync(process.execPath, ['--import', 'tsx', '--import', preload, worker, root, id], { cwd: repository, encoding: 'utf8', timeout: 15000, env: { ...process.env, BROWSERARENA_REPOSITORY: repository, BROWSERARENA_REVISION: 'a'.repeat(40), LEXMOUNT_API_KEY: 'test-key-private', LEXMOUNT_PROJECT_ID: 'test-project' } });
    assert.equal(run.status, 0, run.stderr);
    const job = JSON.parse(await fs.readFile(path.join(root, 'jobs', id + '.json'), 'utf8'));
    assert.equal(job.status, 'needs_review');
    assert.equal(await fs.readFile(path.join(root, 'active', 'job'), 'utf8'), id);
    const attempts = await fs.readFile(path.join(root, 'evidence', id, 'attempts.jsonl'), 'utf8');
    assert.equal(JSON.parse(attempts.trim()).ownership_unknown, true);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
test('missing test credentials fail before sessions and release the unused lock', async () => {
  const { root, id } = await fixture();
  try {
    const env: NodeJS.ProcessEnv = { ...process.env, BROWSERARENA_REPOSITORY: repository, BROWSERARENA_REVISION: 'a'.repeat(40) };
    delete env.LEXMOUNT_API_KEY; delete env.LEXMOUNT_PROJECT_ID;
    const run = spawnSync(process.execPath, ['--import', 'tsx', worker, root, id], { cwd: repository, encoding: 'utf8', timeout: 15000, env });
    assert.equal(run.status, 0, run.stderr);
    const job = JSON.parse(await fs.readFile(path.join(root, 'jobs', id + '.json'), 'utf8'));
    assert.equal(job.status, 'failed');
    await assert.rejects(fs.stat(path.join(root, 'active')), { code: 'ENOENT' });
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
test('an offline fixture stops before paid sessions and releases the unused lock', async () => {
  const { root, id } = await fixture();
  try {
    const preload = path.join(root, 'offline.mjs');
    await fs.writeFile(preload, `globalThis.fetch=async()=>{throw Error('Fixture offline')};`);
    const run = spawnSync(process.execPath, ['--import', 'tsx', '--import', preload, worker, root, id], { cwd: repository, encoding: 'utf8', timeout: 15000, env: { ...process.env, BROWSERARENA_REPOSITORY: repository, BROWSERARENA_REVISION: 'a'.repeat(40), LEXMOUNT_API_KEY: 'test-key-private', LEXMOUNT_PROJECT_ID: 'test-project' } });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(JSON.parse(await fs.readFile(path.join(root, 'jobs', id + '.json'), 'utf8')).status, 'failed');
    await assert.rejects(fs.stat(path.join(root, 'active')), { code: 'ENOENT' });
    await assert.rejects(fs.stat(path.join(root, 'evidence', id, 'attempts.jsonl')), { code: 'ENOENT' });
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
