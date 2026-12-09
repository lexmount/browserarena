import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { activeResultsDir, activateRelease, prepareReference, referenceDates, SUITE_BENCHMARKS } from './releases.js';

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-release-'));
  const reference = path.join(root, 'reference'), prepared = path.join(root, 'prepared');
  const raw = '{"created_at":"2030-02-01T12:00:00Z","success":true}\n';
  for (const benchmark of SUITE_BENCHMARKS) for (const provider of ['alpha', 'beta']) {
    const directory = path.join(reference, benchmark, provider, '2030-02-01', benchmark === 'proxy-get' ? '' : 'c1');
    fs.mkdirSync(directory, { recursive: true }); fs.writeFileSync(path.join(directory, 'results.jsonl'), raw);
    fs.writeFileSync(path.join(directory, 'results.log'), 'private evidence');
  }
  return { root, reference, prepared, raw };
}
test('a comparison release uses the latest complete day, not an unfinished newer run', () => {
  const f = fixture(); try {
    const directory = path.join(f.reference, 'browser-throughput/alpha/2030-02-02/c1');
    fs.mkdirSync(directory, { recursive: true }); fs.writeFileSync(path.join(directory, 'results.jsonl'), f.raw);
    assert.equal(referenceDates(f.reference)['browser-throughput'], '2030-02-01');
  } finally { fs.rmSync(f.root, { recursive: true }); }
});
test('publication groups dates without changing measurements or exposing private logs', () => {
  const f = fixture(); try {
    const release = prepareReference(f.reference, f.prepared, '2030-02-03', 'a'.repeat(40), 'b'.repeat(40));
    const sample = 'hello-browser/alpha/2030-02-03/c1/results.jsonl';
    assert.equal(fs.readFileSync(path.join(f.prepared, sample), 'utf8'), f.raw);
    assert.equal(fs.existsSync(path.join(f.prepared, sample.replace('results.jsonl', 'results.log'))), false);
    assert.equal(release.sources[0].source_date, '2030-02-01');
    assert.throws(() => activateRelease(f.root, f.prepared, release), /complete/);
    assert.equal(activeResultsDir(f.root), f.root);
    release.complete = true; activateRelease(f.root, f.prepared, release);
    assert.equal(activeResultsDir(f.root), path.join(f.root, 'releases/2030-02-03'));
  } finally { fs.rmSync(f.root, { recursive: true }); }
});
test('changed artifacts and invalid release pointers fail instead of silently falling back', () => {
  const f = fixture(); try {
    const release = prepareReference(f.reference, f.prepared, '2030-02-03', 'a'.repeat(40), 'b'.repeat(40));
    fs.appendFileSync(path.join(f.prepared, release.sources[0].files[0].path), 'changed'); release.complete = true;
    assert.throws(() => activateRelease(f.root, f.prepared, release), /changed/);
    fs.writeFileSync(path.join(f.root, '.active-release.json'), '{"date":"../../other"}');
    assert.throws(() => activeResultsDir(f.root), /pointer/);
  } finally { fs.rmSync(f.root, { recursive: true }); }
});
