import fs from 'node:fs';
import path from 'node:path';
import { declaredProxyCountries } from '../providers/proxy-capabilities.js';
import { PROXY_COUNTRIES } from '../benchmarks/proxy-get/schema.js';
import type { SuiteBenchmark } from './releases.js';

export function publicationConcurrency(benchmark: SuiteBenchmark, provider: string): readonly number[] {
  // TinyFish runs sequentially by default. Solari Free allows three simultaneous sessions.
  // This is a publication plan, not a claim about the provider's product limit.
  return benchmark === 'hello-browser' && !['tinyfish', 'solari'].includes(provider) ? [1, 10] : [1];
}
export function validateRun(directory: string, benchmark: SuiteBenchmark, provider: string, levels: readonly number[] = publicationConcurrency(benchmark, provider)) {
  const read = (file: string): Record<string, unknown>[] => {
    const lines = fs.readFileSync(path.join(directory, file), 'utf8').trim().split('\n').filter(Boolean);
    if (!lines.length) throw new Error(`Missing samples: ${directory}/${file}`);
    return lines.map(line => {
      const row = JSON.parse(line);
      if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error(`Invalid sample: ${directory}/${file}`);
      return row;
    });
  };
  if (benchmark === 'proxy-get') {
    const supported = declaredProxyCountries(provider);
    const rows = read('results.jsonl');
    if (rows.some(row => !PROXY_COUNTRIES.includes(row.country as typeof PROXY_COUNTRIES[number]))) throw new Error('Unexpected proxy country');
    for (const country of PROXY_COUNTRIES) {
      const samples = rows.filter(row => row.country === country);
      const valid = supported.includes(country)
        ? samples.length === 50 && samples.every(row => row.status === 'success' || row.status === 'failed')
        : samples.length === 1 && samples[0].status === 'unsupported';
      if (!valid) throw new Error(`${directory}/${country} requires ${supported.includes(country) ? '50 measured samples' : 'one unsupported marker'}`);
    }
    if (rows.some(row => row.cleanup_error)) throw new Error(`${directory} has unreleased proxy sessions`);
  } else {
    // Optional levels still need a full sample when included in the publication.
    const present = fs.readdirSync(directory).filter(name => /^c[1-9]\d*$/.test(name)).map(name => Number(name.slice(1)));
    for (const level of new Set([...levels, ...present])) {
      const rows = read(`c${level}/results.jsonl`).filter(row => !row.warmup);
      if (rows.length !== 100) throw new Error(`${directory}/c${level} requires 100 measured samples`);
      if (rows.some(row => row.error_stage === 'session_release' || row.session_release_ms === null && row.id))
        throw new Error(`${directory} has unreleased sessions`);
    }
  }
}
