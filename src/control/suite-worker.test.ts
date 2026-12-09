import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateCampaign } from '../benchmarks/captcha/publication.js';
import { activeResultsDir, SUITE_BENCHMARKS } from './releases.js';
const repository = fileURLToPath(new URL('../../', import.meta.url));
const worker = fileURLToPath(new URL('./suite-worker.ts', import.meta.url));
function scenario(mode: string) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-suite-'));
  const repo = path.join(root, 'repo'), results = path.join(root, 'public'), id = '2030-02-03-hk-abcd';
  const job = { id, kind: 'suite', releaseDate: '2030-02-03', rounds: 100, providers: ['lexmount-light'],
    excludeTypes: [], started_at: new Date().toISOString(), status: 'running' };
  fs.mkdirSync(path.join(root, 'jobs'), { recursive: true }); fs.mkdirSync(path.join(root, 'active'));
  fs.writeFileSync(path.join(root, 'active/job'), id); fs.writeFileSync(path.join(root, 'jobs', `${id}.json`), JSON.stringify(job));
  for (const benchmark of SUITE_BENCHMARKS) {
    const dir = path.join(repo, 'results', benchmark, 'competitor', '2030-02-01', benchmark === 'proxy-get' ? '' : 'c1');
    fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'results.jsonl'), '{"created_at":"2030-02-01T00:00:00Z"}\n');
  }
  const original = JSON.parse(fs.readFileSync(path.join(repository, 'results/captcha/2026-11-12-west-v5.json'), 'utf8'));
  fs.mkdirSync(path.join(repo, 'results/captcha')); fs.writeFileSync(path.join(repo, 'results/captcha', original.id + '.json'), JSON.stringify(original));
  const reused = { ...original, id: 'reused', providers: ['lexmount-light'], attempts: original.attempts
    .filter((r: { provider: string }) => r.provider === 'kernel').map((r: { id: string }) => ({ ...r, provider: 'lexmount-light', id: r.id.replace('kernel', 'lexmount-light') })) };
  validateCampaign(reused);
  fs.mkdirSync(path.join(results, 'captcha'), { recursive: true });
  fs.writeFileSync(path.join(results, 'captcha/reused.json'), JSON.stringify(reused));
  fs.writeFileSync(path.join(root, 'jobs/reused.json'), '{"status":"finished"}');
  fs.mkdirSync(path.join(repo, 'results/stealth')); fs.writeFileSync(path.join(repo, 'results/stealth/2030-01-28.json'), '{"date":"2030-02-01","providers":[]}');
  fs.mkdirSync(path.join(repo, 'dist'));
  fs.writeFileSync(path.join(repo, 'dist/cli.js'), `const fs=require('fs'),p=require('path');const args=Object.fromEntries(process.argv.slice(2).filter(a=>a.includes('=')).map(a=>a.slice(2).split('=')));if(process.argv.includes('--preflight'))process.exit(0);if(process.env.TEST_SUITE_MODE==='crash')process.exit(1);const b=args.benchmark,dir=p.join('results',b,args.provider,args['run-date']);fs.mkdirSync(dir,{recursive:true});const count=process.env.TEST_SUITE_MODE==='incomplete'?99:100;for(const level of b==='hello-browser'?[1,10]:[1]){const file=p.join(dir,b==='proxy-get'?'':('c'+level),'results.jsonl');fs.mkdirSync(p.dirname(file),{recursive:true});const rows=b==='proxy-get'?['US','FR','BR','IN','JP'].flatMap(country=>Array.from({length:country==='US'?50:1},()=>({country,status:country==='US'?'success':'unsupported',created_at:'2030-02-02T00:00:00Z',cleanup_error:null}))):Array.from({length:count},()=>({created_at:'2030-02-02T00:00:00Z',success:true,warmup:false,id:'owned',session_release_ms:1}));fs.writeFileSync(file,rows.map(r=>JSON.stringify(r)).join('\\n')+'\\n');}`);
  const preload = path.join(root, 'network.mjs');
  fs.writeFileSync(preload, `globalThis.fetch=async()=>Response.json({sessions:process.env.TEST_SUITE_MODE==='busy'?[{id:'other-workload'}]:[]});`);
  const run = spawnSync(process.execPath, ['--import', 'tsx', '--import', preload, worker, root, id], {
    cwd: repository, encoding: 'utf8', timeout: 20_000,
    env: { ...process.env, BROWSERARENA_REPOSITORY: repo, BROWSERARENA_RESULTS_DIR: results,
      BROWSERARENA_REVISION: 'a'.repeat(40), BROWSERARENA_REFERENCE_REVISION: 'b'.repeat(40),
      LEXMOUNT_API_KEY: 'test-only', LEXMOUNT_PROJECT_ID: 'test-only', TEST_SUITE_MODE: mode },
  });
  return { root, repo, results, run, id, status: () => JSON.parse(fs.readFileSync(path.join(root, 'jobs', `${id}.json`), 'utf8')) };
}
test('a full manual run publishes all three benchmarks together and reuses CAPTCHA without new CAPTCHA sessions', () => {
  const f = scenario('success'); try {
    assert.equal(f.run.status, 0, f.run.stderr); assert.equal(f.status().status, 'finished', f.status().error);
    assert.equal(fs.existsSync(path.join(f.root, 'active')), false);
    const active = activeResultsDir(f.results); assert.notEqual(active, f.results);
    const release = JSON.parse(fs.readFileSync(path.join(active, 'release.json'), 'utf8'));
    assert.equal(release.sources.filter((s: { origin: string }) => s.origin === 'measured').length, 3);
    assert.equal(release.captcha_campaigns.includes('reused'), true);
    const sample = fs.readFileSync(path.join(active, 'hello-browser/lexmount-light/2030-02-03/c1/results.jsonl'), 'utf8');
    assert.ok(sample.includes('2030-02-02T00:00:00Z'));
  } finally { fs.rmSync(f.root, { recursive: true, force: true }); }
});
for (const mode of ['crash', 'incomplete']) test(`${mode} after starting sessions keeps the lock and never publishes partial comparisons`, () => {
  const f = scenario(mode); try {
    assert.equal(f.run.status, 0, f.run.stderr); assert.equal(f.status().status, 'needs_review');
    assert.equal(fs.existsSync(path.join(f.root, 'active')), true); assert.equal(activeResultsDir(f.results), f.results);
  } finally { fs.rmSync(f.root, { recursive: true, force: true }); }
});
test('an already busy account stops before any paid measurement and releases only its unused local lock', () => {
  const f = scenario('busy'); try {
    assert.equal(f.run.status, 0, f.run.stderr); assert.equal(f.status().status, 'failed');
    assert.equal(fs.existsSync(path.join(f.root, 'evidence')), false); assert.equal(fs.existsSync(path.join(f.root, 'active')), false);
  } finally { fs.rmSync(f.root, { recursive: true, force: true }); }
});
