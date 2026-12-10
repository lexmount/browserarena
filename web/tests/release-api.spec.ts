import { expect, test } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

test('a production server sees releases published and switched after startup', async ({ request }) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'arena-runtime-release-'));
  const socket = net.createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = (socket.address() as net.AddressInfo).port;
  await new Promise<void>((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));
  const server = spawn(process.execPath, [path.resolve('node_modules/next/dist/bin/next'), 'start', '--hostname', '127.0.0.1', '--port', String(port)], {
    env: { ...process.env, NODE_ENV: 'production', BROWSERARENA_RESULTS_DIR: directory }, stdio: 'ignore',
  });
  const url = `http://127.0.0.1:${port}/api/release`;
  try {
    await expect.poll(async () => request.get(url).then(r => r.status()).catch(() => 0), { timeout: 15000 }).toBe(404);
    for (const date of ['2099-01-01', '2099-01-02']) {
      const release = { schema_version: 1, date, complete: true, created_at: new Date().toISOString(),
        reference_revision: 'a'.repeat(40), measurement_revision: 'b'.repeat(40),
        workloads: { 'hello-browser': date, 'browser-throughput': date, 'proxy-get': date }, sources: [] };
      await fs.mkdir(path.join(directory, 'releases', date), { recursive: true });
      await fs.writeFile(path.join(directory, 'releases', date, 'release.json'), JSON.stringify(release));
      await fs.writeFile(path.join(directory, '.next-release.json'), JSON.stringify({ date }));
      await fs.rename(path.join(directory, '.next-release.json'), path.join(directory, '.active-release.json'));
      const response = await request.get(url);
      expect(response.status()).toBe(200);
      expect(await response.json()).toEqual(release);
      expect(response.headers()['cache-control']).toContain('no-store');
    }
  } finally {
    if (server.exitCode === null) {
      const exited = once(server, 'exit');
      server.kill('SIGTERM');
      const timer = setTimeout(() => server.kill('SIGKILL'), 5000);
      await exited;
      clearTimeout(timer);
    }
    await fs.rm(directory, { recursive: true, force: true });
  }
});
