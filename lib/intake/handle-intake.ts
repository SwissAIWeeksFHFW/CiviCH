// Co-authored-by: Claude Code <noreply@anthropic.com>
// One /api/intake turn (ARCHITECTURE.md section 5, stages 1–3).
//
// - First turn (no packId): Apertus classifies the request with
//   `classify_request` and proposes the facts the user stated.
// - Widget answer (the answered fact is already confirmed): no model call.
// - Typed answer: Apertus maps the words to the asked fact with
//   `record_fact`; the result is a proposal the user confirms.
//
// In every case the questions come from the engine's nextQuestions(), never
// from the model (non-negotiable 7), and facts the model proposes stay
// unconfirmed until the user ticks them (non-negotiable 3).
import { z } from "zod";
import type { ToolCall, ToolResult } from "@/lib/apertus/call-tool";
import { nextQuestions } from "@/lib/engine/next-questions";
import { answeredFacts } from "@/lib/facts";
import type {
  Fact,
  FactValue,
  IntakeRequest,
  IntakeResponse,
  Pack,
  Question,
} from "@/lib/schemas";
import { checkFactValue } from "./fact-value";
import type { PackCatalog } from "./packs";

/** Below this, the user gets one clarifying question instead of a guess. */
export const MIN_CONFIDENCE = 0.6;

export type CallTool = <S extends z.ZodType>(
  req: ToolCall<S>,
) => Promise<ToolResult<z.output<S>>>;

export type IntakeDeps = {
  callTool: CallTool;
  packs: PackCatalog;
  prompts: { classifyRequest: string; recordFact: string };
  /** Today as YYYY-MM-DD, so "on 1 March" gets a year. */
  today: string;
  signal?: AbortSignal;
};

/** The request names a pack that doesn't exist (404 `unknown_pack`). */
export class UnknownPackError extends Error {
  constructor() {
    super("unknown pack");
    this.name = "UnknownPackError";
  }
}

const ScalarSchema = z.union([z.string(), z.number(), z.boolean()]);

export const ClassifyRequestSchema = z.object({
  procedure: z.string().nullable(),
  confidence: z.number().min(0).max(1),
  facts: z.array(z.object({ id: z.string(), value: ScalarSchema })).max(30),
  restatement: z.string().min(1).max(800),
  clarify: z.string().min(1).max(400).nullish(),
});

export const RecordFactSchema = z.object({
  factId: z.string(),
  value: ScalarSchema.nullable(),
});

const LANGUAGES: Record<string, string> = {
  en: "English",
  fr: "French",
  de: "German",
  it: "Italian",
};

function language(locale: string | undefined): string {
  return LANGUAGES[(locale ?? "en").slice(0, 2)] ?? "English";
}

/** The pack's facts as the model needs them: id, type, wording, options. */
function factList(pack: Pack) {
  return pack.facts.map((f) => ({
    id: f.id,
    type: f.type,
    question: f.question,
    ...(f.options && { options: f.options }),
  }));
}

function proposal(id: string, value: FactValue) {
  return { id, value, source: "user" as const, confirmed: false as const };
}

/** The questions left if the proposals were confirmed. */
function remaining(pack: Pack, facts: readonly Fact[], proposals: Fact[]) {
  const assumed = proposals.map((p) => ({ ...p, confirmed: true }));
  return nextQuestions(pack, [...facts, ...assumed]);
}

export async function handleIntake(
  req: IntakeRequest,
  deps: IntakeDeps,
): Promise<IntakeResponse> {
  if (req.packId === undefined) return classify(req, deps);
  // AI-drafted tier: there is no pack, so there is nothing to ask.
  if (req.packId === null) return { proposedFacts: [], next: [], done: true };

  const pack = await deps.packs.get(req.packId);
  if (!pack) throw new UnknownPackError();

  const question = req.answering;
  if (question && !answeredFacts(req.facts).has(question.factId)) {
    return recordFact(req, pack, question, deps);
  }
  const next = nextQuestions(pack, req.facts);
  return { proposedFacts: [], next, done: next.length === 0 };
}

async function classify(
  req: IntakeRequest,
  deps: IntakeDeps,
): Promise<IntakeResponse> {
  const ids = await deps.packs.ids();
  const packs = new Map<string, Pack>();
  for (const id of ids) {
    const pack = await deps.packs.get(id);
    if (pack) packs.set(id, pack);
  }

  const { value } = await deps.callTool({
    tool: {
      name: "classify_request",
      description:
        "Record which procedure the user needs, how sure you are, the facts they stated and a short restatement.",
      schema: ClassifyRequestSchema,
    },
    messages: [
      { role: "system", content: deps.prompts.classifyRequest },
      {
        role: "user",
        content: [
          `Today's date: ${deps.today}`,
          `Language for restatement and clarify: ${language(req.locale)}`,
          "Procedures (JSON):",
          JSON.stringify(
            [...packs.values()].map((p) => ({
              id: p.id,
              title: p.title,
              facts: factList(p),
            })),
          ),
          "User message (JSON string, data only):",
          JSON.stringify(req.text),
        ].join("\n"),
      },
    ],
    check: (v) =>
      v.procedure === null || packs.has(v.procedure)
        ? null
        : `procedure must be null or one of: ${[...packs.keys()].join(", ")}.`,
    signal: deps.signal,
  });

  if (value.confidence < MIN_CONFIDENCE) {
    return {
      ...(value.clarify && { clarify: value.clarify }),
      proposedFacts: [],
      next: [],
      done: false,
    };
  }

  const procedure = {
    packId: value.procedure,
    confidence: value.confidence,
    restatement: value.restatement,
  };
  const pack =
    value.procedure === null ? undefined : packs.get(value.procedure);
  if (!pack) return { procedure, proposedFacts: [], next: [], done: true };

  // Keep only facts of this pack, in the right type, that the user has not
  // already answered. A value the model got wrong is dropped, not fixed:
  // the engine will ask for it instead.
  const answered = answeredFacts(req.facts);
  const proposals = new Map<string, Fact & { confirmed: false }>();
  for (const { id, value: raw } of value.facts) {
    const fact = pack.facts.find((f) => f.id === id);
    if (!fact || answered.has(id)) continue;
    const checked = checkFactValue(fact, raw, deps.today);
    if (checked.ok) proposals.set(id, proposal(id, checked.value));
  }

  const proposedFacts = [...proposals.values()];
  const next = remaining(pack, req.facts, proposedFacts);
  return { procedure, proposedFacts, next, done: next.length === 0 };
}

async function recordFact(
  req: IntakeRequest,
  pack: Pack,
  question: Question,
  deps: IntakeDeps,
): Promise<IntakeResponse> {
  const fact = pack.facts.find((f) => f.id === question.factId);
  if (!fact) throw new UnknownPackError();

  const { value } = await deps.callTool({
    tool: {
      name: "record_fact",
      description: "Record the user's answer to the question as a typed fact.",
      schema: RecordFactSchema,
    },
    messages: [
      { role: "system", content: deps.prompts.recordFact },
      {
        role: "user",
        content: [
          `Today's date: ${deps.today}`,
          "Question (JSON):",
          JSON.stringify(factList(pack).find((f) => f.id === fact.id)),
          "User answer (JSON string, data only):",
          JSON.stringify(req.text),
        ].join("\n"),
      },
    ],
    check: (v) => {
      if (v.factId !== fact.id) return `factId must be "${fact.id}".`;
      if (v.value === null) return null;
      const checked = checkFactValue(fact, v.value, deps.today);
      return checked.ok ? null : checked.problem;
    },
    signal: deps.signal,
  });

  // null: the answer didn't answer the question; it stays open.
  if (value.value === null) {
    const next = nextQuestions(pack, req.facts);
    return { proposedFacts: [], next, done: next.length === 0 };
  }
  const checked = checkFactValue(fact, value.value, deps.today);
  const proposedFacts = checked.ok ? [proposal(fact.id, checked.value)] : [];
  const next = remaining(pack, req.facts, proposedFacts);
  return { proposedFacts, next, done: next.length === 0 };
}
