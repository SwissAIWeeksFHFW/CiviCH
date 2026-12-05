// Co-authored-by: Claude Code <noreply@anthropic.com>
// communeSteps wired to the environment, for /api/plan: commune pages from
// lib/sources (live, recorded or replayed) and Apertus through callTool
// (mock mode replays fixtures/apertus/). Logs counts only.
import "server-only";
import { callTool } from "@/lib/apertus";
import { generateCommuneSteps } from "@/lib/apertus/generate-steps";
import { loadPrompt } from "@/lib/apertus/prompts";
import type { CommuneSteps } from "@/lib/schemas";
import { getCommuneSources } from "@/lib/sources";
import { communeSteps, type CommuneStepsContext } from "./commune-steps";

export function liveCommuneSteps(
  commune: string,
  role: "from" | "to",
  ctx: CommuneStepsContext,
): Promise<CommuneSteps> {
  return communeSteps(commune, role, ctx, {
    getSources: (c, focus) => getCommuneSources(c, focus),
    generate: (args) =>
      generateCommuneSteps({
        ...args,
        callTool,
        prompt: loadPrompt("generateSteps"),
        log: (entry) => console.info(JSON.stringify(entry)),
      }),
  });
}
