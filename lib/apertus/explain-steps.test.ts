// Co-authored-by: Claude Code <noreply@anthropic.com>
import { createHmac } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import giulia from "@/fixtures/giulia-plan.json";
import { evaluate } from "@/lib/engine/evaluate";
import { loadPack } from "@/lib/engine/load-pack";
import { canonicalJson } from "@/lib/run-record/canonical";
import {
  type ConfirmedFact,
  ConfirmedFactSchema,
  type Evaluation,
  type LoadedPack,
  PlanEventSchema,
} from "@/lib/schemas";
import { type ApertusLogEntry, createApertus } from "./call-tool";
import { ApertusError } from "./errors";
import {
  buildExplainInput,
  cardCacheKey,
  EXPLAIN_CONCURRENCY,
  type ExplainLogEntry,
  type ExplainStepsArgs,
  explainSteps,
  loadExplainPrompt,
  signCard,
} from "./explain-steps";
import type { ChatRequest, ChatResponse, ChatTransport } from "./transport";

const MODEL = "swiss-ai/apertus-v1.5-70b";
const CARD_KEY = "test-card-key-0123456789abcdef0123456789";

let loaded: LoadedPack;
let facts: ConfirmedFact[];
let evaluation: Evaluation;

beforeAll(async () => {
  loaded = await loadPack("vd-moving");
  facts = giulia.manifest.facts.map((f) => ConfirmedFactSchema.parse(f));
  evaluation = evaluate(loaded.pack, facts);
});

type StepText = {
  stepId: string;
  summary: string;
  conclusion: string;
  evidence: { source_id: string; quote: string }[];
  tips: { source_id: string; quote: string; text: string }[];
};

function toolResponse(args: unknown): ChatResponse {
  return {
    model: MODEL,
    system_fingerprint: "vllm-test",
    choices: [
      {
        finish_reason: "tool_calls",
        message: {
          content: null,
          tool_calls: [
            {
              id: "call_1",
              type: "function",
              function: {
                name: "explain_steps",
                arguments: JSON.stringify(args),
              },
            },
          ],
        },
      },
    ],
    usage: { prompt_tokens: 100, completion_tokens: 10 },
  };
}

function userContent(request: ChatRequest): string {
  const content = request.messages[1]?.content;
  if (typeof content !== "string") throw new Error("no user message");
  return content;
}

/** The JSON inside `<tag>…</tag>` of the user message. */
function block(request: ChatRequest, tag: string): unknown {
  const match = new RegExp(`<${tag}>\\n([\\s\\S]*?)\\n</${tag}>`).exec(
    userContent(request),
  );
  if (!match?.[1]) throw new Error(`no <${tag}> block`);
  return JSON.parse(match[1]);
}

function requestedStepId(request: ChatRequest): string {
  return (block(request, "step") as { stepId: string }).stepId;
}

/** A verbatim quote: the first non-empty line of the step's first snapshot. */
function validText(stepId: string): StepText {
  const step = loaded.pack.steps.find((s) => s.id === stepId)!;
  const sourceId = step.sources[0]!;
  const quote = loaded.snapshots[sourceId]!.split("\n")
    .map((l) => l.trim())
    .find((l) => l.length > 0)!;
  return {
    stepId,
    summary: `Do ${stepId}.`,
    conclusion: `This applies because of your facts.`,
    evidence: [{ source_id: sourceId, quote }],
    tips: [{ source_id: sourceId, quote, text: "A sourced tip." }],
  };
}

/** A transport that answers each request with `answer(stepId)`. */
function fakeTransport(
  answer: (stepId: string, attempt: number) => unknown = (id) => ({
    steps: [validText(id)],
  }),
) {
  const requests: ChatRequest[] = [];
  const attempts = new Map<string, number>();
  let inFlight = 0;
  let maxInFlight = 0;
  const transport: ChatTransport = async (request) => {
    requests.push(structuredClone(request));
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, 1));
    inFlight -= 1;
    const stepId = requestedStepId(request);
    const n = (attempts.get(stepId) ?? 0) + 1;
    attempts.set(stepId, n);
    return toolResponse(answer(stepId, n));
  };
  return { transport, requests, maxInFlight: () => maxInFlight };
}

function setup(transport: ChatTransport) {
  const toolLogs: ApertusLogEntry[] = [];
  const logs: ExplainLogEntry[] = [];
  const { callTool } = createApertus({
    transport,
    model: MODEL,
    log: (e) => toolLogs.push(e),
  });
  const args: ExplainStepsArgs = {
    callTool,
    cardKey: CARD_KEY,
    model: MODEL,
    prompt: loadExplainPrompt(),
    loaded,
    evaluation,
    facts,
    log: (e) => logs.push(e),
  };
  return { args, logs, toolLogs };
}

describe("explainSteps", () => {
  it("writes one card per included or undecidable step, in evaluation order", async () => {
    const fake = fakeTransport();
    const { args } = setup(fake.transport);
    const result = await explainSteps(args);

    const expected = evaluation.decisions
      .filter((d) => d.status !== "excluded")
      .map((d) => d.stepId);
    expect(expected).toContain("renew_permit");
    expect(expected).not.toContain("enrol_school");
    expect(result.cards.map((c) => c.stepId)).toEqual(expected);
    expect(fake.requests).toHaveLength(expected.length);
    expect(result.flags).toEqual({});

    for (const event of result.events) {
      expect(PlanEventSchema.parse(event)).toEqual(event);
      expect(event.cached).toBe(false);
    }
    for (const card of result.cards) {
      expect(card.why.quotes_verified).toBe(true);
      expect(card.why.conclusion_by).toBe("apertus");
      expect(card.flags.droppedClaims).toBe(0);
      expect(card.why.evidence).toHaveLength(1);
      const source = loaded.pack.sources.find(
        (s) => s.id === card.why.evidence[0]!.source_id,
      )!;
      expect(card.why.evidence[0]).toMatchObject({
        fetched: source.fetched,
        sha256: source.sha256,
      });
    }
  });

  it("matches the engine's justification for the step", async () => {
    const { args } = setup(fakeTransport().transport);
    const { cards } = await explainSteps(args);
    const forward = cards.find((c) => c.stepId === "forward_mail")!;
    expect(forward.why.step_id).toBe("forward_mail");
    expect(forward.why.rule?.result).toBe(true);
    expect(forward.why.missing).toBeUndefined();

    const permit = cards.find((c) => c.stepId === "renew_permit")!;
    expect(permit.why.rule?.result).toBeNull();
    expect(permit.why.missing?.length).toBeGreaterThan(0);
  });

  it("sends temperature 0 with the seed and at most EXPLAIN_CONCURRENCY calls at once", async () => {
    const fake = fakeTransport();
    const { args } = setup(fake.transport);
    await explainSteps(args);
    for (const request of fake.requests) {
      expect(request.temperature).toBe(0);
      expect(request.seed).toBe(42);
    }
    expect(fake.maxInFlight()).toBeLessThanOrEqual(EXPLAIN_CONCURRENCY);
    expect(fake.maxInFlight()).toBeGreaterThan(1);
  });

  it("sends only the step's own facts, sources and snapshots", async () => {
    const fake = fakeTransport();
    const { args } = setup(fake.transport);
    await explainSteps(args);

    const request = fake.requests.find(
      (r) => requestedStepId(r) === "forward_mail",
    )!;
    const step = loaded.pack.steps.find((s) => s.id === "forward_mail")!;
    const input = buildExplainInput(
      loaded.pack,
      evaluation.decisions.find((d) => d.stepId === "forward_mail")!,
      facts,
    );
    expect(block(request, "facts")).toEqual(input.facts);
    expect(input.facts.length).toBeLessThan(facts.length);

    const pack = block(request, "pack") as { sources: { id: string }[] };
    expect(pack.sources.map((s) => s.id)).toEqual(
      loaded.pack.sources
        .filter((s) => step.sources.includes(s.id))
        .map((s) => s.id),
    );
    const cited = [
      ...userContent(request).matchAll(/<source id="([^"]+)">/g),
    ].map((m) => m[1]);
    expect(cited.sort()).toEqual([...step.sources].sort());
  });

  it("retries once when Apertus changes the steps, then fails", async () => {
    const fake = fakeTransport((id) => ({
      steps: [validText(id), validText("enrol_school")],
    }));
    const { args } = setup(fake.transport);
    const error = await explainSteps(args).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApertusError);
    expect((error as ApertusError).code).toBe("model_output_invalid");
  });

  it("accepts the repaired answer after a wrong step id", async () => {
    const fake = fakeTransport((id, attempt) => ({
      steps: [validText(attempt === 1 ? "enrol_school" : id)],
    }));
    const { args } = setup(fake.transport);
    const { cards } = await explainSteps(args);
    const repair = fake.requests.find(
      (r) => r.messages.length > 2 && requestedStepId(r) === cards[0]!.stepId,
    )!;
    expect(JSON.stringify(repair.messages)).toContain(
      `steps must contain exactly these step ids`,
    );
  });

  it("drops forged quotes and quotes from sources the step does not cite", async () => {
    const other = loaded.pack.sources.find(
      (s) =>
        !loaded.pack.steps
          .find((st) => st.id === "forward_mail")!
          .sources.includes(s.id),
    )!;
    const otherQuote = loaded.snapshots[other.id]!.split("\n")
      .map((l) => l.trim())
      .find((l) => l.length > 0)!;
    const fake = fakeTransport((id) => {
      const text = validText(id);
      if (id !== "forward_mail") return { steps: [text] };
      return {
        steps: [
          {
            ...text,
            evidence: [
              ...text.evidence,
              {
                source_id: text.evidence[0]!.source_id,
                quote: "Pas dans la source.",
              },
              { source_id: other.id, quote: otherQuote },
            ],
          },
        ],
      };
    });
    const { args, logs } = setup(fake.transport);
    const { cards, flags } = await explainSteps(args);

    const card = cards.find((c) => c.stepId === "forward_mail")!;
    expect(card.why.evidence).toHaveLength(1);
    expect(card.why.quotes_verified).toBe(false);
    expect(card.flags.droppedClaims).toBe(2);
    expect(flags.forward_mail?.dropped.map((d) => d.reason)).toEqual([
      "quote_not_found",
      "unknown_source",
    ]);
    expect(Object.keys(flags)).toEqual(["forward_mail"]);
    expect(logs.find((l) => l.stepId === "forward_mail")?.droppedClaims).toBe(
      2,
    );
  });

  it("signs each card with HMAC-SHA256 over the card without its mac", async () => {
    const { args } = setup(fakeTransport().transport);
    const { cards } = await explainSteps(args);
    for (const { mac, ...unsigned } of cards) {
      const expected = createHmac("sha256", CARD_KEY)
        .update(canonicalJson(unsigned))
        .digest("hex");
      expect(mac).toBe(expected);
      expect(signCard(unsigned, CARD_KEY)).toBe(mac);
      expect(signCard(unsigned, `${CARD_KEY}x`)).not.toBe(mac);
    }
  });

  it("logs ids and counts only, never fact values", async () => {
    const { args, logs, toolLogs } = setup(fakeTransport().transport);
    await explainSteps(args);
    expect(logs.length).toBeGreaterThan(0);
    const logged = JSON.stringify([logs, toolLogs]);
    for (const fact of facts) {
      if (typeof fact.value === "string" && fact.value.length > 2) {
        expect(logged).not.toContain(fact.value);
      }
    }
  });
});

describe("cardCacheKey", () => {
  const base = () => ({
    input: buildExplainInput(
      loaded.pack,
      evaluation.decisions.find((d) => d.stepId === "register_dog")!,
      facts,
    ),
    packHash: loaded.packHash,
    promptHash: "a".repeat(64),
    model: MODEL,
  });

  it("is deterministic", () => {
    expect(cardCacheKey(base())).toBe(cardCacheKey(base()));
    expect(cardCacheKey(base())).toMatch(/^[0-9a-f]{64}$/);
  });

  it("changes with the prompt, the facts, the locale and the model", () => {
    const key = cardCacheKey(base());
    expect(cardCacheKey({ ...base(), promptHash: "b".repeat(64) })).not.toBe(
      key,
    );
    expect(cardCacheKey({ ...base(), model: "other" })).not.toBe(key);
    const b = base();
    expect(b.input.facts.length).toBeGreaterThan(0);
    expect(
      cardCacheKey({ ...b, input: { ...b.input, locale: "fr" } }),
    ).not.toBe(key);
    expect(
      cardCacheKey({
        ...b,
        input: {
          ...b.input,
          facts: b.input.facts.map((f) => ({ ...f, value: "changed" })),
        },
      }),
    ).not.toBe(key);
  });
});

describe("buildExplainInput", () => {
  it("refuses excluded steps", () => {
    const excluded = evaluation.decisions.find((d) => d.status === "excluded")!;
    expect(() => buildExplainInput(loaded.pack, excluded, facts)).toThrow(
      /excluded/,
    );
  });

  it("defaults the locale to en", () => {
    const decision = evaluation.decisions.find((d) => d.status === "included")!;
    expect(buildExplainInput(loaded.pack, decision, facts).locale).toBe("en");
  });
});
