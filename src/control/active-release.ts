import fs from 'node:fs';
import path from 'node:path';
import type { Release } from './releases.js';

export function validDate(date: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date))
    && new Date(date).toISOString().slice(0, 10) === date;
}
export function activeRelease(base: string): Release | null {
  const pointer = path.join(base, '.active-release.json');
  if (!fs.existsSync(pointer)) return null;
  const { date } = JSON.parse(fs.readFileSync(pointer, 'utf8'));
  if (typeof date !== 'string' || !validDate(date)) throw new Error('Invalid comparison release pointer');
  const release: Release = JSON.parse(fs.readFileSync(path.join(base, 'releases', date, 'release.json'), 'utf8'));
  if (release.schema_version !== 1 || release.date !== date || release.complete !== true)
    throw new Error('The active comparison release is incomplete');
  return release;
}
export function activeResultsDir(base: string): string {
  const release = activeRelease(base);
  return release ? path.join(base, 'releases', release.date) : base;
}
