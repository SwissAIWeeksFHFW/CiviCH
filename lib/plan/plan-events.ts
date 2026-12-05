// Co-authored-by: Claude Code <noreply@anthropic.com>
// The /api/plan pipeline up to the layout (ARCHITECTURE.md section 5, stages
// 5–6): lock the confirmed facts, load the pack, evaluate every step, lay out
// the board. Plan structure comes from the engine only (non-negotiable 5).
// Card text (explain_steps, #73) and the run record (#79) come after
// layout_ready and are not part of this module yet.
//
// startPlan checks what can fail before any event is sent (unconfirmed facts,
// unknown pack), so the route can still answer with an HTTP error. Once
// streaming, every event is parsed with PlanEventSchema before it is yielded.
import { evaluate, layout } from "@/lib/engine";
import { factsHash } from "@/lib/run-record/manifest";
import {
  ConfirmedFactSchema,
  type ConfirmedFact,
  type LoadedPack,
  type PlanEvent,
  PlanEventSchema,
  type PlanRequest,
} from "@/lib/schemas";

export type PlanDeps = {
  /** Loads a pack; throws PackLoadError (`unknown_pack`) if there is none. */
  loadPack(id: string): Promise<LoadedPack>;
};

/** A fact in the request is not confirmed (422 `facts_unconfirmed`). */
export class FactsUnconfirmedError extends Error {
  constructor() {
    super("facts must be confirmed");
    this.name = "FactsUnconfirmedError";
  }
}

/** Fixed text: the AI-drafted tier (#78) is not built yet. */
export const AI_DRAFTED_UNAVAILABLE =
  "Plans for procedures without checked rules are not available yet.";

/**
 * Validate the request and load its pack, then return the event stream.
 * Throws FactsUnconfirmedError or the loader's error before any event.
 */
export async function startPlan(
  req: PlanRequest,
  deps: PlanDeps,
): Promise<AsyncGenerator<PlanEvent>> {
  const parsed = ConfirmedFactSchema.array().safeParse(req.facts);
  if (!parsed.success) throw new FactsUnconfirmedError();
  const facts = parsed.data;

  if (req.packId === null) return aiDraftedEvents(facts);
  const loaded = await deps.loadPack(req.packId);
  return ruleCheckedEvents(facts, loaded);
}

const event = (e: PlanEvent): PlanEvent => PlanEventSchema.parse(e);

const factsLocked = (facts: readonly ConfirmedFact[]) =>
  event({
    type: "facts_locked",
    factsHash: factsHash(facts),
    count: facts.length,
  });

async function* ruleCheckedEvents(
  facts: readonly ConfirmedFact[],
  { pack, packHash }: LoadedPack,
): AsyncGenerator<PlanEvent> {
  yield factsLocked(facts);
  yield event({
    type: "pack_loaded",
    pack: { id: pack.id, version: pack.version, sha256: packHash },
    tier: "rule_checked",
    sourceCount: pack.sources.length,
  });

  const evaluation = evaluate(pack, facts);
  yield event({ type: "rules_evaluated", evaluation });

  yield event({
    type: "layout_ready",
    layout: layout(pack, evaluation, facts),
    // Every step, so outlines and "Not needed for you" both have a title.
    titles: Object.fromEntries(pack.steps.map((s) => [s.id, s.title])),
  });
}

async function* aiDraftedEvents(
  facts: readonly ConfirmedFact[],
): AsyncGenerator<PlanEvent> {
  yield factsLocked(facts);
  yield event({
    type: "pack_loaded",
    pack: null,
    tier: "ai_drafted",
    sourceCount: 0,
  });
  yield event({
    type: "error",
    code: "internal_error",
    message: AI_DRAFTED_UNAVAILABLE,
  });
}
