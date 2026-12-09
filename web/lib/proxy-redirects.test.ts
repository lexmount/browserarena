import assert from 'node:assert/strict';
import test from 'node:test';
import { NextRequest } from 'next/server';
import { GET as leaderboard } from '../app/api/leaderboard/route';
import { GET as authenticate } from '../app/internal/auth/route';
import { createLinkToken, INTERNAL_SECRET_ENV, INTERNAL_SESSION_COOKIE } from './internal-auth';

test('public API redirects keep the browser origin behind an HTTPS reverse proxy', async () => {
  for (const percentile of ['median', 'p90', 'p95', 'p99']) {
    const request = new NextRequest(`http://0.0.0.0:8080/api/leaderboard?percentile=${percentile}`, {
      headers: { host: 'arena.example', 'x-forwarded-host': 'arena.example', 'x-forwarded-proto': 'https' },
    });
    const response = await leaderboard(request);
    assert.equal(response.status, 307);
    assert.equal(response.headers.get('location'), `/api/leaderboard/${percentile}`);
  }
  assert.equal((await leaderboard(new NextRequest('https://arena.example/api/leaderboard?percentile=invalid'))).status, 400);
});
test('token exchange redirects within the current browser origin and drops the token', async () => {
  const before = process.env[INTERNAL_SECRET_ENV];
  try {
    const secret = 'test-only-secret'.repeat(3); process.env[INTERNAL_SECRET_ENV] = secret;
    const token = createLinkToken('test@example.test', secret);
    const response = await authenticate(new NextRequest(`http://0.0.0.0:8080/internal/auth?t=${token}`));
    assert.equal(response.status, 303); assert.equal(response.headers.get('location'), '/internal');
    assert.match(response.headers.get('set-cookie')!, new RegExp(INTERNAL_SESSION_COOKIE));
    assert.equal(response.headers.get('cache-control'), 'no-store');
  } finally { if (before === undefined) delete process.env[INTERNAL_SECRET_ENV]; else process.env[INTERNAL_SECRET_ENV] = before; }
});
