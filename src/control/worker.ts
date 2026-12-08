import fs from 'node:fs/promises';
import path from 'node:path';
import { configuration } from '../benchmarks/captcha/protocol.mjs';
import { runCampaign } from '../benchmarks/captcha/main.mjs';
import { exportCampaign } from '../benchmarks/captcha/publication.js';
import { REQUIRED_ENV } from '../benchmarks/captcha/providers.mjs';
import { parseJob, saveJob, type Job } from './jobs.js';
const [root, id] = process.argv.slice(2);
if (!root || !/^\d{4}-\d{2}-\d{2}-hk-[a-f0-9-]+$/.test(id || '')) throw new Error('Invalid job');
const job: Job = JSON.parse(await fs.readFile(path.join(root, 'jobs', `${id}.json`), 'utf8'));
job.worker_pid = process.pid;
await saveJob(root, job);
const opts = parseJob({ rounds: job.rounds, providers: job.providers, excludeTypes: job.excludeTypes });
const repository = process.env.BROWSERARENA_REPOSITORY!;
const evidence = path.join(root, 'evidence', id);
let safeToUnlock = false;
try {
  const required = opts.providers.flatMap(provider => (REQUIRED_ENV as Record<string, string[]>)[provider]);
  if (required.some(key => !process.env[key])) {
    safeToUnlock = true;
    job.error = '缺少测试配置，未创建任何会话';
    throw new Error('Missing provider configuration');
  }
  try {
    await runCampaign(configuration({ rounds: opts.rounds, providers: opts.providers, concurrency: 2 }), evidence, repository,
      { excludeTypes: opts.excludeTypes, revision: process.env.BROWSERARENA_REVISION });
  } catch {
    job.error = '测试未正常结束；请检查私有执行日志和会话清理记录';
  }
  let summary;
  try { summary = JSON.parse(await fs.readFile(path.join(evidence, 'summary.json'), 'utf8')); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    // A missing summary can also mean storage failed after an ambiguous create.
    // Only an explicit fixture preflight failure proves no session was started.
    try {
      const preflight = JSON.parse(await fs.readFile(path.join(evidence, 'preflight-error.json'), 'utf8'));
      safeToUnlock = typeof preflight.error === 'string';
    } catch (failure) {
      if ((failure as NodeJS.ErrnoException).code !== 'ENOENT') throw failure;
    }
  }
  if (summary) {
    const raw = await fs.readFile(path.join(evidence, 'attempts.jsonl'), 'utf8').catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return ''; throw e; });
    const attempts = raw.split('\n').filter(Boolean).map(s => JSON.parse(s));
    safeToUnlock = !summary.halted && !attempts.some(r => r.halt_campaign || r.cleanup?.released !== true);
    const result = exportCampaign(id, summary, attempts);
    const directory = process.env.BROWSERARENA_RESULTS_DIR || path.join(root, 'results');
    await fs.mkdir(path.join(directory, 'captcha'), { recursive: true });
    const temp = path.join(directory, 'captcha', `${id}.tmp`);
    await fs.writeFile(temp, JSON.stringify(result, null, 2));
    await fs.rename(temp, path.join(directory, 'captcha', `${id}.json`));
    if (safeToUnlock) job.status = 'finished';
  }
} catch { job.error ??= '结果保存异常；请检查私有执行日志'; }
finally {
  if (job.status !== 'finished') job.status = safeToUnlock ? 'failed' : 'needs_review';
  job.finished_at = new Date().toISOString();
  await saveJob(root, job);
  if (safeToUnlock && await fs.readFile(path.join(root, 'active', 'job'), 'utf8') === id)
    await fs.rm(path.join(root, 'active'), { recursive: true });
}
