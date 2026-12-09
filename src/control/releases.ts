import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { validateRun, publicationConcurrency } from './sample-integrity.js';
import { validDate } from './active-release.js';
export { validDate, activeRelease, activeResultsDir } from './active-release.js';

export const SUITE_BENCHMARKS = ['hello-browser', 'browser-throughput', 'proxy-get'] as const;
export type SuiteBenchmark = typeof SUITE_BENCHMARKS[number];
export type ReleaseSource = {
  benchmark: string; provider: string; source_date: string; origin: 'official' | 'measured' | 'reused';
  files: { path: string; sha256: string }[]; started_at?: string; finished_at?: string;
};
export type Release = {
  schema_version: 1; date: string; complete: boolean; created_at: string;
  reference_revision: string; measurement_revision: string;
  workloads: Record<SuiteBenchmark, string>; sources: ReleaseSource[];
  captcha_campaigns?: string[];
  controller_revision?: string;
  runner?: { label: string; node_version: string; cpu_limit_cores?: number; memory_limit_bytes?: number };
};
function runnerInfo(): Release['runner'] {
  const read = (file: string) => { try { return fs.readFileSync(file, 'utf8').trim(); } catch { return ''; } };
  const [quota, period] = read('/sys/fs/cgroup/cpu.max').split(/\s+/).map(Number);
  const memory = Number(read('/sys/fs/cgroup/memory.max'));
  return { label: process.env.BROWSERARENA_RUNNER_LABEL || 'Configured runtime', node_version: process.version,
    ...(quota > 0 && period > 0 && { cpu_limit_cores: quota / period }),
    ...(memory > 0 && Number.isFinite(memory) && { memory_limit_bytes: memory }) };
}
const directories = (directory: string) => fs.existsSync(directory)
  ? fs.readdirSync(directory, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name) : [];
export function referenceDates(root: string): Record<SuiteBenchmark, string> {
  return Object.fromEntries(SUITE_BENCHMARKS.map(benchmark => {
    const providers = directories(path.join(root, benchmark)).map(provider => ({ provider,
      dates: directories(path.join(root, benchmark, provider)).filter(validDate).sort() })).filter(p => p.dates.length);
    const dates = [...new Set(providers.flatMap(p => p.dates))].sort();
    const complete = dates.reverse().find(date => providers.every(({ provider, dates }) => {
      if (dates[0] > date) return true;
      if (!dates.includes(date)) return false;
      try { validateRun(path.join(root, benchmark, provider, date), benchmark, publicationConcurrency(benchmark, provider)); return true; }
      catch { return false; }
    }));
    if (!complete) throw new Error(`No complete official reference for ${benchmark}`);
    return [benchmark, complete];
  })) as Record<SuiteBenchmark, string>;
}
export function copyRun(source: string, destination: string, relative: string): ReleaseSource['files'] {
  const copied: ReleaseSource['files'] = [];
  for (const file of fs.readdirSync(source, { withFileTypes: true })) {
    if (file.isDirectory() && /^c\d+$/.test(file.name)) {
      copied.push(...copyRun(path.join(source, file.name), path.join(destination, file.name), `${relative}/${file.name}`));
    } else if (file.isFile() && ['results.jsonl', '_meta.json'].includes(file.name)) {
      const bytes = fs.readFileSync(path.join(source, file.name));
      fs.mkdirSync(destination, { recursive: true });
      fs.writeFileSync(path.join(destination, file.name), bytes, { flag: 'wx' });
      copied.push({ path: `${relative}/${file.name}`, sha256: createHash('sha256').update(bytes).digest('hex') });
    }
  }
  return copied;
}
export function addRun(release: Release, root: string, source: string, benchmark: SuiteBenchmark,
  provider: string, sourceDate: string, origin: ReleaseSource['origin']) {
  validateRun(source, benchmark, publicationConcurrency(benchmark, provider));
  const relative = `${benchmark}/${provider}/${release.date}`;
  const files = copyRun(source, path.join(root, relative), relative);
  if (!files.some(file => file.path.endsWith('/results.jsonl'))) throw new Error(`Missing samples for ${benchmark}/${provider}`);
  const meta = fs.existsSync(path.join(source, '_meta.json')) ? JSON.parse(fs.readFileSync(path.join(source, '_meta.json'), 'utf8')) : {};
  release.sources.push({ benchmark, provider, source_date: sourceDate, origin, files,
    ...(meta.started_at && { started_at: meta.started_at }), ...(meta.finished_at && { finished_at: meta.finished_at }) });
}
export function prepareReference(reference: string, destination: string, date: string,
  referenceRevision: string, measurementRevision: string, measuredProviders: string[] = []): Release {
  if (!validDate(date) || ![referenceRevision, measurementRevision].every(v => /^[a-f0-9]{40}$/.test(v)))
    throw new Error('Invalid release date or source revision');
  const workloads = referenceDates(reference);
  const release: Release = { schema_version: 1, date, complete: false, created_at: new Date().toISOString(),
    reference_revision: referenceRevision, measurement_revision: measurementRevision, workloads, sources: [], runner: runnerInfo() };
  for (const benchmark of SUITE_BENCHMARKS) for (const provider of directories(path.join(reference, benchmark))) {
    if (measuredProviders.includes(provider)) continue;
    const source = path.join(reference, benchmark, provider, workloads[benchmark]);
    if (fs.existsSync(source) && fs.existsSync(path.join(source, benchmark === 'proxy-get' ? 'results.jsonl' : 'c1/results.jsonl')))
      addRun(release, destination, source, benchmark, provider, workloads[benchmark], 'official');
  }
  return release;
}
export function activateRelease(base: string, prepared: string, release: Release) {
  if (!release.complete || !validDate(release.date)) throw new Error('Only a complete release can be published');
  for (const source of release.sources) for (const file of source.files) {
    if (file.path.startsWith('/') || file.path.split('/').includes('..')) throw new Error('Invalid release artifact path');
    const hash = createHash('sha256').update(fs.readFileSync(path.join(prepared, file.path))).digest('hex');
    if (hash !== file.sha256) throw new Error(`Release artifact changed: ${file.path}`);
  }
  for (const source of release.sources) if (SUITE_BENCHMARKS.includes(source.benchmark as SuiteBenchmark)) {
    const benchmark = source.benchmark as SuiteBenchmark;
    validateRun(path.join(prepared, benchmark, source.provider, release.date), benchmark, publicationConcurrency(benchmark, source.provider));
  }
  const destination = path.join(base, 'releases', release.date);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  if (fs.existsSync(destination)) throw new Error('This comparison release already exists');
  fs.writeFileSync(path.join(prepared, 'release.json'), JSON.stringify(release, null, 2));
  fs.renameSync(prepared, destination);
  const pointer = path.join(base, `.active-release-${randomUUID()}.tmp`);
  fs.writeFileSync(pointer, JSON.stringify({ date: release.date }));
  fs.renameSync(pointer, path.join(base, '.active-release.json'));
}
