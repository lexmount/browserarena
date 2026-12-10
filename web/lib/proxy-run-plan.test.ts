import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GET } from '../app/api/proxy-get/route';
import { loadProxyGetHistory } from './proxy-get-history';
import { proxyRunCountLabel } from './proxy-daily-progress';

test('manual run plans reach the dashboard and API, counting failed attempts toward completion', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'proxy-run-plan-'));
  const previous = process.env.RESULTS_DIR;
  process.env.RESULTS_DIR = root;
  const date = '2099-04-01', runId = 'manual-suite-with-no-scheduler-prefix';
  const directory = path.join(root, 'proxy-get/steel', date);
  fs.mkdirSync(directory, { recursive: true });
  const rows = Array.from({ length: 50 }, (_, i) => ({ benchmark: 'proxy-get', version: 1,
    run_id: runId, created_at: `${date}T10:00:${String(i).padStart(2, '0')}Z`, provider: 'STEEL', country: 'US',
    status: i < 2 ? 'failed' : 'success', get_ms: i < 2 ? null : 100, first_byte_ms: i < 2 ? null : 30,
    url: 'https://target.example/payload', bootstrap_url: 'https://target.example/bootstrap', country_verification_url: 'https://country.example/',
    expected_bytes: 1048576, expected_sha256: 'a'.repeat(64), timeout_ms: 30000,
    connection_mode: 'warm-origin-fresh-session', proxy_type: 'residential', browser_region: 'provider-default',
    bytes_received: i < 2 ? 0 : 1048576, transfer_bytes: 1048576, transfer_bytes_source: 'browser-observed',
    cost_usd: 0.01, pricing: null }));
  fs.writeFileSync(path.join(directory, 'results.jsonl'), rows.map(r => JSON.stringify(r)).join('\n') + '\n');
  const plan = { benchmark: 'proxy-get', run_id: runId, runs: 50, countries: ['US'] };
  const writePlan = (value: unknown) => fs.writeFileSync(path.join(directory, '_meta.json'), JSON.stringify(value));
  try {
    for (const target of [50, 75]) {
      writePlan({ ...plan, runs: target });
      const history = await loadProxyGetHistory('US', date);
      for (const provider of [history.overview.providers[0], history.selected.providers[0]]) {
        assert.equal(provider.attempts, 50);
        assert.equal(provider.successes, 48);
        assert.equal(provider.plannedAttempts, target);
        assert.equal(proxyRunCountLabel(provider), `50/${target}`);
      }
      const response = await GET(new Request(`https://example.test/api/proxy-get?date=${date}`));
      assert.equal(response.status, 200);
      assert.equal((await response.json()).providers[0].plannedAttempts, target);
    }
    for (const mismatch of [
      { ...plan, run_id: 'a-different-same-day-rerun' }, { ...plan, countries: ['FR'] },
      { ...plan, benchmark: 'hello-browser' }, { ...plan, runs: '50' }, { ...plan, runs: 0 },
      { ...plan, runs: 12.5 }, {},
    ]) {
      writePlan(mismatch);
      const provider = (await loadProxyGetHistory('US', date)).overview.providers[0];
      assert.equal(provider.plannedAttempts, undefined, JSON.stringify(mismatch));
      assert.equal(proxyRunCountLabel(provider), '50');
    }
    fs.unlinkSync(path.join(directory, '_meta.json'));
    const provider = (await loadProxyGetHistory('US', date)).overview.providers[0];
    assert.equal(proxyRunCountLabel(provider), '50', 'unrecorded plans remain unknown');
  } finally {
    if (previous === undefined) delete process.env.RESULTS_DIR; else process.env.RESULTS_DIR = previous;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
