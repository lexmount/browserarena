import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID, timingSafeEqual, createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { hostname } from 'node:os';

export type CaptchaJobOptions = { kind?: 'captcha'; rounds: number; providers: string[]; excludeTypes: string[] };
export type SuiteJobOptions = { kind: 'suite'; rounds: 100; providers: string[]; excludeTypes: []; releaseDate: string };
export type JobOptions = CaptchaJobOptions | SuiteJobOptions;
export type Job = JobOptions & { id: string; started_at: string; status: 'running' | 'finished' | 'failed' | 'needs_review'; finished_at?: string; error?: string; worker_pid?: number; host?: string; controller_revision?: string };
const types = ['turnstile', 'recaptcha', 'hcaptcha', 'recaptcha-v3', 'geetest', 'text', 'perimeterx'];
export function parseJob(value: unknown): CaptchaJobOptions {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('任务参数无效');
  const row = value as Record<string, unknown>;
  if (Object.keys(row).some(k => !['rounds', 'providers', 'excludeTypes'].includes(k))) throw new Error('不支持的任务参数');
  const { rounds, providers, excludeTypes = [] } = row;
  if (!Number.isInteger(rounds) || Number(rounds) < 1 || Number(rounds) > 20) throw new Error('轮数须为 1–20');
  if (!Array.isArray(providers) || !providers.length || providers.some(p => !['lexmount-light', 'lexmount-normal'].includes(p)) || new Set(providers).size !== providers.length) throw new Error('请选择 Lexmount 测试模式');
  if (!Array.isArray(excludeTypes) || excludeTypes.length >= types.length || excludeTypes.some(t => !types.includes(t)) || new Set(excludeTypes).size !== excludeTypes.length) throw new Error('排除类型无效');
  return { rounds: Number(rounds), providers, excludeTypes };
}
export function parseSuiteJob(value: unknown): SuiteJobOptions {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('任务参数无效');
  const row = value as Record<string, unknown>;
  if (Object.keys(row).some(k => !['releaseDate', 'providers'].includes(k))) throw new Error('不支持的任务参数');
  const date = row.releaseDate;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))
    || new Date(date).toISOString().slice(0, 10) !== date) throw new Error('发布日期无效');
  const { providers } = parseJob({ rounds: 1, providers: row.providers });
  return { kind: 'suite', rounds: 100, providers, excludeTypes: [], releaseDate: date };
}
export function authorized(header: string | null, password: string | undefined): boolean {
  if (!password || password.length < 16 || !header?.startsWith('Basic ')) return false;
  const expected = `admin:${password}`;
  const actual = Buffer.from(header.slice(6), 'base64').toString('utf8');
  const digest = (v: string) => createHash('sha256').update(v).digest();
  return timingSafeEqual(digest(actual), digest(expected));
}
export function dataRoot() { return process.env.BROWSERARENA_DATA_DIR || '/data/browserarena'; }
export async function saveJob(root: string, job: Job) {
  const file = path.join(root, 'jobs', `${job.id}.json`);
  const temp = file + '.' + randomUUID() + '.tmp';
  await fs.writeFile(temp, JSON.stringify(job, null, 2), { mode: 0o600 });
  await fs.rename(temp, file);
}
export async function listJobs(root: string): Promise<{ jobs: Job[]; locked: boolean }> {
  let names: string[] = [];
  try { names = await fs.readdir(path.join(root, 'jobs')); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
  const jobs = await Promise.all(names.filter(n => /^\d{4}-\d{2}-\d{2}-hk-[a-f0-9-]+\.json$/.test(n)).map(async name => JSON.parse(await fs.readFile(path.join(root, 'jobs', name), 'utf8')) as Job));
  for (const job of jobs) {
    if (job.status !== 'running') continue;
    let alive = job.host === hostname();
    if (alive && job.worker_pid) {
      try { process.kill(job.worker_pid, 0); } catch { alive = false; }
    } else if (Date.now() - Date.parse(job.started_at) > 30_000) alive = false;
    if (!alive) { job.status = 'needs_review'; job.error = '执行实例已中断；核对云端会话后才能解除运行锁'; await saveJob(root, job); }
  }
  const locked = await fs.stat(path.join(root, 'active')).then(() => true, e => { if (e.code === 'ENOENT') return false; throw e; });
  return { jobs: jobs.sort((a, b) => b.started_at.localeCompare(a.started_at)), locked };
}
export async function startJob(root: string, options: JobOptions, repository: string, worker?: string) {
  if (!/^[a-f0-9]{40}$/.test(process.env.BROWSERARENA_REVISION || '')) throw new Error('未配置部署源码版本，无法启动测试');
  if (options.kind === 'suite') {
    if (!/^[a-f0-9]{40}$/.test(process.env.BROWSERARENA_REFERENCE_REVISION || '')) throw new Error('未配置官方基线版本，无法启动测试');
    const results = process.env.BROWSERARENA_RESULTS_DIR || path.join(root, 'results');
    if (await fs.stat(path.join(results, 'releases', options.releaseDate)).then(() => true, e => { if (e.code === 'ENOENT') return false; throw e; }))
      throw new Error('这个发布日期已经发布，请选择新的版本日期');
  }
  const workerPath = worker || path.join(repository, 'dist/control', options.kind === 'suite' ? 'suite-worker.js' : 'worker.js');
  await fs.mkdir(path.join(root, 'jobs'), { recursive: true });
  try { await fs.mkdir(path.join(root, 'active')); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw new Error('已有任务运行或等待会话核查，请勿重复启动'); throw e; }
  const job: Job = { ...options, id: `${new Date().toISOString().slice(0, 10)}-hk-${randomUUID()}`, started_at: new Date().toISOString(), status: 'running', host: hostname() };
  let childStarted = false;
  try {
    await saveJob(root, job);
    await fs.writeFile(path.join(root, 'active', 'job'), job.id, { mode: 0o600 });
    const log = await fs.open(path.join(root, 'jobs', `${job.id}.log`), 'wx', 0o600);
    try {
      const child = spawn(process.execPath, [workerPath, root, job.id], { cwd: repository, detached: true, stdio: ['ignore', log.fd, log.fd], env: { ...process.env, BROWSERARENA_REPOSITORY: repository } });
      await new Promise<void>((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
      childStarted = true; child.unref();
    } finally { await log.close(); }
    return job;
  } catch (e) {
    if (!childStarted) { job.status = 'needs_review'; job.error = '任务进程未能启动，未创建测试会话'; await saveJob(root, job); await fs.rm(path.join(root, 'active'), { recursive: true }); }
    throw e;
  }
}
