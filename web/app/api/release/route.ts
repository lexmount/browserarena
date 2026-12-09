import { comparisonRelease } from '@/lib/comparison-release';
export async function GET() {
  const release = comparisonRelease();
  return release ? Response.json(release) : Response.json({ error: 'No comparison release published' }, { status: 404 });
}
