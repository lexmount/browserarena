import Link from 'next/link';
import { Suspense } from 'react';
import { connection } from 'next/server';
import { comparisonRelease } from '@/lib/comparison-release';
import { BenchmarkShell } from '@/components/benchmarks/benchmark-shell';
async function Release() {
  await connection();
  const release = comparisonRelease();
  if (!release) return <BenchmarkShell benchmark="all"><h1>No comparison release published</h1></BenchmarkShell>;
  const origin = { official: 'Official published results', measured: 'New measurement', reused: 'Reused measurement' };
  return <BenchmarkShell benchmark="all"><section className="min-w-0 space-y-5">
    <h1 className="text-2xl font-semibold">Comparison release · {release.date}</h1>
    <p className="max-w-prose text-sm text-muted-foreground">A release date groups the results shown on this site. It is not the date every provider was tested. Each source retains its original runner location and measurement dates. Network latency, runner resources and region differences affect timing comparisons.</p>
    {release.runner && <p className="text-sm">Original benchmark runner: {release.runner.label} · Node {release.runner.node_version}{release.runner.cpu_limit_cores !== undefined && ` · ${release.runner.cpu_limit_cores} CPU cores`}{release.runner.memory_limit_bytes !== undefined && ` · ${Math.round(release.runner.memory_limit_bytes / 1024 ** 2)} MiB memory limit`}</p>}
    <p className="max-w-prose text-sm text-muted-foreground">Lifecycle: 100 measured sessions per tested concurrency level. Throughput: 100 measured sessions at concurrency 1, ten actions per session against Python 3.12 documentation. Proxy: 50 fresh sessions per supported country, with unsupported countries shown explicitly. Warm-ups are excluded from scores. CAPTCHA comparisons use the types shared by the selected campaigns. Weekly Bot Detection scores are imported unchanged from upstream; its runner is not included in this repository.</p>
    {release.coverage_notes && <ul className="list-disc pl-5 text-sm">{Object.entries(release.coverage_notes).filter(([key]) => key !== 'all').map(([key, note]) => <li key={key}>{note}</li>)}</ul>}
    <p className="text-sm">Official source: <a className="underline" href={`https://github.com/nottelabs/browserarena/tree/${release.reference_revision}`}>{release.reference_revision.slice(0, 8)}</a>{' · '}Measurement source: <a className="underline" href={`https://github.com/lexmount/browserarena/tree/${release.measurement_revision}`}>{release.measurement_revision.slice(0, 8)}</a>{' · '}<a className="underline" href="/api/release">Download source manifest and artifact hashes</a></p>
    <div className="overflow-x-auto rounded-md border"><table className="w-full text-left text-sm"><thead><tr>{['Benchmark', 'Method', 'Source', 'Source date', 'Started / finished (UTC)'].map(label => <th key={label} className="p-3">{label}</th>)}</tr></thead><tbody>{release.sources.map((row, index) => <tr key={index} className="border-t"><td className="p-3">{row.benchmark}</td><td className="p-3">{row.provider}</td><td className="p-3">{origin[row.origin]}</td><td className="p-3 whitespace-nowrap">{row.source_date}</td><td className="p-3 text-xs">{row.started_at || row.source_date}<br />{row.finished_at || 'See original aggregate'}</td></tr>)}</tbody></table></div>
    <p className="text-sm"><Link className="underline" href="/">Lifecycle</Link>{' · '}<Link className="underline" href="/throughput">Throughput</Link>{' · '}<Link className="underline" href="/proxies">Proxy</Link>{' · '}<Link className="underline" href="/captcha">CAPTCHA</Link>{' · '}<Link className="underline" href="/stealth">Bot Detection</Link></p>
  </section></BenchmarkShell>;
}
export default function Page() { return <Suspense fallback={<p>Loading release sources…</p>}><Release /></Suspense>; }
