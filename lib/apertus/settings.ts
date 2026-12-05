// Co-authored-by: Claude Code <noreply@anthropic.com>
// Fixed sampling settings and limits for every Apertus call (ARCHITECTURE.md
// section 7, docs/apertus-endpoint.md). They go into the run record as
// `model.settings`, so change them only with a new run-record version.
import "server-only";
import pkg from "@/package.json";

/**
 * Temperature 0 for reproducibility. The endpoint accepts `seed` but it has
 * no observable effect at temperature 0; we send it and record it anyway.
 * Run record (#79): don't present the seed as what makes output repeatable;
 * that is temperature 0 plus the served `system_fingerprint`.
 */
export const MODEL_SETTINGS = {
  temperature: 0,
  seed: 42,
  maxTokens: 4096,
  /**
   * One tool per call, left to the model ("auto") instead of forced: since
   * 2026-12-05 the endpoint answers forced calls with arguments that are not
   * JSON (#159). callTool still repairs a reply without the tool call once.
   */
  toolChoice: "auto",
} as const;

/** Per-attempt timeouts: intake and ask are short, extract and explain long. */
export const TIMEOUTS_MS = { short: 20_000, long: 60_000 } as const;
export type TimeoutClass = keyof typeof TIMEOUTS_MS;

/**
 * Deadline for a whole callTool (repair and transport retries included), as a
 * multiple of its per-attempt timeout: 30 s short, 90 s long.
 */
export const DEADLINE_FACTOR = 1.5;

/** Transport retries on network errors, 429 and 5xx; never on timeouts. */
export const TRANSPORT_RETRIES = 2;

/** The provider requires a User-Agent (docs/apertus-endpoint.md). */
export const USER_AGENT = `CiviCH/${pkg.version}`;
