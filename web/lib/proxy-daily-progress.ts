import type { ProxyGetClientStats } from "./proxy-get";

/** Metadata for another suite must never supply this suite's target. */
export function proxyPlannedAttempts(provider: ProxyGetClientStats, metadata: unknown): number | undefined {
  if (provider.status !== "measured" || !metadata || typeof metadata !== "object") return undefined;
  const meta = metadata as Record<string, unknown>;
  const runId = provider.samples[0]?.run_id;
  if (meta.benchmark !== "proxy-get" || !runId || meta.run_id !== runId
    || !provider.samples.every(sample => sample.run_id === runId)
    || !Number.isSafeInteger(meta.runs) || (meta.runs as number) <= 0
    || !Array.isArray(meta.countries) || !meta.countries.includes(provider.country)) return undefined;
  return meta.runs as number;
}

// Older scheduled artifacts may lack metadata, but their documented target is 50.
export function proxyRunCountLabel(provider: ProxyGetClientStats): string {
  const count = provider.attempts.toLocaleString("en-US");
  if (provider.status === "measured" && Number.isSafeInteger(provider.plannedAttempts) && provider.plannedAttempts! > 0)
    return `${count}/${provider.plannedAttempts!.toLocaleString("en-US")}`;
  // Scheduled IDs keep the start date even if the suite finishes after midnight.
  const runId = provider.samples[0]?.run_id ?? "";
  const daily = /^daily-proxy-\d{4}-\d{2}-\d{2}$/.test(runId) && provider.samples.every(sample => sample.run_id === runId);
  return daily && provider.status === "measured" ? `${count}/50` : count;
}
