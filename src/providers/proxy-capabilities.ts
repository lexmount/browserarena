import type { ProviderName, ProxyCountry } from '../types.js';
import { PROXY_COUNTRIES } from '../benchmarks/proxy-get/schema.js';

// Shared by adapters and publication checks. Reading capabilities needs no SDK
// clients, credentials or network access; undefined means not verified here.
export const PROXY_COUNTRIES_BY_PROVIDER = {
  STEEL: PROXY_COUNTRIES, BROWSERBASE: PROXY_COUNTRIES,
  ANCHORBROWSER: PROXY_COUNTRIES, HYPERBROWSER: PROXY_COUNTRIES,
  KERNEL: PROXY_COUNTRIES, KERNEL_HEADFUL: PROXY_COUNTRIES,
  NOTTE: PROXY_COUNTRIES, NOTTE_STAGING: PROXY_COUNTRIES,
  BROWSER_USE: PROXY_COUNTRIES, BROWSERLESS: PROXY_COUNTRIES,
  SOLARI: PROXY_COUNTRIES,
  STRING: PROXY_COUNTRIES,
  TILION: ['US'], LEXMOUNT_LIGHT: ['US'], LEXMOUNT_NORMAL: ['US'],
  LIGHTPANDA: undefined, TINYFISH: undefined, CLOUDFLARE: undefined,
  AWS_AGENTCORE: undefined, SPECSTREAM: undefined,
} as const satisfies Record<ProviderName, readonly ProxyCountry[] | undefined>;

export function declaredProxyCountries(provider: string): readonly ProxyCountry[] {
  const name = provider.toUpperCase().replace(/-/g, '_');
  if (!Object.hasOwn(PROXY_COUNTRIES_BY_PROVIDER, name)) throw new Error(`Unknown provider: ${provider}`);
  return PROXY_COUNTRIES_BY_PROVIDER[name as ProviderName] || [];
}
