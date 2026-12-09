import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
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
  for (const benchmark of SUITE_BENCHMARKS) for (const level of benchmark === 'hello-browser' ? ['c1', 'c10'] : benchmark === 'proxy-get' ? [''] : ['c1']) {
    const dir = path.join(repo, 'results', benchmark, 'tilion', '2030-02-01', level);
    fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'results.jsonl'), benchmark === 'proxy-get'
      ? ['US', 'FR', 'BR', 'IN', 'JP'].flatMap(country => Array.from({ length: country === 'US' ? 50 : 1 }, () => JSON.stringify({ country, status: country === 'US' ? 'success' : 'unsupported' }))).join('\n') + '\n'
      : (JSON.stringify({ created_at: '2030-02-01T00:00:00Z' }) + '\n').repeat(100));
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
  fs.writeFileSync(path.join(repo, 'dist/cli.js'), `const fs=require('fs'),p=require('path');const args=Object.fromEntries(process.argv.slice(2).filter(a=>a.includes('=')).map(a=>a.slice(2).split('=')));if(process.argv.includes('--preflight'))process.exit(0);fs.appendFileSync(process.env.TEST_SUITE_CALLS,args.benchmark+'\\n');if(process.env.TEST_SUITE_MODE==='crash')process.exit(1);const b=args.benchmark,dir=p.join('results',b,args.provider,args['run-date']);fs.mkdirSync(dir,{recursive:true});const count=process.env.TEST_SUITE_MODE==='incomplete'?99:100;for(const level of b==='hello-browser'?[1,10]:[1]){const file=p.join(dir,b==='proxy-get'?'':('c'+level),'results.jsonl');fs.mkdirSync(p.dirname(file),{recursive:true});const rows=b==='proxy-get'?['US','FR','BR','IN','JP'].flatMap(country=>Array.from({length:process.env.TEST_SUITE_MODE==='unsupported-us'?1:country==='US'?50:1},()=>({country,status:process.env.TEST_SUITE_MODE==='unsupported-us'?'unsupported':country==='US'?'success':'unsupported',created_at:'2030-02-02T00:00:00Z',cleanup_error:null}))):Array.from({length:count},()=>({created_at:'2030-02-02T00:00:00Z',success:true,warmup:false,id:'owned',session_release_ms:1}));fs.writeFileSync(file,rows.map(r=>JSON.stringify(r)).join('\\n')+'\\n');}`);
  const api = path.join(root, 'api.cjs'), modeFile = path.join(root, 'mode'), portFile = path.join(root, 'port');
  fs.writeFileSync(modeFile, mode);
  fs.writeFileSync(api, `const fs=require('fs'),http=require('http');let calls=0;const root=${JSON.stringify(root)};const server=http.createServer((req,res)=>{if(req.method!=='POST'||req.headers['x-project-id']!=='test-only'){res.writeHead(400);res.end('Unexpected API request');return}const mode=fs.readFileSync(root+'/mode','utf8');res.setHeader('content-type','application/json');if(req.url==='/instance/session'){let body='';req.on('data',b=>body+=b);req.on('end',()=>{if(JSON.parse(body).session_id!=='owned'){res.writeHead(400);res.end('Foreign lookup');return}if(mode==='paged-closed'){res.writeHead(404);res.end('{}')}else res.end(JSON.stringify({session_id:'owned',status:'active'}))});return}if(req.url!=='/instance/v2/sessions'){res.writeHead(400);res.end('Unexpected API request');return}req.resume();calls++;const id=mode==='busy'||mode.startsWith('paged')?'other-workload':mode==='unreleased'&&calls>1?'owned':null;res.end(JSON.stringify({sessions:id?[{session_id:id,status:'active',project_id:'test-only'}]:[],...(mode.startsWith('paged')?{pagination:{currentPage:1,pageSize:1,totalCount:2,totalPages:2,activeCount:2}}:{})}));});server.listen(0,'127.0.0.1',()=>fs.writeFileSync(root+'/port',String(server.address().port)));`);
  const server = spawn(process.execPath, [api], { stdio: 'ignore' });
  for (let i = 0; i < 200 && !fs.existsSync(portFile); i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
  if (!fs.existsSync(portFile)) { server.kill(); throw new Error('Offline API fixture did not start'); }
  const baseUrl = `http://127.0.0.1:${fs.readFileSync(portFile, 'utf8')}`;
  const invoke = (mode: string, resume = false) => { fs.writeFileSync(modeFile, mode); return spawnSync(process.execPath, ['--import', 'tsx', worker, root, id, ...(resume ? ['--resume'] : [])], {
    cwd: repository, encoding: 'utf8', timeout: 20_000,
    env: { ...process.env, BROWSERARENA_REPOSITORY: repo, BROWSERARENA_RESULTS_DIR: results,
      BROWSERARENA_REVISION: 'a'.repeat(40), BROWSERARENA_REFERENCE_REVISION: 'b'.repeat(40),
      LEXMOUNT_API_KEY: 'test-only', LEXMOUNT_PROJECT_ID: 'test-only', LEXMOUNT_BASE_URL: baseUrl,
      BROWSERARENA_CLEANUP_TIMEOUT_MS: '100', TEST_SUITE_MODE: mode, TEST_SUITE_CALLS: path.join(root, 'calls.log') },
  }); };
  const run = invoke(mode);
  return { root, repo, results, run, id, cleanup: () => { server.kill(); fs.rmSync(root, { recursive: true, force: true }); },
    resume: () => invoke('success', true), status: () => JSON.parse(fs.readFileSync(path.join(root, 'jobs', `${id}.json`), 'utf8')) };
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
  } finally { f.cleanup(); }
});
for (const mode of ['crash', 'incomplete']) test(`${mode} after starting sessions keeps the lock and never publishes partial comparisons`, () => {
  const f = scenario(mode); try {
    assert.equal(f.run.status, 0, f.run.stderr); assert.equal(f.status().status, 'needs_review');
    assert.equal(fs.existsSync(path.join(f.root, 'active')), true); assert.equal(activeResultsDir(f.results), f.results);
  } finally { f.cleanup(); }
});
test('unrelated activity in the same project is never mistaken for a leaked benchmark session', () => {
  const f = scenario('busy'); try {
    assert.equal(f.run.status, 0, f.run.stderr); assert.equal(f.status().status, 'finished', f.status().error);
    assert.equal(fs.existsSync(path.join(f.root, 'active')), false);
  } finally { f.cleanup(); }
});
test('a genuinely active owned session keeps the task locked and prevents publication', () => {
  const f = scenario('unreleased'); try {
    assert.equal(f.run.status, 0, f.run.stderr); assert.equal(f.status().status, 'needs_review');
    assert.equal(fs.existsSync(path.join(f.root, 'active')), true); assert.equal(activeResultsDir(f.results), f.results);
  } finally { f.cleanup(); }
});
test('an explicit reconciled resume preserves complete measurements and never pays to repeat them', () => {
  const f = scenario('unreleased'); try {
    assert.equal(f.status().status, 'needs_review');
    const file = path.join(f.root, 'evidence', f.id, 'results/hello-browser/lexmount-light/2030-02-01/c1/results.jsonl');
    const original = fs.readFileSync(file, 'utf8');
    const resumed = f.resume(); assert.equal(resumed.status, 0, resumed.stderr);
    assert.equal(f.status().status, 'finished', f.status().error);
    assert.equal(fs.readFileSync(file, 'utf8'), original);
    assert.deepEqual(fs.readFileSync(path.join(f.root, 'calls.log'), 'utf8').trim().split('\n'), ['hello-browser', 'browser-throughput', 'proxy-get']);
  } finally { f.cleanup(); }
});

test('an owned session hidden beyond the active-session list page still blocks publication', () => {
  const f = scenario('paged-unreleased'); try {
    assert.equal(f.run.status, 0, f.run.stderr); assert.equal(f.status().status, 'needs_review');
    assert.equal(fs.existsSync(path.join(f.root, 'active')), true); assert.equal(activeResultsDir(f.results), f.results);
  } finally { f.cleanup(); }
});
test('a paginated project list does not block completed owned sessions or query foreign IDs', () => {
  const f = scenario('paged-closed'); try {
    assert.equal(f.run.status, 0, f.run.stderr); assert.equal(f.status().status, 'finished', f.status().error);
    assert.equal(fs.existsSync(path.join(f.root, 'active')), false);
  } finally { f.cleanup(); }
});

test('a measured stage cannot report a supported proxy country as untested', () => {
  const f = scenario('unsupported-us'); try {
    assert.equal(f.run.status, 0, f.run.stderr); assert.equal(f.status().status, 'needs_review');
    assert.match(f.status().error, /50 measured samples/);
    assert.equal(activeResultsDir(f.results), f.results);
  } finally { f.cleanup(); }
});
