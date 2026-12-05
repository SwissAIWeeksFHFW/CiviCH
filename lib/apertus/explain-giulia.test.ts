// Co-authored-by: Claude Code <noreply@anthropic.com>
// Giulia's card text (#73). Two modes:
// - APERTUS_LIVE=1 and CIVICH_RECORD=1 (manual live-apertus CI job): calls
//   live Apertus for every card of the Giulia fixture and saves each response
//   to fixtures/apertus/ for mock mode.
// - Otherwise, once explain_steps responses are saved: checks they still
//   replay with no network. A changed prompt, pack or fact changes the hash
//   and fails here; save them again (fixtures/apertus/README.md).
// Synthetic persona only. Prints step ids and counts, never fact values.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import giulia from "@/fixtures/giulia-plan.json";
import { evaluate } from "@/lib/engine/evaluate";
import { loadPack } from "@/lib/engine/load-pack";
import { ConfirmedFactSchema } from "@/lib/schemas";
import { createApertus } from "./call-tool";
import {
  EXPLAIN_STEPS_TOOL,
  explainSteps,
  loadExplainPrompt,
} from "./explain-steps";
import {
  createReplayTransport,
  RECORDINGS_DIR,
  withRecorder,
} from "./recording";
import { createOpenAiTransport } from "./transport";

const dir = path.join(process.cwd(), RECORDINGS_DIR);
const save =
  process.env.APERTUS_LIVE === "1" && process.env.CIVICH_RECORD === "1";

/** True when at least one saved response is an explain_steps call. */
function hasSavedExplain(): boolean {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .some((f) =>
      new RegExp(`"name":\\s*"${EXPLAIN_STEPS_TOOL.name}"`).test(
        readFileSync(path.join(dir, f), "utf8"),
      ),
    );
}

const LiveEnvSchema = z.object({
  APERTUS_BASE_URL: z.url({ error: "APERTUS_BASE_URL missing or not a URL" }),
  APERTUS_API_KEY: z.string({ error: "APERTUS_API_KEY missing" }).min(1),
  APERTUS_MODEL: z.string({ error: "APERTUS_MODEL missing" }).min(1),
});

function client() {
  if (!save) {
    return createApertus({
      transport: createReplayTransport(dir),
      model: "mock",
    });
  }
  const parsed = LiveEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((i) => i.message).join("; "));
  }
  const env = parsed.data;
  return createApertus({
    transport: withRecorder(
      createOpenAiTransport({
        baseUrl: env.APERTUS_BASE_URL,
        apiKey: env.APERTUS_API_KEY,
      }),
      dir,
    ),
    model: env.APERTUS_MODEL,
  });
}

describe.skipIf(!save && !hasSavedExplain())("Giulia's card text", () => {
  it("explains every included and undecidable step", async () => {
    const loaded = await loadPack("vd-moving");
    const facts = giulia.manifest.facts.map((f) =>
      ConfirmedFactSchema.parse(f),
    );
    const evaluation = evaluate(loaded.pack, facts);
    const apertus = client();

    const result = await explainSteps({
      callTool: (req) => apertus.callTool(req),
      cardKey: "giulia-explain-test-key-0123456789abcdef",
      model: process.env.APERTUS_MODEL ?? "mock",
      prompt: loadExplainPrompt(),
      loaded,
      evaluation,
      facts,
      log: (entry) => console.log(JSON.stringify(entry)),
    });

    const expected = evaluation.decisions
      .filter((d) => d.status !== "excluded")
      .map((d) => d.stepId);
    expect(result.cards.map((c) => c.stepId)).toEqual(expected);
  }, 600_000);
});
