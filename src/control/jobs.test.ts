import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { authorized, listJobs, parseJob, saveJob, startJob, type Job } from './jobs.js';
const options = { rounds: 5, providers: ['lexmount-light', 'lexmount-normal'], excludeTypes: ['hcaptcha'] };
test('only configured administrators can start paid runs', () => {
  const password = 'a-long-private-password';
  const header = 'Basic ' + Buffer.from('admin:' + password).toString('base64');
  assert.equal(authorized(header, password), true);
  for (const v of [null, 'Bearer xxx', 'Basic !!!', 'Basic ' + Buffer.from('guest:' + password).toString('base64')]) assert.equal(authorized(v, password), false);
  assert.equal(authorized(header, undefined), false);
  assert.equal(authorized('Basic ' + Buffer.from('admin:short').toString('base64'), 'short'), false);
});
test('task requests cannot inject commands, change providers or remove every fixture', () => {
  assert.deepEqual(parseJob(options), options);
  for (const v of [{ ...options, rounds: 0 }, { ...options, rounds: 21 }, { ...options, rounds: 1.5 }, { ...options, providers: ['kernel'] }, { ...options, providers: ['lexmount-light;rm'] }, { ...options, out: '/etc' }, { ...options, excludeTypes: ['unknown'] }, { ...options, providers: [] }, { ...options, excludeTypes: ['hcaptcha', 'hcaptcha'] }]) assert.throws(() => parseJob(v));
});
test('simultaneous starts create one worker; a saved result survives a fresh reader', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'browserarena-jobs-'));
  const previous = process.env.BROWSERARENA_REVISION;
  process.env.BROWSERARENA_REVISION = 'a'.repeat(40);
  try {
    const worker = path.join(root, 'fake-worker.cjs');
    await fs.writeFile(worker, `const fs=require('fs'),path=require('path');const [root,id]=process.argv.slice(2);setTimeout(()=>{const p=path.join(root,'jobs',id+'.json');const j=JSON.parse(fs.readFileSync(p));j.status='finished';fs.writeFileSync(p,JSON.stringify(j));fs.rmSync(path.join(root,'active'),{recursive:true});},150);`);
    const starts = await Promise.allSettled([startJob(root, options, process.cwd(), worker), startJob(root, options, process.cwd(), worker)]);
    assert.equal(starts.filter(r => r.status === 'fulfilled').length, 1);
    assert.equal(starts.filter(r => r.status === 'rejected').length, 1);
    let state = await listJobs(root);
    for (let i = 0; i < 100 && state.locked; i++) { await new Promise(r => setTimeout(r, 20)); state = await listJobs(root); }
    assert.equal(state.jobs.length, 1); assert.equal(state.jobs[0].status, 'finished'); assert.equal(state.locked, false);
    assert.equal((await listJobs(root)).jobs[0].rounds, 5);
  } finally { if (previous === undefined) delete process.env.BROWSERARENA_REVISION; else process.env.BROWSERARENA_REVISION = previous; await fs.rm(root, { recursive: true, force: true }); }
});
test('after container replacement a pending job blocks new paid sessions until review', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'browserarena-restart-'));
  try {
    await fs.mkdir(path.join(root, 'jobs')); await fs.mkdir(path.join(root, 'active'));
    const job: Job = { ...options, id: '2026-12-09-hk-abcd', started_at: '2026-12-09T00:00:00Z', status: 'running', host: 'previous-pod' };
    await saveJob(root, job);
    const state = await listJobs(root);
    assert.equal(state.locked, true); assert.equal(state.jobs[0].status, 'needs_review');
    assert.equal((await listJobs(root)).jobs[0].status, 'needs_review');
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
test('missing deployed source version prevents starting any worker', async () => {
  const old = process.env.BROWSERARENA_REVISION; delete process.env.BROWSERARENA_REVISION;
  try { await assert.rejects(startJob('/does-not-exist', options, process.cwd()), /版本/); }
  finally { if (old) process.env.BROWSERARENA_REVISION = old; }
});
