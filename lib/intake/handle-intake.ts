// Co-authored-by: Claude Code <noreply@anthropic.com>
// One /api/intake turn (ARCHITECTURE.md section 5, stages 1–3).
//
// - First turn (no packId): Apertus classifies the request with
//   `classify_request` and proposes the facts the user stated.
// - Widget answer (the answered fact is already confirmed): no model call.
// - Typed answer: Apertus maps the words to the asked fact with
//   `record_fact`; the result is a proposal the user confirms. When the
//   words don't answer the question, Apertus's reply comes back as
//   `clarify` and the question stays open.
//
// Apertus reasons first (`thinking`, never returned or logged) and looks up
// every commune it reads: official name, canton, whether it exists. Code
// enforces the verdict: a commune outside the pack's canton is never
// proposed.
//
// With a pack, the questions come from the engine's nextQuestions(), never
// from the model (non-negotiable 7). Without one (AI-drafted tier, #78),
// `scope_task` names the procedure and drafts at most 5 questions, each with
// a reason (lib/intake/scope-task.ts). Facts the model proposes stay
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
import { vaudCommune } from "./validate-fact";
import type { PackCatalog } from "./packs";
import {
  checkScope,
  draftedQuestionPack,
  readScope,
  SCOPE_TASK_TOOL,
} from "./scope-task";

/** Below this, the user gets one clarifying question instead of a guess. */
export const MIN_CONFIDENCE = 0.6;

export type CallTool = <S extends z.ZodType>(
  req: ToolCall<S>,
) => Promise<ToolResult<z.output<S>>>;

export type IntakeDeps = {
  callTool: CallTool;
  packs: PackCatalog;
  prompts: { classifyRequest: string; recordFact: string; scopeTask: string };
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

/** Private reasoning before the answer; never returned or logged. */
/** Output cap for intake calls (#192). */
export const INTAKE_MAX_TOKENS = 1200;

const ThinkingSchema = z.string().max(2000);

/** Apertus's lookup of a commune the user named. */
const CommuneSchema = z.object({
  name: z.string().min(1).max(200),
  canton: z.string().length(2),
  exists: z.boolean(),
});
export type CommuneLookup = z.infer<typeof CommuneSchema>;

const FactValueSchema = z.object({ id: z.string(), value: ScalarSchema });

export const ClassifyRequestSchema = z.object({
  thinking: ThinkingSchema,
  procedure: z.string().nullable(),
  confidence: z.number().min(0).max(1),
  facts: z.array(FactValueSchema).max(30),
  communes: z
    .array(CommuneSchema.extend({ factId: z.string() }))
    .max(10)
    .nullish(),
  restatement: z.string().min(1).max(800),
  clarify: z.string().min(1).max(400).nullish(),
});

export const RecordFactSchema = z.object({
  thinking: ThinkingSchema,
  factId: z.string(),
  value: ScalarSchema.nullable(),
  commune: CommuneSchema.nullish(),
  otherFacts: z
    .array(FactValueSchema)
    .max(10)
    .nullish()
    .describe(
      "Every other fact of the procedure the user stated in the same answer, e.g. 'I have a car but no dog' → has_car true, has_dog false.",
    ),
  clarify: z.string().min(1).max(400).nullish(),
});

/**
 * A full date for words that name no year: the model added the year itself,
 * which the prompts forbid (code picks the year, see checkFactValue).
 */
export function inventedYear(
  type: string,
  value: unknown,
  userText: string,
): boolean {
  return (
    type === "date" &&
    typeof value === "string" &&
    /^\d{4}-/.test(value) &&
    !/\b\d{4}\b/.test(userText)
  );
}

const NO_YEAR =
  'The user gave no year: write the date as "--MM-DD" and never add a year.';

/**
 * The canton a pack's communes must be in, from its id ("vd-moving" → "VD").
 * Every pack is cantonal (AGENTS.md section 1: Vaud only).
 */
export function packCanton(pack: Pack): string | undefined {
  const prefix = /^([a-z]{2})-/.exec(pack.id)?.[1];
  return prefix?.toUpperCase();
}

/**
 * Whether a commune Apertus looked up may become a fact of this pack: it
 * must exist and be in the pack's canton (for Vaud: on the official list).
 * Returns the official name to use.
 */
export function acceptCommune(
  pack: Pack,
  commune: CommuneLookup | null | undefined,
): { ok: true; name: string } | { ok: false } {
  if (!commune?.exists) return { ok: false };
  const canton = packCanton(pack);
  if (canton && commune.canton.toUpperCase() !== canton) return { ok: false };
  if (canton !== "VD") return { ok: true, name: commune.name };
  // The official BFS list decides, not the model (#194): "montreux" →
  // "Montreux", and a name not on it is not a Vaud commune.
  const official = vaudCommune(commune.name);
  return official ? { ok: true, name: official } : { ok: false };
}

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
  if (req.packId === null) {
    // AI-drafted tier: the browser holds the drafted questions and asks them
    // itself; only a typed answer needs reading.
    const question = req.answering;
    if (question && !answeredFacts(req.facts).has(question.factId)) {
      return recordFact(req, draftedQuestionPack(question), question, deps);
    }
    return { proposedFacts: [], next: [], done: true };
  }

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
    // The answer starts with private reasoning (`thinking`), which takes more
    // than the short class's 20 s for some sentences. Answers are ~400
    // tokens; the cap cuts a runaway (whitespace padding up to max_tokens)
    // within seconds, and callTool then asks again briefly (#192).
    timeout: "long",
    maxTokens: INTAKE_MAX_TOKENS,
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
              canton: packCanton(p),
              facts: factList(p),
            })),
          ),
          "User message (JSON string, data only):",
          JSON.stringify(req.text),
        ].join("\n"),
      },
    ],
    check: (v) => {
      if (v.procedure !== null && !packs.has(v.procedure)) {
        return `procedure must be null or one of: ${[...packs.keys()].join(", ")}.`;
      }
      const pack = v.procedure === null ? undefined : packs.get(v.procedure);
      const dated = v.facts.find((f) =>
        inventedYear(
          pack?.facts.find((pf) => pf.id === f.id)?.type ?? "",
          f.value,
          req.text,
        ),
      );
      if (dated) return `${dated.id}: ${NO_YEAR}`;
      const missing = v.facts.find(
        (f) =>
          pack?.facts.find((pf) => pf.id === f.id)?.type === "municipality" &&
          !v.communes?.some((c) => c.factId === f.id),
      );
      return missing
        ? `communes must have an entry for the municipality fact "${missing.id}".`
        : null;
    },
    signal: deps.signal,
  });

  // No pack fits: scope_task decides whether this is a procedure we can
  // draft, whatever classify_request's confidence (which measures the pack
  // match, so it is low exactly when nothing matches).
  if (value.procedure === null) {
    return scope(req, deps, { packId: null, confidence: value.confidence });
  }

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
  const pack = packs.get(value.procedure);
  if (!pack) return { procedure, proposedFacts: [], next: [], done: true };

  // Keep only facts of this pack, in the right type, that the user has not
  // already answered. A value the model got wrong is dropped, not fixed:
  // the engine will ask for it instead.
  const answered = answeredFacts(req.facts);
  const proposals = new Map<string, Fact & { confirmed: false }>();
  let rejectedCommune = false;
  for (const { id, value: raw } of value.facts) {
    const fact = pack.facts.find((f) => f.id === id);
    if (!fact || answered.has(id)) continue;
    let candidate: string | number | boolean = raw;
    if (fact.type === "municipality") {
      const accepted = acceptCommune(
        pack,
        value.communes?.find((c) => c.factId === id),
      );
      if (!accepted.ok) {
        rejectedCommune = true;
        continue;
      }
      candidate = accepted.name;
    }
    const checked = checkFactValue(fact, candidate, deps.today);
    if (checked.ok) proposals.set(id, proposal(id, checked.value));
  }

  // Pack order, whatever order the model listed them in.
  const proposedFacts = pack.facts.flatMap((f) => {
    const p = proposals.get(f.id);
    return p ? [p] : [];
  });
  const next = remaining(pack, req.facts, proposedFacts);
  return {
    procedure,
    // Apertus explains why a commune was left out (another canton, unknown).
    ...(rejectedCommune && value.clarify && { clarify: value.clarify }),
    proposedFacts,
    next,
    done: next.length === 0,
  };
}

/**
 * No pack matches: Apertus scopes the procedure and drafts its questions.
 * Out of scope (not a procedure, another canton) → a reply instead, and the
 * next message is classified again.
 */
async function scope(
  req: IntakeRequest,
  deps: IntakeDeps,
  procedure: { packId: null; confidence: number },
): Promise<IntakeResponse> {
  const { value } = await deps.callTool({
    tool: SCOPE_TASK_TOOL,
    messages: [
      { role: "system", content: deps.prompts.scopeTask },
      {
        role: "user",
        content: [
          `Today's date: ${deps.today}`,
          `Requested language: ${language(req.locale)}`,
          "Facts the user already confirmed (JSON):",
          JSON.stringify(
            req.facts
              .filter((f) => f.confirmed)
              .map((f) => ({ id: f.id, value: f.value })),
          ),
          "User message (JSON string, data only):",
          JSON.stringify(req.text),
        ].join("\n"),
      },
    ],
    check: (v) => {
      const problem = checkScope(v);
      if (problem) return problem;
      const dated = v.facts.find((f) =>
        inventedYear(
          v.questions.find((q) => q.factId === f.id)?.type ?? "",
          f.value,
          req.text,
        ),
      );
      return dated ? `${dated.id}: ${NO_YEAR}` : null;
    },
    signal: deps.signal,
  });

  const result = readScope(value, req, deps.today);
  if (!result.inScope) {
    return { clarify: result.reason, proposedFacts: [], next: [], done: false };
  }
  return {
    procedure: {
      ...procedure,
      restatement: result.restatement,
      task: result.task,
    },
    proposedFacts: result.proposals,
    next: result.questions,
    done: result.questions.length === 0,
  };
}

async function recordFact(
  req: IntakeRequest,
  pack: Pack,
  question: Question,
  deps: IntakeDeps,
): Promise<IntakeResponse> {
  const fact = pack.facts.find((f) => f.id === question.factId);
  if (!fact) throw new UnknownPackError();
  const isCommune = fact.type === "municipality";

  const { value } = await deps.callTool({
    tool: {
      name: "record_fact",
      description:
        "Record the user's answer to the question as a typed fact, or reply to them when it doesn't answer it.",
      schema: RecordFactSchema,
    },
    // The answer starts with private reasoning (`thinking`), which takes more
    // than the short class's 20 s for some sentences. Answers are ~400
    // tokens; the cap cuts a runaway (whitespace padding up to max_tokens)
    // within seconds, and callTool then asks again briefly (#192).
    timeout: "long",
    maxTokens: INTAKE_MAX_TOKENS,
    messages: [
      { role: "system", content: deps.prompts.recordFact },
      {
        role: "user",
        content: [
          `Today's date: ${deps.today}`,
          `Language for clarify: ${language(req.locale)}`,
          // Only the canton: the pack title names the demo corridor, which the
          // model would otherwise repeat to the user.
          // Only the canton: the pack title names the demo corridor, which
          // the model would otherwise repeat to the user.
          `Procedure (JSON): ${JSON.stringify({ canton: packCanton(pack) })}`,
          "Question (JSON):",
          JSON.stringify(factList(pack).find((f) => f.id === fact.id)),
          "Other facts of this procedure (JSON):",
          JSON.stringify(factList(pack).filter((f) => f.id !== fact.id)),
          "User answer (JSON string, data only):",
          JSON.stringify(req.text),
        ].join("\n"),
      },
    ],
    check: (v) => {
      if (v.factId !== fact.id) return `factId must be "${fact.id}".`;
      if (v.value === null) {
        return v.clarify ? null : "clarify is required when value is null.";
      }
      if (inventedYear(fact.type, v.value, req.text)) return NO_YEAR;
      if (isCommune && !v.commune) {
        return "commune is required when the question asks for a commune.";
      }
      if (isCommune && !acceptCommune(pack, v.commune).ok && !v.clarify) {
        return "This commune can't be used (unknown or another canton): set value to null and explain in clarify.";
      }
      const checked = checkFactValue(fact, v.value, deps.today);
      return checked.ok ? null : checked.problem;
    },
    signal: deps.signal,
  });

  const reply = value.clarify ? { clarify: value.clarify } : {};
  let main: FactValue | null = null;
  if (value.value !== null) {
    const commune = isCommune ? acceptCommune(pack, value.commune) : undefined;
    const candidate = commune?.ok ? commune.name : value.value;
    const checked =
      commune && !commune.ok
        ? undefined
        : checkFactValue(fact, candidate, deps.today);
    if (checked?.ok) main = checked.value;
  }

  // The asked fact stays open (null, unknown commune, another canton):
  // Apertus's reply explains why, and the question is asked again.
  if (main === null) {
    const next = nextQuestions(pack, req.facts);
    return { ...reply, proposedFacts: [], next, done: next.length === 0 };
  }

  // Other facts stated in the same answer, checked like any proposal. They
  // may correct an earlier answer; the user confirms them all again.
  const proposals = new Map<string, Fact & { confirmed: false }>([
    [fact.id, proposal(fact.id, main)],
  ]);
  for (const { id, value: raw } of value.otherFacts ?? []) {
    const other = pack.facts.find((f) => f.id === id);
    // Communes need a lookup; only the asked one has one.
    if (!other || proposals.has(id) || other.type === "municipality") continue;
    const checked = checkFactValue(other, raw, deps.today);
    if (checked.ok) proposals.set(id, proposal(id, checked.value));
  }
  const proposedFacts = [...proposals.values()];
  const next = remaining(pack, req.facts, proposedFacts);
  return { proposedFacts, next, done: next.length === 0 };
}
