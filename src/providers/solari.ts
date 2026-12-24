import { randomUUID } from "node:crypto";
import { SessionCreationError, type ProviderClient, type SessionOptions } from "../types.js";
import { requireEnv } from "../utils/env.js";
import { PROXY_COUNTRIES_BY_PROVIDER } from "./proxy-capabilities.js";

const endpoint = "https://api.getsolari.com/sessions";

async function request(path: string, method: string, body?: object) {
  const response = await fetch(endpoint + path, {
    method, redirect: "error", signal: AbortSignal.timeout(60_000),
    headers: { Authorization: `Bearer ${requireEnv("SOLARI_API_KEY")}`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  if (!response.ok && !(method === "DELETE" && response.status === 404)) {
    const { code } = await response.json().catch(() => ({}));
    const reason = ["FeatureRequiresPlan", "ConcurrencyLimitExceeded", "PlanLimitExceeded"].includes(code) ? code : "";
    throw new Error(`Solari ${method} HTTP ${response.status} ${reason}`.trim());
  }
  return response;
}

export class SolariProvider implements ProviderClient {
  // Solari session ids can carry credentials. Only local aliases enter logs and results.
  private readonly sessions = new Map<string, string>();
  readonly name = "SOLARI";
  readonly proxyCountries = PROXY_COUNTRIES_BY_PROVIDER.SOLARI;
  readonly recordingUnsupportedReason = "Solari replay export is not integrated";

  computeCost(seconds: number) {
    return Math.round(seconds / 3600 * 0.15 * 1e8) / 1e8;
  }

  async create(options: SessionOptions = {}) {
    const country = options.proxyCountry?.toLowerCase();
    const body = country ? { stealth: true, proxy: { country, tier: "residential" } } : {};
    const { sessionId: id, cdpEndpoint: cdpUrl } = await (await request("", "POST", body)).json();
    if (typeof id !== "string" || !id) throw new Error("Missing Solari session id");
    const alias = randomUUID();
    this.sessions.set(alias, id);
    if (typeof cdpUrl !== "string" || !URL.canParse(cdpUrl) || new URL(cdpUrl).protocol !== "wss:") {
      const start = performance.now();
      let cleanup = null;
      try { await this.release(alias); } catch { cleanup = "Solari release failed"; }
      throw new SessionCreationError("Invalid Solari CDP endpoint", alias, cleanup, performance.now() - start);
    }
    return { id: alias, cdpUrl, configuration: { stealth: !!country, proxy: country || "off" } };
  }

  async release(id: string) {
    const session = this.sessions.get(id);
    if (!session) throw new Error("Unknown Solari session");
    await request("/" + encodeURIComponent(session), "DELETE");
    this.sessions.delete(id);
  }
}
