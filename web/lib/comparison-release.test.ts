import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareReference, activateRelease, SUITE_BENCHMARKS } from '../../src/control/releases';
import { loadLeaderboard } from './data';
import { loadPublishedBrowserThroughput } from './browser-throughput-data';
import { loadProxyGetHistory } from './proxy-get-history';
import { compareCaptchaCampaigns } from './captcha-data';
import { captchaLeaderboard } from './captcha-leaderboard';
import { validateCampaign } from '../../src/benchmarks/captcha/publication';
const repo = fileURLToPath(new URL('../../', import.meta.url));

test('all three dashboards group a release together while exported measurement timestamps stay unchanged', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-web-release-'));
  const old = process.env.BROWSERARENA_RESULTS_DIR;
  try {
    const reference = path.join(root, 'reference'), prepared = path.join(root, 'prepared');
    const originals = new Map<string, string>();
    for (const benchmark of SUITE_BENCHMARKS) for (const provider of ['notte', 'browserbase']) {
      const day = benchmark === 'browser-throughput' ? '2026-12-08' : '2026-12-09';
      const sub = benchmark === 'proxy-get' ? '' : 'c1';
      const actual = path.join(repo, 'results', benchmark, provider, day, sub, 'results.jsonl');
      const records = fs.readFileSync(actual, 'utf8').trim().split('\n').map(s => JSON.parse(s));
      const record = records.find(r => benchmark === 'proxy-get' ? r.country === 'US' : !r.warmup)!;
      const directory = path.join(reference, benchmark, provider, day, sub);
      fs.mkdirSync(directory, { recursive: true }); fs.writeFileSync(path.join(directory, 'results.jsonl'), records.map(row => JSON.stringify(row)).join('\n') + '\n');
      if (benchmark === 'hello-browser') {
        const c10 = path.join(reference, benchmark, provider, day, 'c10'); fs.mkdirSync(c10, { recursive: true });
        fs.copyFileSync(path.join(repo, 'results', benchmark, provider, day, 'c10/results.jsonl'), path.join(c10, 'results.jsonl'));
      }
      originals.set(`${benchmark}/${provider}`, record.created_at);
    }
    const release = prepareReference(reference, prepared, '2030-02-03', 'a'.repeat(40), 'b'.repeat(40));
    release.complete = true; activateRelease(root, prepared, release); process.env.BROWSERARENA_RESULTS_DIR = root;
    const lifecycle = await loadLeaderboard();
    assert.deepEqual(lifecycle.metadata.availableDates, ['2030-02-03']);
    assert.equal(lifecycle.providers.length, 2);
    const throughput = await loadPublishedBrowserThroughput(1);
    assert.equal(throughput.publication.selectedDate, '2030-02-03'); assert.equal(throughput.leaderboard.providers.length, 2);
    const proxy = await loadProxyGetHistory('US');
    assert.deepEqual(proxy.dates, ['2030-02-03']); assert.equal(proxy.selected.providers.length, 2);
    for (const provider of proxy.selected.providers) for (const row of provider.samples)
      assert.match(row.created_at, /^2026-12-09T/);
    const unchanged = fs.readFileSync(path.join(root, 'releases/2030-02-03/hello-browser/notte/2030-02-03/c1/results.jsonl'), 'utf8');
    assert.equal(JSON.parse(unchanged.trim().split('\n').find(line => !JSON.parse(line).warmup)!).created_at, originals.get('hello-browser/notte'));
  } finally {
    if (old === undefined) delete process.env.BROWSERARENA_RESULTS_DIR; else process.env.BROWSERARENA_RESULTS_DIR = old;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('reused CAPTCHA results compare only common types, keep equal denominators, and leave raw campaigns untouched', () => {
  const original = validateCampaign(JSON.parse(fs.readFileSync(path.join(repo, 'results/captcha/2026-11-12-west-v5.json'), 'utf8')));
  const own = validateCampaign({ ...original, id: 'reused-light', providers: ['lexmount-light'], complete: false,
    attempts: original.attempts.filter(row => row.provider === 'kernel' && row.type !== 'hcaptcha')
      .map(row => ({ ...row, id: row.id.replace('kernel', 'lexmount-light'), provider: 'lexmount-light' })) });
  const before = JSON.stringify([original, own]);
  const comparison = compareCaptchaCampaigns([original, own], [original.id, own.id]);
  assert.equal(comparison.columns.length, 6); assert.ok(!comparison.columns.some(type => type.id === 'hcaptcha'));
  const rows = captchaLeaderboard(comparison, comparison.cells, comparison.columns, {});
  assert.ok(rows.every(row => row.attempted === 30));
  assert.equal(rows.length, original.providers.length + 1);
  assert.equal(JSON.stringify([original, own]), before);
  assert.throws(() => compareCaptchaCampaigns([original, { ...own, protocol_version: 7 }], [original.id, own.id]), /different CAPTCHA protocols/);
});

import { releaseCoverageDescription } from './comparison-release';
import type { Release } from '../../src/control/releases';

test('each benchmark describes its own new, reused, official-only or missing measurements', () => {
  const release = { sources: [
    { benchmark: 'hello-browser', origin: 'measured' },
    { benchmark: 'hello-browser', origin: 'official' },
    { benchmark: 'captcha', origin: 'reused' },
    { benchmark: 'captcha', origin: 'official' },
    { benchmark: 'stealth', origin: 'official' },
  ] } as Release;
  assert.match(releaseCoverageDescription(release, 'hello-browser'), /^New measurements/);
  assert.match(releaseCoverageDescription(release, 'captcha'), /^Reused measurements.*No new sessions/);
  assert.match(releaseCoverageDescription(release, 'stealth'), /^Official published baselines only.*No new measurements/);
  assert.match(releaseCoverageDescription(release, 'proxy-get'), /^No measurements are included/);
  assert.match(releaseCoverageDescription(release, 'all'), /^New measurements/);
});
