// Co-authored-by: Claude Code <noreply@anthropic.com>
import {
  CardTextSchema,
  ConfirmedFactSchema,
  DraftPlanSchema,
  EvaluationSchema,
  PlanEventSchema,
  PlanLayoutSchema,
  RunManifestSchema,
  type CardText,
  type ConfirmedFact,
  type DraftPlan,
  type Evaluation,
  type LoadedPack,
  type PlanEvent,
  type PlanLayout,
  type PlanResult,
  type RunManifest,
} from "@/lib/schemas";
import { canonicalJson, sha256 } from "./canonical";

/** A versioned prompt file (lib/apertus/prompts/<id>.v<version>.md) as read from disk. */
export type PromptFile = { id: string; version: string; text: string };

/**
 * Everything a run record is built from (ARCHITECTURE.md section 9). The
 * caller supplies the clock and ids (`runId`, `createdAt`), so the same input
 * always yields a byte-identical record.
 */
export type ManifestInput = {
  runId: string;
  /** ISO date-time with offset, e.g. "2027-02-10T09:30:00Z". */
  createdAt: string;
  app: RunManifest["app"];
  /** From config (APERTUS_MODEL, provider, weights revision) plus the settings used. */
  model: RunManifest["model"];
  prompts: readonly PromptFile[];
  /** null in the AI-drafted tier. */
  pack: LoadedPack | null;
  /** Confirmed facts only; anything else on a fact object is dropped. */
  facts: readonly ConfirmedFact[];
  plan: Pick<PlanResult, "evaluation" | "draft" | "layout" | "cards">;
  /** Step ids whose cards were reused from the client cache. */
  cachedCards: readonly string[];
};

export type RunRecordErrorReason =
  | "tier_mismatch"
  | "duplicate_fact"
  | "duplicate_prompt"
  | "card_key_mismatch"
  | "unknown_cached_card";

/** Thrown when the inputs cannot form a consistent run record. Messages carry ids only, never values. */
export class RunRecordError extends Error {
  constructor(
    readonly reason: RunRecordErrorReason,
    message: string,
  ) {
    super(`run record: ${message}`);
    this.name = "RunRecordError";
  }
}

/**
 * The confirmed facts as recorded: parsed with `ConfirmedFactSchema` (which
 * strips anything but id, value, source and confirmed, so no raw document
 * text or image can ride along) and sorted by id. Throws on an unconfirmed fact.
 */
export function recordedFacts(
  facts: readonly ConfirmedFact[],
): ConfirmedFact[] {
  const parsed = facts.map((fact) => ConfirmedFactSchema.parse(fact));
  parsed.sort((a, b) => compare(a.id, b.id));
  for (let i = 1; i < parsed.length; i++) {
    if (parsed[i]?.id === parsed[i - 1]?.id) {
      throw new RunRecordError(
        "duplicate_fact",
        `fact "${parsed[i]?.id}" appears twice`,
      );
    }
  }
  return parsed;
}

/** sha256 of the canonical JSON of the recorded facts (see `recordedFacts`). */
export function factsHash(facts: readonly ConfirmedFact[]): string {
  return hashJson(recordedFacts(facts));
}

/** Covers evaluation + layout: decisions, phases, lanes, edges, dates. */
export function structureHash(
  evaluation: Evaluation | null,
  layout: PlanLayout,
): string {
  return hashJson({
    evaluation: evaluation === null ? null : EvaluationSchema.parse(evaluation),
    layout: PlanLayoutSchema.parse(layout),
  });
}

/** AI-drafted tier only: pins the model-drafted structure. */
export function draftHash(draft: DraftPlan): string {
  return hashJson(DraftPlanSchema.parse(draft));
}

/** sha256 of one CardText, mac included. */
export function cardHash(card: CardText): string {
  return hashJson(CardTextSchema.parse(card));
}

/** A prompt as pinned in the run record: sha256 of the file text as UTF-8. */
export function promptRef(prompt: PromptFile): RunManifest["prompts"][number] {
  return {
    id: prompt.id,
    version: prompt.version,
    sha256: sha256(prompt.text),
  };
}

/**
 * Builds the run record shipped with every plan. Pure: no clock, no I/O.
 * Lists are sorted so input order never changes the bytes, and the result is
 * validated against `RunManifestSchema`.
 */
export function buildManifest(input: ManifestInput): RunManifest {
  const { pack, plan } = input;
  const tier = pack === null ? "ai_drafted" : "rule_checked";
  checkTier(tier, plan);

  const facts = recordedFacts(input.facts);

  const prompts = input.prompts
    .map(promptRef)
    .sort((a, b) => compare(a.id, b.id) || compare(a.version, b.version));
  for (let i = 1; i < prompts.length; i++) {
    if (prompts[i]?.id === prompts[i - 1]?.id) {
      throw new RunRecordError(
        "duplicate_prompt",
        `prompt "${prompts[i]?.id}" appears in more than one version`,
      );
    }
  }

  const cardHashes: Record<string, string> = {};
  for (const [stepId, card] of Object.entries(plan.cards)) {
    if (card.stepId !== stepId) {
      throw new RunRecordError(
        "card_key_mismatch",
        `card under "${stepId}" is for step "${card.stepId}"`,
      );
    }
    cardHashes[stepId] = cardHash(card);
  }

  const cachedCards = [...new Set(input.cachedCards)].sort(compare);
  for (const stepId of cachedCards) {
    if (!(stepId in cardHashes)) {
      throw new RunRecordError(
        "unknown_cached_card",
        `cached card "${stepId}" is not in the plan`,
      );
    }
  }

  return RunManifestSchema.parse({
    runId: input.runId,
    createdAt: input.createdAt,
    app: input.app,
    tier,
    model: input.model,
    prompts,
    pack:
      pack === null
        ? null
        : {
            id: pack.pack.id,
            version: pack.pack.version,
            sha256: pack.packHash,
          },
    sources:
      pack === null
        ? []
        : pack.pack.sources
            .map(({ id, fetched, sha256: hash }) => ({
              id,
              fetched,
              sha256: hash,
            }))
            .sort((a, b) => compare(a.id, b.id)),
    facts,
    factsHash: hashJson(facts),
    outputs: {
      structureHash: structureHash(plan.evaluation, plan.layout),
      draftHash: plan.draft === null ? undefined : draftHash(plan.draft),
      cardHashes,
      cachedCards,
    },
  } satisfies RunManifest);
}

/** The record as stored and downloaded: canonical JSON, byte-identical for the same input. */
export function runRecordJson(manifest: RunManifest): string {
  return canonicalJson(RunManifestSchema.parse(manifest));
}

/** The last /api/plan stream event. */
export function runRecordReadyEvent(manifest: RunManifest): PlanEvent {
  return PlanEventSchema.parse({ type: "run_record_ready", manifest });
}

function checkTier(
  tier: RunManifest["tier"],
  plan: ManifestInput["plan"],
): void {
  if (
    tier === "rule_checked" &&
    (plan.evaluation === null || plan.draft !== null)
  ) {
    throw new RunRecordError(
      "tier_mismatch",
      "a rule-checked plan needs an evaluation and no draft",
    );
  }
  if (
    tier === "ai_drafted" &&
    (plan.draft === null || plan.evaluation !== null)
  ) {
    throw new RunRecordError(
      "tier_mismatch",
      "an AI-drafted plan needs a draft and no evaluation",
    );
  }
}

function hashJson(value: unknown): string {
  return sha256(canonicalJson(value));
}

/** UTF-16 code-unit order, the same order canonicalJson uses for keys. */
function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
