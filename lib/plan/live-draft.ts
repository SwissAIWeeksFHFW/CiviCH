// Co-authored-by: Claude Code <noreply@anthropic.com>
// The AI-drafted tier wired to the environment, for /api/plan: Apertus
// through callTool (mock mode replays fixtures/apertus/), our snapshots
// from packs/, and official pages from lib/sources (live, recorded or
// replayed). Logs counts only.
import "server-only";
import { callTool } from "@/lib/apertus";
import { loadPrompt } from "@/lib/apertus/prompts";
import { getServerEnv } from "@/lib/env";
import { knownSources } from "@/lib/retrieval/known-sources";
import { searchOfficialPages } from "@/lib/sources";
import type { DraftDeps } from "./draft-events";

/**
 * Recordings replay only if the request is byte-identical, so mock and
 * record runs use a fixed "today" (the day the sources were fetched).
 */
const DEMO_TODAY = "2026-12-04";

export function liveDraft(): DraftDeps {
  const env = getServerEnv();
  return {
    callTool,
    prompts: {
      planResearch: loadPrompt("planResearch"),
      checkCoverage: loadPrompt("checkCoverage"),
      draftPlan: loadPrompt("draftPlan"),
      checkEvidence: loadPrompt("checkEvidence"),
    },
    known: knownSources,
    searchWeb: (queries, options) => searchOfficialPages(queries, options),
    today:
      env.mock || env.record
        ? DEMO_TODAY
        : new Date().toISOString().slice(0, 10),
    log: (entry) => console.info(JSON.stringify(entry)),
  };
}
