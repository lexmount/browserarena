import path from 'node:path';
import { activeRelease, activeResultsDir } from '../../src/control/active-release';
export function baseResultsDir() {
  return process.env.BROWSERARENA_RESULTS_DIR || process.env.RESULTS_DIR || path.join(process.cwd(), '..', 'results');
}
export const comparisonRelease = () => activeRelease(baseResultsDir());
export const comparisonResultsDir = () => activeResultsDir(baseResultsDir());

/** Describe only the measurements shown on this benchmark's page. */
export function releaseCoverageDescription(release: NonNullable<ReturnType<typeof comparisonRelease>>, benchmark: string) {
  const sources = release.sources.filter(source => benchmark === 'all' || source.benchmark === benchmark);
  if (sources.some(source => source.origin === 'measured')) return 'New measurements and official published baselines.';
  if (sources.some(source => source.origin === 'reused')) return 'Reused measurements and official published baselines. No new sessions were run for this benchmark.';
  if (sources.some(source => source.origin === 'official')) return 'Official published baselines only. No new measurements were run for this benchmark.';
  return 'No measurements are included for this benchmark.';
}
