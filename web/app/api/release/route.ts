import { connection } from 'next/server';
import { comparisonRelease } from '@/lib/comparison-release';
export async function GET() {
  await connection();
  const release = comparisonRelease();
  const headers = { 'Cache-Control': 'no-store' };
  return release ? Response.json(release, { headers }) : Response.json({ error: 'No comparison release published' }, { status: 404, headers });
}
