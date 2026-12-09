import fs from 'node:fs/promises';
import syncFs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { saveJob, parseSuiteJob, type Job } from './jobs.js';
import { prepareReference, addRun, activateRelease, SUITE_BENCHMARKS, type Release, type SuiteBenchmark } from './releases.js';
import { validateCampaign } from '../benchmarks/captcha/publication.js';
import { resolveProvider } from '../providers/index.js';
import { PROXY_COUNTRIES } from '../benchmarks/proxy-get/schema.js';

const [root, id] = process.argv.slice(2);
if (!root || !/^\d{4}-\d{2}-\d{2}-hk-[a-f0-9-]+$/.test(id || '')) throw new Error('Invalid suite job');
const job: Job = JSON.parse(await fs.readFile(path.join(root, 'jobs', `${id}.json`), 'utf8'));
if (job.kind !== 'suite') throw new Error('Not a full-suite job');
const options = parseSuiteJob({ releaseDate: job.releaseDate, providers: job.providers });
const repository = process.env.BROWSERARENA_REPOSITORY!;
const results = process.env.BROWSERARENA_RESULTS_DIR || path.join(root, 'results');
const reference = syncFs.existsSync(path.join(repository, 'seed-results')) ? path.join(repository, 'seed-results') : path.join(repository, 'results');
const work = path.join(root, 'evidence', id);
const prepared = path.join(results, '.pending', id);
let sessionsStarted = false, safeToUnlock = false;

async function accountIsIdle() {
  const response = await fetch(`${process.env.LEXMOUNT_BASE_URL || 'https://api.lexmount.com'}/instance/v2/sessions`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': process.env.LEXMOUNT_API_KEY!, 'x-project-id': process.env.LEXMOUNT_PROJECT_ID! },
    body: JSON.stringify({ status: 'active' }), signal: AbortSignal.timeout(15_000),
  });
  const data = await response.json();
  if (!response.ok || !Array.isArray(data.sessions)) throw new Error('无法确认云端会话状态');
  return data.sessions.length === 0;
}
async function command(args: string[], name: string) {
  const file = await fs.open(path.join(work, `${name}.log`), 'wx', 0o600);
  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn(process.execPath, [path.join(repository, 'dist/cli.js'), ...args], {
        cwd: work, env: process.env, stdio: ['ignore', file.fd, file.fd],
      });
      const timer = setTimeout(() => child.kill('SIGTERM'), 90 * 60_000);
      const force = setTimeout(() => child.kill('SIGKILL'), 91 * 60_000);
      child.once('error', reject);
      child.once('exit', (code, signal) => {
        clearTimeout(timer); clearTimeout(force);
        code === 0 ? resolve() : reject(new Error(`${name} 未正常结束（${code ?? signal}）`));
      });
    });
  } finally { await file.close(); }
}
function assertSamples(directory: string, benchmark: SuiteBenchmark, provider: string) {
  const read = (file: string) => syncFs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
  if (benchmark === 'proxy-get') {
    const rows = read(path.join(directory, 'results.jsonl'));
    for (const country of PROXY_COUNTRIES) {
      const supported = resolveProvider(provider).proxyCountries?.includes(country);
      const records = rows.filter(r => r.country === country);
      if (records.length !== (supported ? 50 : 1) || (!supported && records[0].status !== 'unsupported'))
        throw new Error(`${provider}/${country} 的代理样本不完整`);
    }
    if (rows.some(r => r.cleanup_error)) throw new Error(`${provider} 的代理会话尚未释放`);
  } else for (const level of benchmark === 'hello-browser' ? [1, 10] : [1]) {
    const rows = read(path.join(directory, `c${level}`, 'results.jsonl')).filter(r => !r.warmup);
    if (rows.length !== 100) throw new Error(`${benchmark}/${provider}/c${level} 未完成 100 次测量`);
    if (rows.some(r => r.error_stage === 'session_release' || r.session_release_ms === null && r.id))
      throw new Error(`${benchmark}/${provider} 的会话清理未完成`);
  }
}
async function addSupplemental(release: Release) {
  const existing = await fs.readdir(path.join(results, 'captcha'));
  const reused = (await Promise.all(existing.filter(n => n.endsWith('.json')).map(async name => {
    const campaign = validateCampaign(JSON.parse(await fs.readFile(path.join(results, 'captcha', name), 'utf8')));
    if (!options.providers.every(provider => campaign.providers.includes(provider))) return null;
    const status = await fs.readFile(path.join(root, 'jobs', `${campaign.id}.json`), 'utf8').then(JSON.parse).catch(() => null);
    return status?.status === 'finished' ? campaign : null;
  }))).filter(c => c !== null).sort((a, b) => b.started_at.localeCompare(a.started_at))[0];
  if (!reused) throw new Error('没有可复用的已完成验证码结果');
  const official = (await Promise.all((await fs.readdir(path.join(reference, 'captcha'))).filter(n => n.endsWith('.json'))
    .map(async name => validateCampaign(JSON.parse(await fs.readFile(path.join(reference, 'captcha', name), 'utf8'))))))
    .filter(c => c.protocol_version === reused.protocol_version).sort((a, b) => b.started_at.localeCompare(a.started_at))[0];
  if (!official) throw new Error('官方没有与已保存验证码结果相同协议的对比批次');
  release.captcha_campaigns = [official.id, reused.id];
  await fs.mkdir(path.join(prepared, 'captcha'), { recursive: true });
  for (const campaign of [official, reused]) {
    const origin = campaign === reused ? results : reference;
    const file = `captcha/${campaign.id}.json`, bytes = await fs.readFile(path.join(origin, file));
    await fs.writeFile(path.join(prepared, file), bytes, { flag: 'wx' });
    release.sources.push({ benchmark: 'captcha', provider: campaign.providers.join(', '), origin: campaign === reused ? 'reused' : 'official',
      source_date: campaign.started_at.slice(0, 10), started_at: campaign.started_at, finished_at: campaign.finished_at,
      files: [{ path: file, sha256: createHash('sha256').update(bytes).digest('hex') }] });
  }
  const weeks = (await fs.readdir(path.join(reference, 'stealth'))).filter(n => /^\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort();
  if (weeks.length) {
    const file = `stealth/${weeks.at(-1)}`, bytes = await fs.readFile(path.join(reference, file));
    const data = JSON.parse(bytes.toString());
    await fs.mkdir(path.join(prepared, 'stealth'), { recursive: true }); await fs.writeFile(path.join(prepared, file), bytes);
    release.sources.push({ benchmark: 'stealth', provider: data.providers.map((p: { provider: string }) => p.provider).join(', '),
      origin: 'official', source_date: data.date, files: [{ path: file, sha256: createHash('sha256').update(bytes).digest('hex') }] });
  }
}
try {
  job.worker_pid = process.pid; await saveJob(root, job);
  if (!process.env.LEXMOUNT_API_KEY || !process.env.LEXMOUNT_PROJECT_ID) throw new Error('缺少测试配置');
  if (!(await accountIsIdle())) throw new Error('测试账号仍有活动会话，请先核对');
  if (syncFs.existsSync(path.join(results, 'releases', options.releaseDate))) throw new Error('这个比较版本已经发布');
  await fs.mkdir(work, { recursive: true });
  const release = prepareReference(reference, prepared, options.releaseDate, process.env.BROWSERARENA_REFERENCE_REVISION!,
    process.env.BROWSERARENA_REVISION!, options.providers);
  await addSupplemental(release);
  for (const benchmark of SUITE_BENCHMARKS) for (const provider of options.providers) {
    job.error = `正在运行 ${benchmark} · ${provider}`; await saveJob(root, job);
    const date = release.workloads[benchmark];
    const args = [`--benchmark=${benchmark}`, `--provider=${provider}`, `--run-date=${date}`,
      `--runs=${benchmark === 'proxy-get' ? 50 : 100}`, `--concurrency=${benchmark === 'hello-browser' ? '1,10' : '1'}`,
      ...(benchmark === 'browser-throughput' ? ['--loops=1', '--articles=fixed'] : []),
      ...(benchmark === 'proxy-get' ? ['--countries=US,FR,BR,IN,JP', '--rate=10', `--run-id=${id}-${provider}`] : [])];
    if (benchmark === 'proxy-get') await command([...args, '--preflight'], `${benchmark}-${provider}-preflight`);
    sessionsStarted = true;
    await command(args, `${benchmark}-${provider}`);
    if (!(await accountIsIdle())) throw new Error('云端仍有活动会话，已停止后续测试');
    const directory = path.join(work, 'results', benchmark, provider, date);
    assertSamples(directory, benchmark, provider);
    addRun(release, prepared, directory, benchmark, provider, date, 'measured');
    await fs.writeFile(path.join(work, 'progress.json'), JSON.stringify(release));
  }
  release.complete = true; activateRelease(results, prepared, release);
  job.status = 'finished'; delete job.error; safeToUnlock = true;
} catch (error) {
  job.error = error instanceof Error ? error.message : '完整测试未正常结束';
  safeToUnlock = !sessionsStarted;
  job.status = safeToUnlock ? 'failed' : 'needs_review';
} finally {
  job.finished_at = new Date().toISOString(); await saveJob(root, job);
  if (safeToUnlock && await fs.readFile(path.join(root, 'active', 'job'), 'utf8') === id)
    await fs.rm(path.join(root, 'active'), { recursive: true });
}
