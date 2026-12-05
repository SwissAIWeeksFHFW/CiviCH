// Co-authored-by: Claude Code <noreply@anthropic.com>
// The Apertus calls of the AI-drafted tier (ARCHITECTURE.md section 5,
// "AI-drafted tier"; #78), for procedures that have no pack:
//
// 1. plan_research: what the plan must cover (subgoals) and French search
//    queries for each.
// 2. check_coverage: which subgoals the passages found don't cover, with a
//    new query each (searched on official websites).
// 3. draft_plan: the steps, written only from the pages found, every claim
//    with a verbatim quote.
// 4. check_evidence: which verified quotes actually support their step (the
//    quote check proves a quote is in its page, not that it is relevant).
//
// The draft then goes through the quote check like commune steps do: a
// claim whose quote is not in its page is dropped and counted, never fixed
// up; a step left without evidence is kept but unverified, with no
// deadline, fee or documents (non-negotiable 8). Structure (ids, after,
// phases, cycles) is checked by code with a repair retry.
//
// Takes its dependencies as arguments: no env, no network, tests need no key.
import "server-only";
import { z } from "zod";
import { LayoutError, layoutSteps } from "@/lib/engine/layout";
import type { CorpusPage, Passage } from "@/lib/retrieval/passages";
import { canonicalJson } from "@/lib/run-record/canonical";
import {
  type ConfirmedFact,
  type DraftedStep,
  DraftedStepSchema,
  type PlanLayout,
} from "@/lib/schemas";
import { communeSlug } from "@/lib/sources/commune-site";
import { figureFreeSummary } from "./generate-steps";
import type { Prompt } from "./prompts";
import type { ChatMessage } from "./transport";
import { verifyQuotes } from "./verify-quotes";

/** Most steps in a draft. */
export const MAX_DRAFT_STEPS = 10;
/** Characters of each page sent to draft_plan (quotes are checked on all of it). */
export const DRAFT_PAGE_CHARS = 6_000;
/** Characters of each passage sent to check_coverage. */
const COVERAGE_PASSAGE_CHARS = 400;

const LANGUAGES: Record<string, string> = {
  en: "English",
  fr: "French",
  de: "German",
  it: "Italian",
};
export const language = (locale: string | undefined) =>
  LANGUAGES[(locale ?? "en").slice(0, 2)] ?? "English";

const Thinking = z
  .string()
  .describe("private reasoning, never shown; at most 100 words");
const KebabId = z.string().min(1).max(60);

// --- plan_research ---------------------------------------------------------

/** Most subgoals, queries and gaps used; extra ones are dropped, not refused. */
export const MAX_SUBGOALS = 8;
export const MAX_QUERIES = 12;
export const MAX_GAPS = 4;

// Lists are capped where they are used (draft-events.ts) rather than refused
// here: an over-long list is still a usable answer, and every refusal costs
// a repair retry.
export const PlanResearchOutputSchema = z.strictObject({
  thinking: Thinking,
  subgoals: z
    .array(z.strictObject({ id: KebabId, label: z.string().min(1).max(200) }))
    .min(1),
  queries: z
    .array(z.strictObject({ subgoal: KebabId, q: z.string().min(2).max(200) }))
    .min(1),
});
export type PlanResearchOutput = z.infer<typeof PlanResearchOutputSchema>;

export const PLAN_RESEARCH_TOOL = {
  name: "plan_research",
  description:
    "Record what the plan must cover (subgoals) and the French search queries for each.",
  schema: PlanResearchOutputSchema,
} as const;

// --- check_coverage --------------------------------------------------------

export const CheckCoverageOutputSchema = z.strictObject({
  thinking: Thinking,
  gaps: z.array(
    z.strictObject({ subgoal: z.string(), query: z.string().min(2).max(200) }),
  ),
});
export type CheckCoverageOutput = z.infer<typeof CheckCoverageOutputSchema>;

export const CHECK_COVERAGE_TOOL = {
  name: "check_coverage",
  description:
    "Record the subgoals the passages don't cover, each with a new French search query.",
  schema: CheckCoverageOutputSchema,
} as const;

// --- draft_plan ------------------------------------------------------------

const ClaimSchema = z.strictObject({
  source_id: z.string().min(1).describe("id of the <page> the quote is from"),
  quote: z
    .string()
    .describe("verbatim passage of that page, in its original language"),
});
const QuotedSchema = ClaimSchema.extend({
  text: z.string().min(1).describe("the fact, in the requested language"),
});

export const DraftPlanOutputSchema = z.strictObject({
  thinking: Thinking,
  reasoning_summary: z.string().min(1).max(1000),
  phases: z
    .array(z.strictObject({ id: KebabId, label: z.string().min(1).max(80) }))
    .min(1)
    .max(4),
  steps: z
    .array(
      z.strictObject({
        id: KebabId,
        title: z.string().min(1).max(200),
        summary: z.string().min(1).max(600),
        phase: KebabId,
        after: z.array(KebabId),
        office: z.string().min(1).max(200),
        how: z.enum(["in_person", "online", "post", "phone"]).nullable(),
        deadline: QuotedSchema.nullable(),
        fee: QuotedSchema.nullable(),
        documents: z.array(QuotedSchema).max(5),
        evidence: z.array(ClaimSchema).max(3),
      }),
    )
    .min(1)
    .max(MAX_DRAFT_STEPS),
});
export type DraftPlanOutput = z.infer<typeof DraftPlanOutputSchema>;

export const DRAFT_PLAN_TOOL = {
  name: "draft_plan",
  description:
    "Return the plan's phases and steps, each claim with the id of the page it is from and a verbatim quote.",
  schema: DraftPlanOutputSchema,
} as const;

/** The repair message for what the schema can't express, or null. */
export function checkDraft(out: DraftPlanOutput): string | null {
  const phases = out.phases.map((p) => p.id);
  if (new Set(phases).size !== phases.length) return "phase ids must be unique";
  const ids = out.steps.map((s) => s.id);
  if (new Set(ids).size !== ids.length) return "step ids must be unique";
  const badPhase = out.steps.find((s) => !phases.includes(s.phase));
  if (badPhase) {
    return `step "${badPhase.id}": phase must be one of ${JSON.stringify(phases)}`;
  }
  const badAfter = out.steps.find((s) => s.after.some((a) => !ids.includes(a)));
  if (badAfter) {
    return `step "${badAfter.id}": every "after" id must be another step's id`;
  }
  const unverified = out.steps.filter((s) => s.evidence.length === 0).length;
  if (unverified > 3) return "at most 3 steps may have no evidence";
  try {
    layoutSteps(
      {
        phases: out.phases,
        anchor: null,
        steps: out.steps.map((s) => ({
          id: s.id,
          phase: s.phase,
          after: s.after,
          status: "included" as const,
        })),
      },
      [],
    );
  } catch (err) {
    if (err instanceof LayoutError) {
      return err.reason === "cycle"
        ? "the after links form a cycle: a step can't come after itself"
        : "a step can only come after steps in the same or an earlier phase";
    }
    throw err;
  }
  return null;
}

// --- messages --------------------------------------------------------------

export type DraftRequest = {
  /** The procedure, as the intake understood it. */
  task: string;
  facts: readonly ConfirmedFact[];
  locale?: string;
  /** Today as YYYY-MM-DD. */
  today: string;
};

const factList = (facts: readonly ConfirmedFact[]) =>
  facts.map((f) => ({ id: f.id, value: f.value }));

/** A block's closing tag can't appear in its content. */
const fence = (text: string, tag: string) =>
  text.replace(new RegExp(`</${tag}`, "gi"), `< /${tag}`);

const escapeAttr = (s: string) =>
  s.replace(/[<>"&]/g, (c) => `&#${c.charCodeAt(0)};`);

export function buildResearchMessages(
  prompt: Prompt,
  req: DraftRequest,
): ChatMessage[] {
  return [
    { role: "system", content: prompt.text },
    {
      role: "user",
      content: [
        `<request>\n${canonicalJson({ procedure: req.task, language: language(req.locale), canton: "VD" })}\n</request>`,
        `<facts>\n${canonicalJson(factList(req.facts))}\n</facts>`,
      ].join("\n\n"),
    },
  ];
}

export function buildCoverageMessages(
  prompt: Prompt,
  subgoals: PlanResearchOutput["subgoals"],
  passages: readonly Passage[],
  pages: ReadonlyMap<string, Pick<CorpusPage, "title">>,
): ChatMessage[] {
  const blocks = passages.map(
    (p) =>
      `<passage page="${escapeAttr(p.pageId)}" title="${escapeAttr(pages.get(p.pageId)?.title ?? "")}">\n` +
      `${fence(p.text.slice(0, COVERAGE_PASSAGE_CHARS), "passage")}\n</passage>`,
  );
  return [
    { role: "system", content: prompt.text },
    {
      role: "user",
      content: [
        `<subgoals>\n${canonicalJson(subgoals)}\n</subgoals>`,
        ...(blocks.length > 0 ? blocks : ["(no passages found)"]),
      ].join("\n\n"),
    },
  ];
}

/**
 * The draft_plan messages: the request, the facts and, per page, the
 * passages found (or its start, for a page read from the web). Nothing that
 * changes between identical requests, so a recorded answer replays.
 */
export function buildDraftMessages(
  prompt: Prompt,
  req: DraftRequest,
  subgoals: PlanResearchOutput["subgoals"],
  pages: readonly { page: CorpusPage; excerpt: string }[],
): ChatMessage[] {
  const request = {
    procedure: req.task,
    language: language(req.locale),
    today: req.today,
    canton: "VD",
    subgoals: subgoals.map((s) => s.label),
  };
  const blocks = pages.map(
    ({ page, excerpt }) =>
      `<page id="${escapeAttr(page.id)}" title="${escapeAttr(page.title)}" url="${escapeAttr(page.url)}">\n` +
      `${fence(excerpt.slice(0, DRAFT_PAGE_CHARS), "page")}\n</page>`,
  );
  return [
    { role: "system", content: prompt.text },
    {
      role: "user",
      content: [
        `<request>\n${canonicalJson(request)}\n</request>`,
        `<facts>\n${canonicalJson(factList(req.facts))}\n</facts>`,
        ...blocks,
      ].join("\n\n"),
    },
  ];
}

// --- quote check -----------------------------------------------------------

export type VerifiedDraft = {
  phases: { id: string; label: string }[];
  /** The reasoning summary without figures (it is not quote-checked). */
  reasoningSummary: string;
  steps: DraftedStep[];
  layout: PlanLayout;
  droppedClaims: number;
};

/**
 * The draft after the quote check, with ids made safe and unique and the
 * layout from the engine's layoutSteps. Pure.
 */
export function verifyDraft(
  out: DraftPlanOutput,
  pages: readonly Pick<CorpusPage, "id" | "text">[],
): VerifiedDraft {
  const snapshots = Object.fromEntries(pages.map((p) => [p.id, p.text]));
  const taken = new Set<string>();
  const idMap = new Map<string, string>();
  for (const raw of out.steps) {
    const base = communeSlug(raw.id).slice(0, 60) || "step";
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    taken.add(id);
    idMap.set(raw.id, id);
  }
  const phaseMap = new Map(
    out.phases.map((p, i) => [p.id, communeSlug(p.id) || `phase-${i + 1}`]),
  );

  let droppedClaims = 0;
  const steps = out.steps.map((raw): DraftedStep => {
    const evidence = verifyQuotes(raw.evidence, snapshots);
    const details = [raw.deadline, raw.fee].filter((c) => c !== null);
    // The pages read for this plan that the step's claims cite, verified
    // evidence first: the board cites them even when a quote didn't match
    // word for word, so the user can check the step where it came from.
    const sources = [
      ...new Set(
        [...evidence.kept, ...raw.evidence, ...raw.documents, ...details]
          .map((c) => c.source_id)
          .filter((id) => Object.hasOwn(snapshots, id)),
      ),
    ];
    const base = {
      id: idMap.get(raw.id)!,
      title: raw.title,
      summary: figureFreeSummary(raw.summary, raw.title),
      phase: phaseMap.get(raw.phase)!,
      after: raw.after.map((a) => idMap.get(a)!),
      office: raw.office,
      how: raw.how,
      sources,
    };
    if (evidence.kept.length === 0) {
      // No quote matched word for word: the step keeps the pages it was
      // written from (to check there) but none of the claims it made.
      const dropped =
        raw.evidence.length + raw.documents.length + details.length;
      droppedClaims += dropped;
      return DraftedStepSchema.parse({
        ...base,
        deadline: null,
        fee: null,
        documents: [],
        evidence: [],
        droppedClaims: dropped,
      });
    }
    // Deadline, fee and documents only from the pages that show this step
    // applies: the same figure elsewhere may belong to another procedure.
    const cited = new Set(evidence.kept.map((c) => c.source_id));
    const ownPages = Object.fromEntries(
      Object.entries(snapshots).filter(([id]) => cited.has(id)),
    );
    const documents = verifyQuotes(raw.documents, ownPages);
    const quoted = verifyQuotes(details, ownPages);
    const kept = new Set(quoted.kept);
    const dropped =
      evidence.dropped.length +
      documents.dropped.length +
      quoted.dropped.length;
    droppedClaims += dropped;
    return DraftedStepSchema.parse({
      ...base,
      deadline: raw.deadline && kept.has(raw.deadline) ? raw.deadline : null,
      fee: raw.fee && kept.has(raw.fee) ? raw.fee : null,
      documents: documents.kept,
      evidence: evidence.kept,
      droppedClaims: dropped,
    });
  });

  const phases = out.phases.map((p) => ({
    id: phaseMap.get(p.id)!,
    label: p.label,
  }));
  const layout = layoutSteps(
    {
      phases,
      anchor: null,
      steps: steps.map((s) => ({
        id: s.id,
        phase: s.phase,
        after: s.after,
        status: s.evidence.length > 0 ? "included" : "undecidable",
      })),
    },
    [],
  );
  return {
    phases,
    reasoningSummary: figureFreeSummary(
      out.reasoning_summary,
      out.phases.map((p) => p.label).join(" → "),
    ),
    steps,
    layout,
    droppedClaims,
  };
}

// --- check_evidence --------------------------------------------------------

export const CheckEvidenceOutputSchema = z.strictObject({
  thinking: Thinking,
  unrelated: z.array(z.string()),
});

export const CHECK_EVIDENCE_TOOL = {
  name: "check_evidence",
  description:
    "Record the ids of the quotes that are about a different procedure than their step.",
  schema: CheckEvidenceOutputSchema,
} as const;

/** Id of a step's evidence claim in check_evidence: "<stepId>#<index>". */
export const claimId = (stepId: string, index: number) => `${stepId}#${index}`;

export function buildEvidenceMessages(
  prompt: Prompt,
  task: string,
  steps: readonly DraftedStep[],
): ChatMessage[] {
  const blocks = steps
    .filter((s) => s.evidence.length > 0)
    .map(
      (s) =>
        `<step id="${escapeAttr(s.id)}">\n${fence(`${s.title}\n${s.summary}`, "step")}\n` +
        s.evidence
          .map(
            (c, i) =>
              `<quote id="${escapeAttr(claimId(s.id, i))}">${fence(c.quote, "quote")}</quote>`,
          )
          .join("\n") +
        "\n</step>",
    );
  return [
    { role: "system", content: prompt.text },
    {
      role: "user",
      content: [
        `<request>\n${canonicalJson({ procedure: task })}\n</request>`,
        ...blocks,
      ].join("\n\n"),
    },
  ];
}

/**
 * The draft without the evidence judged to be about another procedure
 * (anything not listed stays: the check removes clear mistakes, it doesn't
 * second-guess the rest). A step that keeps some evidence keeps only the
 * details from pages its evidence still cites; a step left with none loses
 * its deadline, fee and documents. A page whose every claim was removed is
 * no longer cited. The layout is computed again. Pure.
 */
export function applyEvidenceCheck(
  draft: VerifiedDraft,
  unrelated: ReadonlySet<string>,
): VerifiedDraft {
  let removed = 0;
  const steps = draft.steps.map((step): DraftedStep => {
    const evidence = step.evidence.filter(
      (_, i) => !unrelated.has(claimId(step.id, i)),
    );
    if (evidence.length === step.evidence.length) return step;
    const pages = new Set(evidence.map((c) => c.source_id));
    const keep = <C extends { source_id: string }>(c: C | null) =>
      c && pages.has(c.source_id) ? c : null;
    const documents = step.documents.filter((d) => pages.has(d.source_id));
    const deadline = keep(step.deadline);
    const fee = keep(step.fee);
    const dropped =
      step.evidence.length -
      evidence.length +
      (step.documents.length - documents.length) +
      (step.deadline && !deadline ? 1 : 0) +
      (step.fee && !fee ? 1 : 0);
    removed += dropped;
    const removedPages = new Set(
      step.evidence
        .filter((c) => !evidence.includes(c))
        .map((c) => c.source_id)
        .filter((id) => !pages.has(id)),
    );
    return DraftedStepSchema.parse({
      ...step,
      evidence,
      documents,
      deadline,
      fee,
      sources: step.sources.filter((id) => !removedPages.has(id)),
      droppedClaims: step.droppedClaims + dropped,
    });
  });
  const layout = layoutSteps(
    {
      phases: draft.phases,
      anchor: null,
      steps: steps.map((s) => ({
        id: s.id,
        phase: s.phase,
        after: s.after,
        status: s.evidence.length > 0 ? "included" : "undecidable",
      })),
    },
    [],
  );
  return {
    ...draft,
    steps,
    layout,
    droppedClaims: draft.droppedClaims + removed,
  };
}
