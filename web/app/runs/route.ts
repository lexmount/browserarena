import path from 'node:path';
import { authorized, dataRoot, listJobs, parseJob, parseSuiteJob, startJob } from '../../../src/control/jobs';
import { FIXTURES, PROTOCOL_VERSION } from '../../../src/benchmarks/captcha/protocol.mjs';
const headers = { 'Cache-Control': 'no-store', 'Content-Type': 'text/html; charset=utf-8' };
function gate(request: Request) {
  if (!process.env.BROWSERARENA_ADMIN_PASSWORD) return new Response('任务入口未启用', { status: 404 });
  if (!authorized(request.headers.get('authorization'), process.env.BROWSERARENA_ADMIN_PASSWORD))
    return new Response('请使用管理员账号登录', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="BrowserArena runs", charset="UTF-8"', 'Cache-Control': 'no-store' } });
}
const escape = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
export async function GET(request: Request) {
  const blocked = gate(request); if (blocked) return blocked;
  const { jobs, locked } = await listJobs(dataRoot());
  const labels = { running: '运行中', finished: '已结束', failed: '启动或预检失败', needs_review: '需核查会话' };
  const rows = jobs.map(j => `<tr><td>${escape(j.started_at)}</td><td>${j.kind === 'suite' ? '完整比较 · ' + escape(j.releaseDate) : '验证码 · ' + j.rounds + ' 轮'}${j.status === 'finished' ? ` · <a href="${j.kind === 'suite' ? '/release' : '/captcha?campaign=' + encodeURIComponent(j.id)}">结果</a>` : ''}</td><td>${escape(j.providers.join(', '))}</td><td>${labels[j.status]}</td><td>${escape(j.error || '')}</td></tr>`).join('');
  const date = escape(process.env.BROWSERARENA_RELEASE_DATE || new Date().toISOString().slice(0, 10));
  const attempts = FIXTURES.length * 2;
  return new Response(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BrowserArena 测试任务</title><style>body{font:16px/1.8 system-ui,sans-serif;color:#243247;max-width:1050px;margin:40px auto;padding:0 20px}label{display:block;margin:16px 0}button,input,select{font:inherit;padding:7px}table{border-collapse:collapse;min-width:650px;width:100%;font-size:14px}td,th{padding:12px;text-align:left;border-bottom:1px solid #ddd}.scroll{overflow:auto}section{border:1px solid #ddd;border-radius:8px;padding:20px;margin:24px 0}a{color:#245c97}</style><h1>BrowserArena 测试任务</h1><p><a href="/">查看结果</a> · <a href="/release">版本与数据来源</a> · <a href="/runs">刷新任务进度</a></p><p>测试只在手动启动后运行，会消耗账号额度。结果保存在香港持久化目录；没有定时任务，也不会自动提交到 Git。页面刷新不会再次启动任务。</p><section><h2>完整比较版本</h2><p>重测 Lexmount Light 和 Normal。每种模式运行生命周期 100 次（并发 1 和 10 各一组）、吞吐 100 次，以及每个支持国家的代理测试 50 次。其他方法使用官方最新完整批次；验证码复用已完成结果，不重新解题。全部完成、会话释放且结果校验通过后，网站才一次性切换到新版本。</p><form method="post" action="/runs"><input type="hidden" name="kind" value="suite"><label>发布版本日期 <input type="date" name="releaseDate" required value="${date}"></label><p>已经发布的日期会保留。需要再测一版时，请选择新的版本日期。</p><button ${locked ? 'disabled' : ''}>启动完整测试</button></form></section><section><h2>单独重测验证码</h2><p>协议 v${PROTOCOL_VERSION}，每轮两种模式、${FIXTURES.length} 类验证码，共 ${attempts} 次测试。每次解题上限 180 秒，并发 2，不重试。本次完整比较不需要启动这里的任务。</p><form method="post" action="/runs"><input type="hidden" name="kind" value="captcha"><label>轮数 <select name="rounds"><option value="1">1 轮 · ${attempts} 次（冒烟）</option><option value="5" selected>5 轮 · ${attempts * 5} 次</option></select></label><button ${locked ? 'disabled' : ''}>启动验证码测试</button></form></section><p>${locked ? '已有任务运行或等待会话核查，暂不能重复启动。若实例曾重启，请先核对云端会话再解除运行锁。' : '当前没有运行中的任务。'}</p><div class="scroll"><table><thead><tr><th>开始时间（UTC）</th><th>任务</th><th>模式</th><th>状态</th><th>说明</th></tr></thead><tbody>${rows}</tbody></table></div></html>`, { headers });
}
export async function POST(request: Request) {
  const blocked = gate(request); if (blocked) return blocked;
  // The browser supplies Origin on form posts; reject cross-site starts even with cached Basic auth.
  if (request.headers.get('origin') !== (process.env.BROWSERARENA_PUBLIC_URL || new URL(request.url).origin)) return new Response('来源不匹配', { status: 403 });
  if (Number(request.headers.get('content-length')) > 2048) return new Response('请求过大', { status: 413 });
  try {
    const form = await request.formData();
    const kind = form.get('kind') || 'captcha';
    if (!['suite', 'captcha'].includes(String(kind))) throw new Error('任务类型无效');
    const allowed = kind === 'suite' ? ['kind', 'releaseDate'] : ['kind', 'rounds'];
    if ([...form.keys()].some(key => !allowed.includes(key) || form.getAll(key).length !== 1)) throw new Error('任务参数无效');
    const providers = ['lexmount-light', 'lexmount-normal'];
    const options = kind === 'suite' ? parseSuiteJob({ releaseDate: form.get('releaseDate'), providers })
      : parseJob({ rounds: Number(form.get('rounds')), providers, excludeTypes: [] });
    await startJob(dataRoot(), options, path.resolve(process.cwd(), '..'));
    return new Response(null, { status: 303, headers: { Location: '/runs', 'Cache-Control': 'no-store' } });
  } catch (error) { return new Response(error instanceof Error && /任务|参数|轮数|模式|类型|版本|日期/.test(error.message) ? error.message : '无法启动，请检查服务配置', { status: 409, headers: { 'Cache-Control': 'no-store' } }); }
}
