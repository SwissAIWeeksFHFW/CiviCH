// Co-authored-by: Claude Code <noreply@anthropic.com>
// Illustrative justification and run manifest for schema tests only. Quotes,
// hashes and model settings are placeholders, not real source content.
import type { Justification } from "../justification";
import type { RunManifest } from "../run-manifest";

const sha = (c: string) => c.repeat(64);

export const justificationExample = {
  step_id: "register_dog",
  facts_used: [
    { id: "has_dog", value: true, source: "user", confirmed: true },
    { id: "move_date", value: "2027-03-01", source: "user", confirmed: true },
  ],
  rule: {
    id: "register_dog.applies_if",
    expr: '{"==":[{"var":"has_dog"},true]}',
    result: true,
  },
  evidence: [
    {
      source_id: "example_arrival",
      quote: "Example quote copied verbatim from the snapshot.",
      fetched: "2026-12-04",
      sha256: sha("0"),
    },
  ],
  conclusion:
    "You are moving with a dog, so you register it with your new commune.",
  conclusion_by: "apertus",
  quotes_verified: true,
} satisfies Justification;

export const runManifestExample = {
  runId: "run-0001",
  createdAt: "2026-12-04T15:00:00.000Z",
  app: { version: "0.1.0", commit: "0a40e86" },
  tier: "rule_checked",
  model: {
    id: "swiss-ai/Apertus-v1.5-70B",
    provider: "example-provider",
    weights: { repo: "swiss-ai/Apertus-v1.5-70B" },
    settings: { temperature: 0, maxTokens: 2048 },
  },
  prompts: [{ id: "explain", version: "v1", sha256: sha("1") }],
  pack: { id: "vd-moving", version: "0.1.0", sha256: sha("2") },
  sources: [{ id: "example_arrival", fetched: "2026-12-04", sha256: sha("0") }],
  facts: justificationExample.facts_used,
  factsHash: sha("3"),
  outputs: {
    structureHash: sha("4"),
    cardHashes: { register_dog: sha("5") },
    cachedCards: [],
  },
} satisfies RunManifest;
