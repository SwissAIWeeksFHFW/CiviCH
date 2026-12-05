// Co-authored-by: Claude Code <noreply@anthropic.com>
// The intake of the AI-drafted tier (#78): the request matches no pack, so
// Apertus works out what the procedure is (`task`), whether CiviCH can help
// with it at all (`in_scope`), and the few facts about the user that change
// which steps apply, as questions with a "why" (non-negotiable 7).
//
// With no pack there is no engine to choose questions, so here Apertus does,
// within limits code enforces: at most 5, typed, each with a reason. That is
// one of the things the plan's "AI-drafted · not rule-checked" label covers.
// Facts the user already stated come back as proposals they confirm
// (non-negotiable 3).
import { z } from "zod";
import { answeredFacts } from "@/lib/facts";
import type {
  Fact,
  IntakeRequest,
  Pack,
  PackFact,
  Question,
} from "@/lib/schemas";
import { checkFactValue } from "./fact-value";

/** Most questions asked for an AI-drafted plan. */
export const MAX_DRAFT_QUESTIONS = 5;

/** Fact ids of drafted questions: snake_case, never a path or markup. */
const FACT_ID = /^[a-z][a-z0-9_]{1,40}$/;

const QuestionDraftSchema = z.object({
  factId: z.string(),
  type: z.enum(["boolean", "choice", "date", "text"]),
  text: z.string().min(1).max(300),
  why: z.string().min(1).max(300),
  options: z.array(z.string().min(1).max(80)).max(6).nullish(),
});

export const ScopeTaskSchema = z.object({
  thinking: z.string().max(2000),
  in_scope: z.boolean(),
  task: z.string().min(1).max(200),
  restatement: z.string().min(1).max(800).nullish(),
  reason: z.string().min(1).max(400).nullish(),
  questions: z.array(QuestionDraftSchema).max(MAX_DRAFT_QUESTIONS),
  facts: z
    .array(
      z.object({
        id: z.string(),
        value: z.union([z.string(), z.number(), z.boolean()]),
      }),
    )
    .max(10),
});
export type ScopeTaskOutput = z.infer<typeof ScopeTaskSchema>;

export const SCOPE_TASK_TOOL = {
  name: "scope_task",
  description:
    "Record the procedure the user needs, whether CiviCH can help, the few questions that change which steps apply, and the facts the user already stated.",
  schema: ScopeTaskSchema,
} as const;

/** A drafted question as the pack fact the value checks expect. */
export function asPackFact(q: {
  factId: string;
  type: PackFact["type"];
  text: string;
  why: string;
  options?: readonly { value: string }[] | readonly string[] | null;
}): PackFact {
  const options = q.options?.map((o) => (typeof o === "string" ? o : o.value));
  return {
    id: q.factId,
    type: q.type,
    question: q.text,
    why: q.why,
    ...(options && options.length > 0 && { options }),
  };
}

/**
 * A stand-in pack holding one drafted question, so a typed answer to it goes
 * through the same record_fact call and checks as a pack's. The "vd-" prefix
 * keeps communes to Canton Vaud. It has no steps: nothing is decided by it.
 */
export function draftedQuestionPack(question: Question): Pack {
  return {
    id: "vd-ai-drafted",
    version: "0.0.0",
    title: "AI-drafted procedure",
    anchor: question.factId,
    phases: [],
    facts: [asPackFact(question)],
    steps: [],
    offices: {},
    sources: [],
  };
}

/**
 * Questions that only fill in a form (names, numbers, addresses): never
 * needed to choose steps, so never asked (AGENTS.md privacy by design).
 */
const IDENTITY =
  /(^|_)(name|names|nom|prenom|address|adresse|avs|ahv|passport|passeport|phone|telephone|email|iban|ssn|birthdate|date_of_birth|surname)($|_)/;

export function isIdentityQuestion(factId: string): boolean {
  return IDENTITY.test(factId);
}

/** The repair message for what the schema can't express, or null. */
export function checkScope(out: ScopeTaskOutput): string | null {
  if (!out.in_scope) {
    return out.reason ? null : "reason is required when in_scope is false.";
  }
  if (!out.restatement) return "restatement is required when in_scope is true.";
  const ids = out.questions.map((q) => q.factId);
  const bad = ids.find((id) => !FACT_ID.test(id));
  if (bad !== undefined) return `factId "${bad}" must be snake_case.`;
  if (new Set(ids).size !== ids.length) return "factIds must be unique.";
  const identity = ids.find(isIdentityQuestion);
  if (identity !== undefined) {
    return `${identity}: never ask for names, numbers or addresses; ask only what changes which steps apply.`;
  }
  for (const q of out.questions) {
    const n = q.options?.length ?? 0;
    if (q.type === "choice" && n < 2) {
      return `${q.factId}: a choice question needs 2 to 6 options.`;
    }
    if (q.type !== "choice" && n > 0) {
      return `${q.factId}: options are only for choice questions.`;
    }
  }
  const stray = out.facts.find((f) => !ids.includes(f.id));
  return stray
    ? `fact "${stray.id}" must be the factId of one of your questions.`
    : null;
}

export type ScopeResult =
  | { inScope: false; reason: string }
  | {
      inScope: true;
      task: string;
      restatement: string;
      /**
       * Questions not yet answered, in Apertus's order. A proposed fact's
       * question stays: the browser labels its chip from it and skips it
       * once the user confirms the proposal.
       */
      questions: Question[];
      proposals: (Fact & { confirmed: false })[];
    };

/** The scope_task output as the intake answers it. Pure. */
export function readScope(
  out: ScopeTaskOutput,
  req: Pick<IntakeRequest, "facts">,
  today: string,
): ScopeResult {
  if (!out.in_scope) return { inScope: false, reason: out.reason ?? "" };
  const questions: Question[] = out.questions.map((q) => ({
    factId: q.factId,
    type: q.type,
    text: q.text,
    why: q.why,
    ...(q.type === "choice" &&
      q.options && {
        options: q.options.map((o) => ({ value: o, label: o })),
      }),
  }));
  const answered = answeredFacts(req.facts);
  const proposals: (Fact & { confirmed: false })[] = [];
  for (const { id, value } of out.facts) {
    const question = questions.find((q) => q.factId === id);
    if (!question || answered.has(id) || proposals.some((p) => p.id === id)) {
      continue;
    }
    const checked = checkFactValue(asPackFact(question), value, today);
    if (checked.ok) {
      proposals.push({
        id,
        value: checked.value,
        source: "user",
        confirmed: false,
      });
    }
  }
  return {
    inScope: true,
    task: out.task,
    restatement: out.restatement ?? out.task,
    questions: questions.filter((q) => !answered.has(q.factId)),
    proposals,
  };
}
