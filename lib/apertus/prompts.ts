// Co-authored-by: Claude Code <noreply@anthropic.com>
// Versioned prompt files (AGENTS.md "Determinism & reproducibility"): never
// edit a released version, add a new file. The sha256 goes into the run
// record. The leading attribution comment is not sent to the model.
import "server-only";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

export const PROMPTS = {
  classifyRequest: "classify-request.v3.md",
  recordFact: "record-fact.v3.md",
  generateSteps: "generate-steps.v1.md",
  scopeTask: "scope-task.v1.md",
  planResearch: "plan-research.v1.md",
  checkCoverage: "check-coverage.v1.md",
  draftPlan: "draft-plan.v1.md",
  checkEvidence: "check-evidence.v1.md",
} as const;
export type PromptName = keyof typeof PROMPTS;

export type Prompt = { file: string; text: string; sha256: string };

const cache = new Map<PromptName, Prompt>();

export function loadPrompt(name: PromptName): Prompt {
  const cached = cache.get(name);
  if (cached) return cached;
  const file = PROMPTS[name];
  const raw = readFileSync(
    path.join(process.cwd(), "lib/apertus/prompts", file),
    "utf8",
  );
  const text = raw.replace(/^<!--[\s\S]*?-->\s*/, "").trim();
  const prompt = {
    file,
    text,
    sha256: createHash("sha256").update(raw).digest("hex"),
  };
  cache.set(name, prompt);
  return prompt;
}
