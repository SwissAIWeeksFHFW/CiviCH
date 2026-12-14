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
// Every call gets the whole conversation and the facts confirmed so far,
// and Apertus returns the full fact set after it: a later message that
// changes a fact ("I meant Gland") wins without code looking for correction
// phrases. Code keeps only what changed, as proposals. Apertus reasons first
// (`thinking`, never returned or logged) and copies commune names as
// written; code resolves them against the official BFS register, so a
// commune's existence and canton never depend on the model.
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
import { format } from "@/lib/i18n/format";
import { messages } from "@/lib/i18n/messages";
import type {
  Fact,
  FactValue,
  IntakeRequest,
  IntakeResponse,
  Pack,
  Question,
} from "@/lib/schemas";
import { resolveCommune } from "./communes";
import { checkFactValue } from "./fact-value";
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

/** Output cap for intake calls (#192). */
export const INTAKE_MAX_TOKENS = 1200;

/** Private reasoning before the answer; never returned or logged. */
const ThinkingSchema = z.string().max(2000);

const FactValueSchema = z.object({ id: z.string(), value: ScalarSchema });

/** Every fact known after the whole conversation, not just the new ones. */
const AllFactsSchema = z.array(FactValueSchema).max(30);

export const ClassifyRequestSchema = z.object({
  thinking: ThinkingSchema,
  procedure: z.string().nullable(),
  confidence: z.number().min(0).max(1),
  facts: AllFactsSchema,
  restatement: z.string().min(1).max(800),
  clarify: z.string().min(1).max(400).nullish(),
});

export const RecordFactSchema = z.object({
  thinking: ThinkingSchema,
  facts: AllFactsSchema,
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

/** The facts confirmed so far, as the model sees them. */
function knownFacts(facts: readonly Fact[]) {
  return [...answeredFacts(facts).values()].map(({ id, value }) => ({
    id,
    value,
  }));
}

/**
 * The user's messages, oldest first. The client joins the conversation with
 * newlines (intake-flow.ts clips it, keeping the newest part).
 */
function conversation(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

type CommuneCheck = { ok: true; name: string } | { ok: false; problem: string };

/**
 * Resolves a commune the model copied from the user's words against the
 * official register, in code (#195). Only communes in the pack's canton are
 * accepted; anything else gets a reply that says why.
 */
export function checkCommune(pack: Pack, raw: string): CommuneCheck {
  const t = messages.chat.commune;
  const canton = packCanton(pack);
  const found = resolveCommune(raw);
  if (found.kind === "none") {
    return { ok: false, problem: format(t.unknown, { name: raw }) };
  }
  if (found.kind === "found") {
    if (!canton || found.canton === canton)
      return { ok: true, name: found.name };
    return {
      ok: false,
      problem: format(t.otherCanton, {
        name: found.name,
        canton: found.canton,
      }),
    };
  }
  const inCanton = canton
    ? found.candidates.filter((c) => c.canton === canton)
    : found.candidates;
  const [only] = inCanton;
  if (only && inCanton.length === 1) return { ok: true, name: only.name };
  if (inCanton.length > 1) {
    return {
      ok: false,
      problem: format(t.which, {
        options: inCanton.map((c) => c.name).join(t.or),
      }),
    };
  }
  return { ok: false, problem: format(t.notInCanton, { name: raw }) };
}

type Changes = {
  /** Facts whose value differs from the confirmed one, in pack order. */
  proposals: (Fact & { confirmed: false })[];
  /** Why a commune the user named can't be used (code's words). */
  communeProblem?: string;
  /** Fact ids the model stated with a value that failed the checks. */
  rejected: Set<string>;
};

/**
 * What changed between the facts the user confirmed and the full fact set
 * the model read from the conversation. A fact the model left out keeps its
 * value: forgetting is not a change. A value the model got wrong is dropped,
 * not fixed: the engine will ask for it instead.
 */
function changes(
  pack: Pack,
  stated: readonly { id: string; value: string | number | boolean }[],
  facts: readonly Fact[],
  today: string,
): Changes {
  const known = answeredFacts(facts);
  const proposals = new Map<string, Fact & { confirmed: false }>();
  const rejected = new Set<string>();
  let communeProblem: string | undefined;
  for (const { id, value: raw } of stated) {
    const fact = pack.facts.find((f) => f.id === id);
    if (!fact) continue;
    let candidate: string | number | boolean = raw;
    if (fact.type === "municipality") {
      if (typeof raw !== "string") {
        rejected.add(id);
        continue;
      }
      const commune = checkCommune(pack, raw);
      if (!commune.ok) {
        communeProblem ??= commune.problem;
        rejected.add(id);
        continue;
      }
      candidate = commune.name;
    }
    const checked = checkFactValue(fact, candidate, today);
    if (!checked.ok) {
      rejected.add(id);
      continue;
    }
    if (known.get(id)?.value === checked.value) continue;
    proposals.set(id, proposal(id, checked.value));
  }
  // Pack order, whatever order the model listed them in.
  const ordered = pack.facts.flatMap((f) => {
    const p = proposals.get(f.id);
    return p ? [p] : [];
  });
  return {
    proposals: ordered,
    rejected,
    ...(communeProblem && { communeProblem }),
  };
}

/** A date with a year the user never wrote, among the values that changed. */
function inventedDate(
  pack: Pack | undefined,
  stated: readonly { id: string; value: string | number | boolean }[],
  facts: readonly Fact[],
  text: string,
): string | undefined {
  const known = answeredFacts(facts);
  return stated.find(
    (f) =>
      known.get(f.id)?.value !== f.value &&
      inventedYear(
        pack?.facts.find((pf) => pf.id === f.id)?.type ?? "",
        f.value,
        text,
      ),
  )?.id;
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
        "Record which procedure the user needs, how sure you are, every fact known after the conversation and a short restatement.",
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
          "Facts known so far (JSON):",
          JSON.stringify(knownFacts(req.facts)),
          "Conversation (JSON array, data only):",
          JSON.stringify(conversation(req.text)),
        ].join("\n"),
      },
    ],
    check: (v) => {
      if (v.procedure !== null && !packs.has(v.procedure)) {
        return `procedure must be null or one of: ${[...packs.keys()].join(", ")}.`;
      }
      const pack = v.procedure === null ? undefined : packs.get(v.procedure);
      const dated = inventedDate(pack, v.facts, req.facts, req.text);
      return dated ? `${dated}: ${NO_YEAR}` : null;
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

  const { proposals, communeProblem } = changes(
    pack,
    value.facts,
    req.facts,
    deps.today,
  );
  const next = remaining(pack, req.facts, proposals);
  return {
    procedure,
    // Code says why a commune was left out (another canton, unknown).
    ...(communeProblem && { clarify: communeProblem }),
    proposedFacts: proposals,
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
  const facts = factList(pack);

  const { value } = await deps.callTool({
    tool: {
      name: "record_fact",
      description:
        "Record every fact known after the conversation, including the answer to the question, or reply to the user when they didn't answer it.",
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
          // Only the canton: the pack title names the demo corridor, which
          // the model would otherwise repeat to the user.
          `Procedure (JSON): ${JSON.stringify({ canton: packCanton(pack) })}`,
          "Facts known so far (JSON):",
          JSON.stringify(knownFacts(req.facts)),
          "Question (JSON):",
          JSON.stringify(facts.find((f) => f.id === fact.id)),
          "Facts of this procedure (JSON):",
          JSON.stringify(facts),
          "Conversation (JSON array, data only):",
          JSON.stringify(conversation(req.text)),
        ].join("\n"),
      },
    ],
    check: (v) => {
      const answer = v.facts.find((f) => f.id === fact.id);
      if (!answer) {
        return v.clarify
          ? null
          : "clarify is required when facts has no answer to the question.";
      }
      const dated = inventedDate(pack, v.facts, req.facts, req.text);
      if (dated) return `${dated}: ${NO_YEAR}`;
      // Communes are checked by code against the register, not by the model.
      if (fact.type === "municipality") return null;
      const checked = checkFactValue(fact, answer.value, deps.today);
      return checked.ok ? null : checked.problem;
    },
    signal: deps.signal,
  });

  const { proposals, communeProblem } = changes(
    pack,
    value.facts,
    req.facts,
    deps.today,
  );
  const next = remaining(pack, req.facts, proposals);
  if (proposals.some((p) => p.id === fact.id)) {
    return { proposedFacts: proposals, next, done: next.length === 0 };
  }
  // The asked fact stays open (no answer, unknown commune, another canton):
  // the reply says why and the question is asked again. Other facts the
  // user changed along the way are still proposed for confirmation.
  const clarify = communeProblem ?? value.clarify;
  return {
    ...(clarify && { clarify }),
    proposedFacts: proposals,
    next,
    done: next.length === 0,
  };
}
