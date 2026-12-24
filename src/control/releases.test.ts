import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { activeResultsDir, activateRelease, addRun, prepareReference, referenceDates, SUITE_BENCHMARKS } from './releases.js';

function fixture(providers = ['tilion', 'lexmount-normal'], supportedCountries = ['US']) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-release-'));
  const reference = path.join(root, 'reference'), prepared = path.join(root, 'prepared');
  const raw = (JSON.stringify({ created_at: '2030-02-01T12:00:00Z', success: true }) + '\n').repeat(100);
  for (const benchmark of SUITE_BENCHMARKS) for (const provider of providers) {
    for (const level of benchmark === 'hello-browser' ? ['c1', 'c10'] : benchmark === 'proxy-get' ? [''] : ['c1']) {
      const directory = path.join(reference, benchmark, provider, '2030-02-01', level);
      fs.mkdirSync(directory, { recursive: true }); fs.writeFileSync(path.join(directory, 'results.jsonl'), benchmark === 'proxy-get'
        ? ['US', 'FR', 'BR', 'IN', 'JP'].flatMap(country => Array.from({ length: supportedCountries.includes(country) ? 50 : 1 }, () => JSON.stringify({ country, status: supportedCountries.includes(country) ? 'success' : 'unsupported' }))).join('\n') + '\n' : raw);
      fs.writeFileSync(path.join(directory, 'results.log'), 'private evidence');
    }
  }
  return { root, reference, prepared, raw };
}
test('a comparison release uses the latest complete day, not an unfinished newer run', () => {
  const f = fixture(); try {
    const directory = path.join(f.reference, 'browser-throughput/tilion/2030-02-02/c1');
    fs.mkdirSync(directory, { recursive: true }); fs.writeFileSync(path.join(directory, 'results.jsonl'), f.raw);
    assert.equal(referenceDates(f.reference)['browser-throughput'], '2030-02-01');
  } finally { fs.rmSync(f.root, { recursive: true }); }
});
test('publication groups dates without changing measurements or exposing private logs', () => {
  const f = fixture(); try {
    const release = prepareReference(f.reference, f.prepared, '2030-02-03', 'a'.repeat(40), 'b'.repeat(40));
    const sample = 'hello-browser/tilion/2030-02-03/c1/results.jsonl';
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

const corruptions = [
  { name: 'lifecycle missing c10', benchmark: 'hello-browser', file: 'c10/results.jsonl', change: null },
  { name: 'lifecycle 99 measured samples', benchmark: 'hello-browser', file: 'c1/results.jsonl', change: (rows: string[]) => rows.slice(1) },
  { name: 'throughput 99 measured samples', benchmark: 'browser-throughput', file: 'c1/results.jsonl', change: (rows: string[]) => rows.slice(1) },
  { name: 'proxy missing country', benchmark: 'proxy-get', file: 'results.jsonl', change: (rows: string[]) => rows.filter(row => JSON.parse(row).country !== 'JP') },
  { name: 'proxy 49 measured samples', benchmark: 'proxy-get', file: 'results.jsonl', change: (rows: string[]) => rows.slice(1) },
  { name: 'unparseable JSONL', benchmark: 'browser-throughput', file: 'c1/results.jsonl', change: (rows: string[]) => [...rows.slice(1), '{'] },
];
function corrupt(file: string, change: (typeof corruptions)[number]['change']) {
  if (!change) fs.rmSync(file);
  else fs.writeFileSync(file, change(fs.readFileSync(file, 'utf8').trim().split('\n')).join('\n') + '\n');
}
for (const item of corruptions) test(`official ${item.name} cannot be selected or activated even with matching artifact hashes`, () => {
  const f = fixture(); try {
    const relative = `${item.benchmark}/tilion/2030-02-03/${item.file}`;
    const release = prepareReference(f.reference, f.prepared, '2030-02-03', 'a'.repeat(40), 'b'.repeat(40));
    corrupt(path.join(f.reference, item.benchmark, 'tilion/2030-02-01', item.file), item.change);
    assert.throws(() => referenceDates(f.reference), /complete official reference/);
    corrupt(path.join(f.prepared, relative), item.change);
    for (const source of release.sources) {
      source.files = source.files.filter(file => fs.existsSync(path.join(f.prepared, file.path)));
      for (const file of source.files) file.sha256 = createHash('sha256').update(fs.readFileSync(path.join(f.prepared, file.path))).digest('hex');
    }
    release.complete = true;
    assert.throws(() => activateRelease(f.root, f.prepared, release));
    assert.equal(activeResultsDir(f.root), f.root);
  } finally { fs.rmSync(f.root, { recursive: true }); }
});

for (const provider of ['lexmount-light', 'lexmount-normal']) {
  test(`${provider} cannot replace supported US measurements with an unsupported marker at any publication gate`, () => {
    const f = fixture([provider]); try {
      const release = prepareReference(f.reference, f.prepared, '2030-02-03', 'a'.repeat(40), 'b'.repeat(40));
      const original = path.join(f.reference, 'proxy-get', provider, '2030-02-01');
      const absent = ['US', 'FR', 'BR', 'IN', 'JP'].map(country => JSON.stringify({ country, status: 'unsupported' })).join('\n') + '\n';
      fs.writeFileSync(path.join(original, 'results.jsonl'), absent);
      assert.throws(() => referenceDates(f.reference), /complete official reference/);
      assert.throws(() => addRun(release, path.join(f.root, 'ingestion'), original, 'proxy-get', provider, '2030-02-01', 'measured'), /50 measured samples/);
      const relative = `proxy-get/${provider}/2030-02-03/results.jsonl`;
      fs.writeFileSync(path.join(f.prepared, relative), absent);
      release.sources.find(source => source.benchmark === 'proxy-get')!.files.find(file => file.path === relative)!.sha256 = createHash('sha256').update(absent).digest('hex');
      release.complete = true;
      assert.throws(() => activateRelease(f.root, f.prepared, release), /50 measured samples/);
      assert.equal(activeResultsDir(f.root), f.root);
    } finally { fs.rmSync(f.root, { recursive: true }); }
  });
  test(`${provider} publishes fifty US measurements and one marker per unsupported country`, () => {
    const f = fixture([provider]); try {
      const release = prepareReference(f.reference, f.prepared, '2030-02-03', 'a'.repeat(40), 'b'.repeat(40));
      release.complete = true; activateRelease(f.root, f.prepared, release);
      assert.equal(activeResultsDir(f.root), path.join(f.root, 'releases/2030-02-03'));
    } finally { fs.rmSync(f.root, { recursive: true }); }
  });
}

test('providers without a verified proxy publish unsupported markers but cannot claim measured countries', () => {
  const complete = fixture(['aws-agentcore'], []), invalid = fixture(['aws-agentcore'], ['US']);
  try {
    const release = prepareReference(complete.reference, complete.prepared, '2030-02-03', 'a'.repeat(40), 'b'.repeat(40));
    release.complete = true; activateRelease(complete.root, complete.prepared, release);
    assert.throws(() => referenceDates(invalid.reference), /complete official reference/);
  } finally { fs.rmSync(complete.root, { recursive: true }); fs.rmSync(invalid.root, { recursive: true }); }
});

test('a sequential-only Solari measurement cannot contribute incomplete concurrent results', () => {
  const f = fixture(['solari'], ['US', 'FR', 'BR', 'IN', 'JP']);
  try {
    const directory = path.join(f.reference, 'hello-browser/solari/2030-02-01');
    fs.rmSync(path.join(directory, 'c10'), { recursive: true });
    const release = prepareReference(f.reference, f.prepared, '2030-02-03', 'a'.repeat(40), 'b'.repeat(40));
    const row = release.sources.find(s => s.benchmark === 'hello-browser')!;
    assert.deepEqual(row.files.map(file => file.path), ['hello-browser/solari/2030-02-03/c1/results.jsonl']);
    fs.mkdirSync(path.join(directory, 'c10'));
    fs.writeFileSync(path.join(directory, 'c10/results.jsonl'), '{}\n');
    assert.throws(() => referenceDates(f.reference), /complete official reference/);
    release.complete = true;
    activateRelease(f.root, f.prepared, release);
    assert.equal(activeResultsDir(f.root), path.join(f.root, 'releases/2030-02-03'));
  } finally { fs.rmSync(f.root, { recursive: true }); }
});
