// Co-authored-by: Claude Code <noreply@anthropic.com>
// Fixed sampling settings and limits for every Apertus call (ARCHITECTURE.md
// section 7, docs/apertus-endpoint.md). They go into the run record as
// `model.settings`, so change them only with a new run-record version.
import "server-only";
import pkg from "@/package.json";

/**
 * Temperature 0 for reproducibility. The endpoint accepts `seed` but it has
 * no observable effect at temperature 0; we send it and record it anyway.
 */
export const MODEL_SETTINGS = {
  temperature: 0,
  seed: 42,
  maxTokens: 4096,
} as const;

/** Per-attempt timeouts: intake and ask are short, extract and explain long. */
export const TIMEOUTS_MS = { short: 20_000, long: 60_000 } as const;
export type TimeoutClass = keyof typeof TIMEOUTS_MS;

/** Transport retries on network errors, timeouts, 429 and 5xx (SDK backoff). */
export const TRANSPORT_RETRIES = 2;

/** The provider requires a User-Agent (docs/apertus-endpoint.md). */
export const USER_AGENT = `CiviCH/${pkg.version}`;
