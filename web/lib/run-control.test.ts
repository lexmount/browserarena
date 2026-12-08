import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { GET, POST } from '../app/runs/route';
import { listJobs, saveJob } from '../../src/control/jobs';
const password = 'private-admin-password-for-tests';
const auth = 'Basic ' + Buffer.from('admin:' + password).toString('base64');
const origin = 'https://arena.example';
test('management endpoint is disabled by default and never exposes task history anonymously', async () => {
  const old = process.env.BROWSERARENA_ADMIN_PASSWORD;
  try {
    delete process.env.BROWSERARENA_ADMIN_PASSWORD;
    assert.equal((await GET(new Request(origin + '/runs'))).status, 404);
    process.env.BROWSERARENA_ADMIN_PASSWORD = password;
    const denied = await GET(new Request(origin + '/runs'));
    assert.equal(denied.status, 401); assert.match(denied.headers.get('www-authenticate')!, /Basic/);
    assert.equal((await POST(new Request(origin + '/runs', { method: 'POST' }))).status, 401);
  } finally { if (old === undefined) delete process.env.BROWSERARENA_ADMIN_PASSWORD; else process.env.BROWSERARENA_ADMIN_PASSWORD = old; }
});
test('authenticated cross-site starts and invalid rounds create no jobs; saved errors render as text', async () => {
  const keys = ['BROWSERARENA_ADMIN_PASSWORD', 'BROWSERARENA_DATA_DIR', 'BROWSERARENA_PUBLIC_URL'] as const;
  const before = keys.map(k => process.env[k]);
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'browserarena-route-'));
  try {
    process.env.BROWSERARENA_ADMIN_PASSWORD = password; process.env.BROWSERARENA_DATA_DIR = root; process.env.BROWSERARENA_PUBLIC_URL = origin;
    const request = (from: string, rounds: string) => new Request(origin + '/runs', { method: 'POST', headers: { authorization: auth, origin: from, 'content-type': 'application/x-www-form-urlencoded' }, body: 'rounds=' + rounds });
    assert.equal((await POST(request('https://attacker.example', '5'))).status, 403);
    assert.equal((await POST(request(origin, '999'))).status, 409);
    assert.deepEqual((await listJobs(root)).jobs, []);
    await fs.mkdir(path.join(root, 'jobs'));
    await saveJob(root, { id: '2026-12-09-hk-abcd', rounds: 1, providers: ['lexmount-normal'], excludeTypes: [], started_at: '2026-12-09T00:00:00Z', status: 'failed', error: '<script>alert(1)</script>' });
    const response = await GET(new Request(origin + '/runs', { headers: { authorization: auth } }));
    assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
    const html = await response.text(); assert.ok(html.includes('&lt;script&gt;')); assert.ok(!html.includes('<script>alert'));
  } finally { keys.forEach((k, i) => { if (before[i] === undefined) delete process.env[k]; else process.env[k] = before[i]; }); await fs.rm(root, { recursive: true, force: true }); }
});
