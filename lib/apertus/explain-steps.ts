// Co-authored-by: Claude Code <noreply@anthropic.com>
// Card text from Apertus (ARCHITECTURE.md section 6, step 7). The engine has
// already decided which steps apply; Apertus only writes the summary,
// conclusion, quoted evidence and tips for those steps (non-negotiable 5).
// Every quote is then checked against its source snapshot (non-negotiable 4),
// the engine's JustificationDraft is completed into a full Justification, and
// the card is signed with the server's card key.
//
// Route wiring (/api/plan) is #68: this module takes its dependencies as
// arguments, so it reads no env and tests need no key.
import "server-only";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { buildJustification } from "@/lib/engine/justification";
import { canonicalJson, sha256 } from "@/lib/run-record/canonical";
import type { PromptFile } from "@/lib/run-record/manifest";
import {
  type CardText,
  CardTextSchema,
  type ConfirmedFact,
  type Evaluation,
  type Fact,
  type LoadedPack,
  type Pack,
  type PlanEvent,
  type Step,
  type StepDecision,
} from "@/lib/schemas";
import type { ToolCall, ToolResult } from "./call-tool";
import { MODEL_SETTINGS } from "./settings";
import type { ChatMessage } from "./transport";
import {
  type CardFlag,
  type SnapshotMap,
  type UnsignedCard,
  verifyCardQuotes,
} from "./verify-quotes";

/** Steps explained in parallel; keeps the hosted endpoint from rate-limiting us. */
export const EXPLAIN_CONCURRENCY = 3;

export const DEFAULT_LOCALE = "en";

const ClaimSchema = z.strictObject({
  source_id: z.string().min(1),
  quote: z.string(),
});

/** What Apertus returns: text only, for step ids it was given. */
export const ExplainStepsOutputSchema = z.strictObject({
  steps: z.array(
    z.strictObject({
      stepId: z.string().min(1),
      summary: z.string().min(1),
      conclusion: z.string().min(1),
      evidence: z.array(ClaimSchema),
      tips: z.array(ClaimSchema.extend({ text: z.string().min(1) })),
    }),
  ),
});
export type ExplainStepsOutput = z.infer<typeof ExplainStepsOutputSchema>;

export const EXPLAIN_STEPS_TOOL = {
  name: "explain_steps",
  description:
    "Write the card text for each given step: a summary, a conclusion, " +
    "verbatim evidence quotes and optional tips, each quote with its source id.",
  schema: ExplainStepsOutputSchema,
} as const;

export type CallTool = <S extends z.ZodType>(
  req: ToolCall<S>,
) => Promise<ToolResult<z.output<S>>>;

/** The versioned explain prompt (AGENTS.md: prompts are files, never edited in place). */
export function loadExplainPrompt(): PromptFile {
  const file = path.join(process.cwd(), "lib/apertus/prompts/explain.v1.md");
  return { id: "explain", version: "v1", text: readFileSync(file, "utf8") };
}

/**
 * The explain input for one step (ARCHITECTURE.md section 5): what the card
 * text may depend on. Its canonical JSON is hashed into the cache key, so it
 * holds only the facts the step's rule read, plus the deadline's anchor fact.
 */
export type ExplainInput = {
  stepId: string;
  status: "included" | "undecidable";
  rule: { id: string; expr: string; result: boolean | null };
  missing: string[];
  facts: Fact[];
  locale: string;
};

export function buildExplainInput(
  pack: Pack,
  decision: StepDecision,
  facts: readonly ConfirmedFact[],
  locale: string = DEFAULT_LOCALE,
): ExplainInput {
  if (decision.status === "excluded") {
    throw new Error(`step "${decision.stepId}" is excluded and gets no card`);
  }
  const draft = buildJustification(pack, decision);
  const step = pack.steps.find((s) => s.id === decision.stepId);

  const used = [...draft.facts_used];
  const anchorId = step?.deadline?.relative_to;
  if (anchorId !== undefined && !used.some((f) => f.id === anchorId)) {
    const anchor = facts.find((f) => f.id === anchorId);
    if (anchor !== undefined) used.push(anchor);
  }

  return {
    stepId: decision.stepId,
    status: decision.status,
    rule: draft.rule,
    missing: draft.missing ?? [],
    facts: used,
    locale,
  };
}

/** sha256 of everything the card text depends on (ARCHITECTURE.md section 5). */
export function cardCacheKey(args: {
  input: ExplainInput;
  packHash: string;
  promptHash: string;
  model: string;
}): string {
  return sha256(
    canonicalJson({
      explainInput: args.input,
      packHash: args.packHash,
      promptHash: args.promptHash,
      model: args.model,
      settings: MODEL_SETTINGS,
    }),
  );
}

/** Hex HMAC-SHA256 over the canonical JSON of the card without `mac`. */
export function signCard(card: UnsignedCard, cardKey: string): string {
  return createHmac("sha256", cardKey)
    .update(canonicalJson(card))
    .digest("hex");
}

export type ExplainStepsArgs = {
  callTool: CallTool;
  /** CIVICH_CARD_KEY; signs each card so a cached copy can be trusted. */
  cardKey: string;
  /** Requested model id (APERTUS_MODEL), part of the cache key. */
  model: string;
  prompt: PromptFile;
  loaded: LoadedPack;
  evaluation: Evaluation;
  facts: readonly ConfirmedFact[];
  locale?: string;
  signal?: AbortSignal;
  /** IDs and counts only (non-negotiable 2). */
  log?: (entry: ExplainLogEntry) => void;
};

export type ExplainLogEntry = {
  event: "apertus.card_explained";
  stepId: string;
  evidence: number;
  tips: number;
  droppedClaims: number;
};

export type CardExplainedEvent = Extract<PlanEvent, { type: "card_explained" }>;

export type ExplainStepsResult = {
  /** One per included or undecidable step, in evaluation order. */
  cards: CardText[];
  events: CardExplainedEvent[];
  /** Quote-check failures by step id; only steps that lost a claim. */
  flags: Record<string, CardFlag>;
};

/**
 * Explains every included and undecidable step: one Apertus call per step,
 * at most EXPLAIN_CONCURRENCY at a time, results in evaluation order.
 * Excluded steps get no card. Rejects with the first ApertusError.
 */
export async function explainSteps(
  args: ExplainStepsArgs,
): Promise<ExplainStepsResult> {
  const decisions = args.evaluation.decisions.filter(
    (d) => d.status !== "excluded",
  );
  const promptHash = sha256(args.prompt.text);
  const explained = await mapPool(decisions, EXPLAIN_CONCURRENCY, (decision) =>
    explainStep(args, decision, promptHash),
  );

  const flags: Record<string, CardFlag> = {};
  for (const { card, flag } of explained) {
    if (flag !== null) flags[card.stepId] = flag;
  }
  const cards = explained.map((e) => e.card);
  return {
    cards,
    events: cards.map((card) => ({
      type: "card_explained",
      card,
      cached: false,
    })),
    flags,
  };
}

async function explainStep(
  args: ExplainStepsArgs,
  decision: StepDecision,
  promptHash: string,
): Promise<{ card: CardText; flag: CardFlag | null }> {
  const { pack, packHash, snapshots } = args.loaded;
  // Throws JustificationError when the decision is not from this pack.
  const draft = buildJustification(pack, decision);
  const step = pack.steps.find((s) => s.id === decision.stepId)!;
  const input = buildExplainInput(pack, decision, args.facts, args.locale);

  // Only the step's own sources: a quote citing anything else is dropped as
  // unknown_source by the quote check.
  const stepSnapshots: Record<string, string> = {};
  for (const id of step.sources) {
    const text = snapshots[id];
    if (text !== undefined) stepSnapshots[id] = text;
  }

  const { value } = await args.callTool({
    tool: EXPLAIN_STEPS_TOOL,
    messages: buildMessages(args.prompt, pack, step, input, stepSnapshots),
    timeout: "long",
    signal: args.signal,
    check: (out) => checkStepIds(out, [decision.stepId]),
  });
  // checkStepIds guarantees exactly one entry for this step.
  const text = value.steps[0]!;

  const sourceMeta = new Map(draft.sources.map((s) => [s.source_id, s]));
  const placeholder = {
    fetched: draft.sources[0]?.fetched ?? "1970-01-01",
    sha256: "0".repeat(64),
  };
  const unsigned: UnsignedCard = {
    stepId: decision.stepId,
    cacheKey: cardCacheKey({
      input,
      packHash,
      promptHash,
      model: args.model,
    }),
    summary: text.summary,
    why: {
      step_id: draft.step_id,
      facts_used: draft.facts_used,
      rule: draft.rule,
      ...(draft.missing !== undefined && { missing: draft.missing }),
      evidence: text.evidence.map((e) => {
        // A source the step doesn't cite has no metadata; the quote check
        // drops it as unknown_source before it looks at fetched or sha256.
        const meta = sourceMeta.get(e.source_id) ?? placeholder;
        return {
          source_id: e.source_id,
          quote: e.quote,
          fetched: meta.fetched,
          sha256: meta.sha256,
        };
      }),
      conclusion: text.conclusion,
      conclusion_by: "apertus",
      quotes_verified: true,
    },
    tips: text.tips.map((t) => ({
      text: t.text,
      source_id: t.source_id,
      quote: t.quote,
    })),
    flags: { droppedClaims: 0 },
  };

  const verified = verifyCardQuotes(unsigned, stepSnapshots as SnapshotMap);
  const card = CardTextSchema.parse({
    ...verified.card,
    mac: signCard(verified.card, args.cardKey),
  });

  args.log?.({
    event: "apertus.card_explained",
    stepId: card.stepId,
    evidence: card.why.evidence.length,
    tips: card.tips.length,
    droppedClaims: card.flags.droppedClaims,
  });
  return { card, flag: verified.flag };
}

/** The repair message when Apertus adds, drops or reorders steps. Ids only. */
export function checkStepIds(
  out: ExplainStepsOutput,
  expected: readonly string[],
): string | null {
  const got = out.steps.map((s) => s.stepId);
  if (
    got.length === expected.length &&
    got.every((id, i) => id === expected[i])
  ) {
    return null;
  }
  return (
    `steps must contain exactly these step ids, in this order: ` +
    `${JSON.stringify(expected)}; got ${JSON.stringify(got)}`
  );
}

function buildMessages(
  prompt: PromptFile,
  pack: Pack,
  step: Step,
  input: ExplainInput,
  stepSnapshots: Record<string, string>,
): ChatMessage[] {
  const packContext = {
    pack: { id: pack.id, version: pack.version, title: pack.title },
    step,
    office: { id: step.office, ...pack.offices[step.office] },
    sources: pack.sources.filter((s) => step.sources.includes(s.id)),
  };
  const sourceBlocks = Object.entries(stepSnapshots).map(
    ([id, text]) => `<source id="${id}">\n${text}\n</source>`,
  );
  const { facts, ...stepInput } = input;
  return [
    { role: "system", content: prompt.text },
    {
      role: "user",
      content: [
        `<pack>\n${canonicalJson(packContext)}\n</pack>`,
        ...sourceBlocks,
        `<step>\n${canonicalJson(stepInput)}\n</step>`,
        `<facts>\n${canonicalJson(facts)}\n</facts>`,
      ].join("\n\n"),
    },
  ];
}

/** Runs `fn` over `items` with at most `limit` in flight; keeps input order. */
async function mapPool<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]!);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
  return results;
}
