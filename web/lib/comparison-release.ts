import path from 'node:path';
import { activeRelease, activeResultsDir } from '../../src/control/active-release';
export function baseResultsDir() {
  return process.env.BROWSERARENA_RESULTS_DIR || process.env.RESULTS_DIR || path.join(process.cwd(), '..', 'results');
}
export const comparisonRelease = () => activeRelease(baseResultsDir());
export const comparisonResultsDir = () => activeResultsDir(baseResultsDir());
