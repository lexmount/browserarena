import path from 'node:path';
import { authorized, dataRoot, listJobs, parseJob, startJob } from '../../../src/control/jobs';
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
  const rows = jobs.map(j => `<tr><td>${escape(j.started_at)}</td><td>${j.rounds}</td><td>${escape(j.providers.join(', '))}</td><td>${labels[j.status]}</td><td>${escape(j.error || '')}</td></tr>`).join('');
  return new Response(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BrowserArena 测试任务</title><style>body{font:16px/1.8 system-ui,sans-serif;color:#243247;max-width:1050px;margin:40px auto;padding:0 20px}label{display:block;margin:16px 0}button,input,select{font:inherit;padding:7px}table{border-collapse:collapse;min-width:650px;width:100%;font-size:14px}td,th{padding:12px;text-align:left;border-bottom:1px solid #ddd}.scroll{overflow:auto}a{color:#245c97}</style><h1>验证码测试任务</h1><p><a href="/captcha">查看测试结果</a> · <a href="/runs">刷新任务进度</a></p><p>使用 Lexmount 自动解题。每轮包含两种模式、六类验证码，共 12 次测试；不计入已损坏的 hCaptcha 测试页。每次解题上限 180 秒，并发 2，不重试。运行会消耗账号额度。</p><p>测试结果保存在香港的持久化目录，网站约一分钟内更新。不会自动提交到 Git，也没有定时任务。</p><form method="post" action="/runs"><label>轮数 <select name="rounds"><option value="1">1 轮 · 12 次（冒烟）</option><option value="5" selected>5 轮 · 60 次（正式比较）</option></select></label><button ${locked ? 'disabled' : ''}>启动测试</button></form><p>${locked ? '已有任务运行或等待会话核查，暂不能重复启动。若实例曾重启，请先核对云端会话再解除运行锁。' : '当前没有运行中的任务。'}</p><div class="scroll"><table><thead><tr><th>开始时间（UTC）</th><th>轮数</th><th>模式</th><th>状态</th><th>说明</th></tr></thead><tbody>${rows}</tbody></table></div></html>`, { headers });
}
export async function POST(request: Request) {
  const blocked = gate(request); if (blocked) return blocked;
  // The browser supplies Origin on form posts; reject cross-site starts even with cached Basic auth.
  if (request.headers.get('origin') !== (process.env.BROWSERARENA_PUBLIC_URL || new URL(request.url).origin)) return new Response('来源不匹配', { status: 403 });
  if (Number(request.headers.get('content-length')) > 2048) return new Response('请求过大', { status: 413 });
  try {
    const form = await request.formData();
    const options = parseJob({ rounds: Number(form.get('rounds')), providers: ['lexmount-light', 'lexmount-normal'], excludeTypes: ['hcaptcha'] });
    await startJob(dataRoot(), options, path.resolve(process.cwd(), '..'));
    return new Response(null, { status: 303, headers: { Location: '/runs', 'Cache-Control': 'no-store' } });
  } catch (error) { return new Response(error instanceof Error && /任务|参数|轮数|模式|类型|版本/.test(error.message) ? error.message : '无法启动，请检查服务配置', { status: 409, headers: { 'Cache-Control': 'no-store' } }); }
}
