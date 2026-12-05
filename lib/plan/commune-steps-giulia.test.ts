// Co-authored-by: Claude Code <noreply@anthropic.com>
// Giulia's commune steps replay offline (#186): her Morges and Lausanne pages
// from fixtures/web/ and the generate_steps answers from fixtures/apertus/,
// through the same path as /api/plan. A changed prompt, page ranking, pack
// step or fact changes the request hash and fails here; record again with a
// CIVICH_RECORD=1 server and Giulia's /api/plan body (the e2e intake's).
// Synthetic persona only.
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createApertus } from "@/lib/apertus/call-tool";
import { generateCommuneSteps } from "@/lib/apertus/generate-steps";
import { loadPrompt } from "@/lib/apertus/prompts";
import { createReplayTransport, RECORDINGS_DIR } from "@/lib/apertus/recording";
import { loadPack } from "@/lib/engine";
import {
  type ConfirmedFact,
  type PlanEvent,
  PlanEventSchema,
} from "@/lib/schemas";
import { fetchCommuneSources } from "@/lib/sources/commune-sources";
import { replayFetchPage } from "@/lib/sources/recording";
import { communeSteps } from "./commune-steps";
import { startPlan } from "./plan-events";

/** What the browser sends after Giulia's intake in mock mode (e2e/plan.spec.ts). */
const facts: ConfirmedFact[] = [
  ["from_municipality", "Morges"],
  ["to_municipality", "Lausanne"],
  ["move_date", "2027-03-01"],
  ["permit", "B"],
  ["has_car", true],
  ["has_dog", true],
  ["permit_expires_soon", false],
  ["has_children", false],
].map(([id, value]) => ({
  id: id as string,
  value: value as string | boolean,
  source: "user",
  confirmed: true,
}));

describe("Giulia's commune steps, replayed", () => {
  it("reads both communes and keeps only checked steps", async () => {
    const apertus = createApertus({
      transport: createReplayTransport(
        path.join(process.cwd(), RECORDINGS_DIR),
      ),
      model: "mock",
    });
    const stream = await startPlan(
      { packId: "vd-moving", procedure: "vd-moving", facts },
      {
        loadPack: (id) => loadPack(id),
        communeSteps: (commune, role, ctx) =>
          communeSteps(commune, role, ctx, {
            getSources: (c, focus) =>
              fetchCommuneSources(
                c,
                { fetchPage: replayFetchPage(), now: () => new Date() },
                focus,
              ),
            generate: (args) =>
              generateCommuneSteps({
                ...args,
                callTool: apertus.callTool,
                prompt: loadPrompt("generateSteps"),
              }),
          }),
      },
    );
    const events: PlanEvent[] = [];
    for await (const e of stream) events.push(PlanEventSchema.parse(e));

    const communes = events.flatMap((e) =>
      e.type === "commune_steps" ? [e.commune] : [],
    );
    expect(communes.map((c) => [c.commune, c.role, c.status])).toEqual([
      ["Morges", "from", "ok"],
      ["Lausanne", "to", "ok"],
    ]);
    for (const c of communes) {
      expect(c.steps.length).toBeGreaterThan(0);
      const pageIds = new Set(c.pages.map((p) => p.id));
      for (const step of c.steps) {
        expect(step.role).toBe(c.role);
        for (const claim of [...step.evidence, ...step.documents]) {
          expect(pageIds.has(claim.source_id)).toBe(true);
        }
      }
    }
    // Leaving Morges: the departure, never its arrival deadline (#185).
    const [morges] = communes[0]?.steps ?? [];
    expect(morges?.title).toMatch(/departure/i);
    expect(morges?.deadline).toBeNull();
    // No figure escapes the quote check through the summary.
    for (const c of communes) {
      for (const step of c.steps) expect(step.summary).not.toMatch(/\d/);
    }
  });
});
