// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import type { ToolCall } from "@/lib/apertus/call-tool";
import { ApertusError } from "@/lib/apertus/errors";
import type { CallTool } from "@/lib/apertus/explain-steps";
import { type CorpusPage, createPassageIndex } from "@/lib/retrieval/passages";
import { type PlanEvent, PlanEventSchema } from "@/lib/schemas";
import { type DraftDeps } from "./draft-events";
import { startPlan } from "./plan-events";

const prompt = (name: string) => ({
  file: name,
  text: `SYSTEM ${name}`,
  sha256: "0".repeat(64),
});

const knownPage: CorpusPage = {
  id: "vd-naturalisation-prestation",
  title: "Naturalisation ordinaire",
  url: "https://www.vd.ch/prestation/naturalisation",
  origin: "known",
  fetched: "2026-12-04",
  sha256: "1".repeat(64),
  text: "Conditions de la naturalisation ordinaire.\nVous devez détenir un permis C.\nLa demande est déposée auprès de la commune.",
};
const otherPage: CorpusPage = {
  ...knownPage,
  id: "lausanne-chiens",
  title: "Chiens",
  url: "https://www.lausanne.ch/chiens",
  text: "Enregistrement des chiens auprès de la commune.",
};
const webPage: CorpusPage = {
  id: "web-1",
  title: "Test de citoyenneté",
  url: "https://www.vd.ch/population/naturalisation/test",
  origin: "web",
  fetched: "2026-12-05T10:00:00.000Z",
  sha256: "2".repeat(64),
  text: "Le test de connaissances porte sur la Suisse et le canton.",
};

const answers = {
  plan_research: {
    subgoals: [
      { id: "check-conditions", label: "Check the conditions" },
      { id: "pass-test", label: "Pass the knowledge test" },
    ],
    queries: [
      { subgoal: "check-conditions", q: "conditions naturalisation permis" },
      { subgoal: "pass-test", q: "test connaissances" },
    ],
  },
  check_coverage: {
    gaps: [
      {
        subgoal: "pass-test",
        query: "test de connaissances naturalisation Vaud",
      },
    ],
  },
  check_evidence: { unrelated: [] },
  draft_plan: {
    reasoning_summary: "First check you can apply, then pass the test.",
    phases: [
      { id: "check", label: "Check" },
      { id: "apply", label: "Apply" },
    ],
    steps: [
      {
        id: "check-conditions",
        title: "Check the conditions",
        summary: "You need a C permit.",
        phase: "check",
        after: [],
        office: "Commune",
        how: null,
        deadline: null,
        fee: null,
        documents: [],
        evidence: [
          {
            source_id: "vd-naturalisation-prestation",
            quote: "Vous devez détenir un permis C.",
          },
        ],
      },
      {
        id: "pass-test",
        title: "Pass the test",
        summary: "Prepare for the knowledge test.",
        phase: "apply",
        after: ["check-conditions"],
        office: "Commune",
        how: "in_person",
        deadline: null,
        fee: null,
        documents: [],
        evidence: [
          {
            source_id: "web-1",
            quote: "Le test de connaissances porte sur la Suisse",
          },
        ],
      },
      {
        id: "ceremony",
        title: "Attend the ceremony",
        summary: "Your commune invites you.",
        phase: "apply",
        after: ["pass-test"],
        office: "Commune",
        how: null,
        deadline: null,
        fee: null,
        documents: [],
        evidence: [],
      },
    ],
  },
} as Record<string, unknown>;

function fakeTools(byName: Record<string, unknown>) {
  const calls: ToolCall<z.ZodType>[] = [];
  const callTool = vi.fn(async (req: ToolCall<z.ZodType>) => {
    calls.push(req);
    const value = byName[req.tool.name];
    if (value instanceof Error) throw value;
    if (value === undefined)
      throw new Error(`unexpected tool ${req.tool.name}`);
    const parsed = req.tool.schema.parse({
      thinking: "fake",
      ...(value as object),
    });
    const problem = req.check?.(parsed);
    if (problem) throw new Error(`check failed: ${problem}`);
    return {
      value: parsed,
      meta: {
        tool: req.tool.name,
        servedModel: "fake",
        systemFingerprint: null,
        attempts: 1,
        latencyMs: 0,
        usage: { promptTokens: 0, completionTokens: 0 },
      },
    };
  }) as unknown as CallTool;
  return { callTool, calls };
}

function draftDeps(over: Partial<DraftDeps> = {}, tools = fakeTools(answers)) {
  const searchWeb = vi.fn(async () => [webPage]);
  const deps: DraftDeps = {
    callTool: tools.callTool,
    prompts: {
      planResearch: prompt("research"),
      checkCoverage: prompt("coverage"),
      draftPlan: prompt("draft"),
      checkEvidence: prompt("evidence"),
    },
    known: async () => ({
      pages: [knownPage, otherPage],
      index: createPassageIndex([knownPage, otherPage]),
    }),
    searchWeb,
    today: "2026-12-04",
    ...over,
  };
  return { deps, tools, searchWeb };
}

async function collect(deps: DraftDeps): Promise<PlanEvent[]> {
  const events: PlanEvent[] = [];
  const stream = await startPlan(
    {
      packId: null,
      procedure: "Become a Swiss citizen in Vaud",
      facts: [{ id: "permit", value: "C", source: "user", confirmed: true }],
      locale: "en",
    },
    { loadPack: () => Promise.reject(new Error("no pack")), draft: deps },
  );
  for await (const e of stream) events.push(e);
  return events;
}

const byType = <T extends PlanEvent["type"]>(events: PlanEvent[], type: T) =>
  events.find((e): e is Extract<PlanEvent, { type: T }> => e.type === type);

describe("startPlan, AI-drafted tier", () => {
  it("researches, searches the web for gaps, then drafts", async () => {
    const { deps, tools, searchWeb } = draftDeps();
    const events = await collect(deps);
    expect(
      events.map((e) =>
        e.type === "research" ? `research:${e.stage}` : e.type,
      ),
    ).toEqual([
      "facts_locked",
      "pack_loaded",
      "research:known_sources",
      "research:web",
      "research:drafting",
      "draft_ready",
      "layout_ready",
    ]);
    for (const e of events) expect(PlanEventSchema.parse(e)).toEqual(e);
    expect(tools.calls.map((c) => c.tool.name)).toEqual([
      "plan_research",
      "check_coverage",
      "draft_plan",
      "check_evidence",
    ]);
    // Only the gap queries go to the web search, and pages we hold are excluded.
    expect(searchWeb).toHaveBeenCalledWith(
      ["test de connaissances naturalisation Vaud"],
      expect.objectContaining({ exclude: [knownPage.url, otherPage.url] }),
    );
    expect(byType(events, "pack_loaded")).toMatchObject({
      tier: "ai_drafted",
      pack: null,
      sourceCount: 2,
    });
  });

  it("drafts from the passages found, quotes checked", async () => {
    const { deps, tools } = draftDeps();
    const events = await collect(deps);
    const draftMessage = tools.calls[2]?.messages[1]?.content ?? "";
    // The matching snapshot and the web page are sent; the unrelated one is not.
    expect(draftMessage).toContain('<page id="vd-naturalisation-prestation"');
    expect(draftMessage).toContain('<page id="web-1"');
    expect(draftMessage).not.toContain("lausanne-chiens");

    const draft = byType(events, "draft_ready")?.draft;
    expect(draft).toMatchObject({
      task: "Become a Swiss citizen in Vaud",
      searchedWeb: true,
      reasoning_summary: "First check you can apply, then pass the test.",
    });
    expect(draft?.sources.map((s) => [s.id, s.origin])).toEqual([
      ["vd-naturalisation-prestation", "known"],
      ["web-1", "web"],
    ]);
    expect(draft?.steps.map((s) => [s.id, s.evidence.length])).toEqual([
      ["check-conditions", 1],
      ["pass-test", 1],
      // No page supports it: kept, shown as unverified.
      ["ceremony", 0],
    ]);
    const layout = byType(events, "layout_ready");
    expect(layout?.details).toBeNull();
    expect(layout?.layout.phases.map((p) => p.stepIds)).toEqual([
      ["check-conditions"],
      ["pass-test", "ceremony"],
    ]);
  });

  it("skips the web when the snapshots cover every subgoal", async () => {
    const { deps, searchWeb } = draftDeps(
      {},
      fakeTools({ ...answers, check_coverage: { gaps: [] } }),
    );
    const events = await collect({ ...deps, searchWeb });
    expect(searchWeb).not.toHaveBeenCalled();
    expect(events.some((e) => e.type === "research" && e.stage === "web")).toBe(
      false,
    );
  });

  it("drafts from the snapshots alone when the web search fails or is off", async () => {
    const failing = draftDeps({
      searchWeb: async () => {
        throw new Error("network");
      },
    });
    const draftOnly = fakeTools(answers);
    const noWeb = draftDeps({ searchWeb: undefined }, draftOnly);
    for (const { deps } of [failing, noWeb]) {
      const events = await collect(deps);
      expect(byType(events, "draft_ready")?.draft.searchedWeb).toBe(false);
    }
    expect(draftOnly.calls.map((c) => c.tool.name)).toEqual([
      "plan_research",
      "draft_plan",
      "check_evidence",
    ]);
  });

  it("searches each subgoal's first query when the coverage check fails", async () => {
    const { deps, searchWeb } = draftDeps(
      {},
      fakeTools({
        ...answers,
        check_coverage: new ApertusError("apertus_error"),
      }),
    );
    const events = await collect(deps);
    expect(searchWeb).toHaveBeenCalledWith(
      ["conditions naturalisation permis", "test connaissances"],
      expect.anything(),
    );
    expect(byType(events, "draft_ready")?.draft.searchedWeb).toBe(true);
  });

  it("keeps figures out of the reasoning summary, which is not quote-checked", async () => {
    const { deps } = draftDeps(
      {},
      fakeTools({
        ...answers,
        draft_plan: {
          ...(answers.draft_plan as object),
          reasoning_summary:
            "Declare within 3 days. Then apply for allowances with your employer.",
        },
      }),
    );
    const events = await collect(deps);
    expect(byType(events, "draft_ready")?.draft.reasoning_summary).toBe(
      "Then apply for allowances with your employer.",
    );
  });

  it("drops quotes that don't support their step, leaving it unverified", async () => {
    const { deps, tools } = draftDeps(
      {},
      fakeTools({
        ...answers,
        check_evidence: { unrelated: ["pass-test#0"] },
      }),
    );
    const events = await collect(deps);
    const steps = byType(events, "draft_ready")?.draft.steps ?? [];
    expect(
      steps.map((s) => [s.id, s.evidence.length, s.droppedClaims]),
    ).toEqual([
      ["check-conditions", 1, 0],
      ["pass-test", 0, 1],
      ["ceremony", 0, 0],
    ]);
    // The web page is no longer cited, so it is not listed.
    expect(
      byType(events, "draft_ready")?.draft.sources.map((s) => s.id),
    ).toEqual(["vd-naturalisation-prestation"]);
    // Only steps with verified quotes are judged.
    const judged = tools.calls[3]?.messages[1]?.content ?? "";
    expect(judged).toContain('<quote id="pass-test#0">');
    expect(judged).not.toContain('<step id="ceremony">');
  });

  it("cites the page a step was written from even when its quote didn't match", async () => {
    const steps = (answers.draft_plan as { steps: Record<string, unknown>[] })
      .steps;
    const { deps } = draftDeps(
      {},
      fakeTools({
        ...answers,
        draft_plan: {
          ...(answers.draft_plan as object),
          steps: steps.map((s) =>
            s.id === "pass-test"
              ? {
                  ...s,
                  // Paraphrased, so not in the page word for word.
                  evidence: [
                    { source_id: "web-1", quote: "Un test sur la Suisse." },
                  ],
                }
              : s,
          ),
        },
      }),
    );
    const events = await collect(deps);
    const draft = byType(events, "draft_ready")?.draft;
    const passTest = draft?.steps.find((s) => s.id === "pass-test");
    expect(passTest).toMatchObject({
      evidence: [],
      sources: ["web-1"],
      droppedClaims: 1,
    });
    // The page found online is listed for the board to link.
    expect(draft?.sources.map((s) => s.id)).toContain("web-1");
    expect(draft?.steps.find((s) => s.id === "ceremony")?.sources).toEqual([]);
  });

  it("keeps the verbatim quotes when the relevance check fails", async () => {
    const { deps } = draftDeps(
      {},
      fakeTools({
        ...answers,
        check_evidence: new ApertusError("apertus_error"),
      }),
    );
    const events = await collect(deps);
    expect(
      byType(events, "draft_ready")?.draft.steps.map((s) => s.evidence.length),
    ).toEqual([1, 1, 0]);
  });

  it("ends with an error event when Apertus fails", async () => {
    const { deps } = draftDeps(
      {},
      fakeTools({
        ...answers,
        draft_plan: new ApertusError("apertus_timeout"),
      }),
    );
    const events = await collect(deps);
    expect(events.at(-1)).toEqual({
      type: "error",
      code: "apertus_timeout",
      message: "Apertus did not answer in time.",
    });
    expect(byType(events, "draft_ready")).toBeUndefined();
  });
});
