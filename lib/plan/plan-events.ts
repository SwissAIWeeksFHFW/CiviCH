// Co-authored-by: Claude Code <noreply@anthropic.com>
// The /api/plan pipeline up to the layout (ARCHITECTURE.md section 5, stages
// 5–6): lock the confirmed facts, load the pack, evaluate every step, lay out
// the board, with the pack's details for the steps it decides (#141). Plan
// structure comes from the engine only (non-negotiable 5).
// After layout_ready come the commune steps (stage 7c, #186): for the
// commune left and the one moved to, the steps Apertus generated from their
// official pages, one commune_steps event each. They are extra steps; the
// engine's steps stay as they are. Card text (explain_steps, #73) and the
// run record (#79) are not part of this module yet. Requests without a pack
// go to the AI-drafted tier (lib/plan/draft-events.ts, #78).
//
// startPlan checks what can fail before any event is sent (unconfirmed facts,
// unknown pack), so the route can still answer with an HTTP error. Once
// streaming, every event is parsed with PlanEventSchema before it is yielded.
import { evaluate, layout } from "@/lib/engine";
import { invalidFacts } from "@/lib/intake/validate-fact";
import { factsHash } from "@/lib/run-record/manifest";
import {
  type CommuneSteps,
  ConfirmedFactSchema,
  type ConfirmedFact,
  type Evaluation,
  type LoadedPack,
  type Pack,
  type PlanDetails,
  PlanDetailsSchema,
  type PlanEvent,
  PlanEventSchema,
  type PlanRequest,
  StepDetailSchema,
} from "@/lib/schemas";
import { type CommuneStepsContext, communesOfMove } from "./commune-steps";
import { aiDraftedEvents, type DraftDeps } from "./draft-events";

export type PlanDeps = {
  /** Loads a pack; throws PackLoadError (`unknown_pack`) if there is none. */
  loadPack(id: string): Promise<LoadedPack>;
  /**
   * One commune's generated steps (lib/plan/commune-steps.ts); never throws
   * for a commune that can't be read. Without it the plan has no commune
   * steps.
   */
  communeSteps?(
    commune: string,
    role: "from" | "to",
    ctx: CommuneStepsContext,
  ): Promise<CommuneSteps>;
<<<<<<< HEAD
  /**
   * The AI-drafted tier (lib/plan/draft-events.ts), for requests without a
   * pack. Without it such a request gets AI_DRAFTED_UNAVAILABLE.
   */
  draft?: DraftDeps;
=======
  /** Today as YYYY-MM-DD, for the fact checks; defaults to the clock. */
  today?: string;
>>>>>>> cad0608 (fix(intake): validate facts in one shared module)
};

/** A fact in the request is not confirmed (422 `facts_unconfirmed`). */
export class FactsUnconfirmedError extends Error {
  constructor() {
    super("facts must be confirmed");
    this.name = "FactsUnconfirmedError";
  }
}

<<<<<<< HEAD
/** Fixed text: the server was started without the AI-drafted tier. */
=======
/**
 * A fact's value can't be used (400 `invalid_request`, #194): a commune
 * outside Vaud, a value of the wrong type. Carries only fact ids.
 */
export class InvalidFactsError extends Error {
  constructor(readonly factIds: readonly string[]) {
    super("facts are invalid");
    this.name = "InvalidFactsError";
  }
}

/** Fixed text: the AI-drafted tier (#78) is not built yet. */
>>>>>>> cad0608 (fix(intake): validate facts in one shared module)
export const AI_DRAFTED_UNAVAILABLE =
  "Plans for procedures without checked rules are not available yet.";

/**
 * Validate the request and load its pack, then return the event stream.
 * Throws FactsUnconfirmedError, InvalidFactsError or the loader's error
 * before any event.
 */
export async function startPlan(
  req: PlanRequest,
  deps: PlanDeps,
): Promise<AsyncGenerator<PlanEvent>> {
  const parsed = ConfirmedFactSchema.array().safeParse(req.facts);
  if (!parsed.success) throw new FactsUnconfirmedError();
  const facts = parsed.data;

  if (req.packId === null) {
    return deps.draft
      ? aiDraftedEvents(req, facts, deps.draft)
      : unavailableEvents(facts);
  }
  const loaded = await deps.loadPack(req.packId);
  const today = deps.today ?? new Date().toISOString().slice(0, 10);
  const invalid = invalidFacts(loaded.pack.facts, facts, today);
  if (invalid.length > 0) throw new InvalidFactsError(invalid);
  return ruleCheckedEvents(facts, loaded, deps);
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
  deps: PlanDeps,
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
    details: planDetails(pack, evaluation),
  });

  if (!deps.communeSteps) return;
  const ctx: CommuneStepsContext = {
    facts,
    phases: pack.phases.map((p) => p.id),
    // The steps already in the plan, so Apertus doesn't repeat them.
    planSteps: Object.fromEntries(
      evaluation.decisions
        .filter((d) => d.status !== "excluded")
        .map((d) => [
          d.stepId,
          pack.steps.find((s) => s.id === d.stepId)?.title ?? d.stepId,
        ]),
    ),
  };
  // Both communes are read at once; their events keep the move's order.
  const pending = communesOfMove(facts).map(({ commune, role }) =>
    deps.communeSteps!(commune, role, ctx),
  );
  // A rejection is handled when its turn comes; none goes unhandled meanwhile.
  for (const p of pending) p.catch(() => undefined);
  for (const p of pending) {
    yield event({ type: "commune_steps", commune: await p });
  }
}

/**
 * What the board renders for the steps the plan decides (#141): each pack
 * step without its rule and dependencies, the offices those steps name and
 * the sources they cite, in pack order.
 */
export function planDetails(pack: Pack, evaluation: Evaluation): PlanDetails {
  const decided = new Set(evaluation.decisions.map((d) => d.stepId));
  const steps = Object.fromEntries(
    pack.steps
      .filter((step) => decided.has(step.id))
      .map((step) => [
        step.id,
        StepDetailSchema.parse(
          Object.fromEntries(
            Object.entries(step).filter(
              ([key]) => key !== "applies_if" && key !== "after",
            ),
          ),
        ),
      ]),
  );
  const named = new Set(Object.values(steps).map((s) => s.office));
  const cited = new Set(Object.values(steps).flatMap((s) => s.sources));
  return PlanDetailsSchema.parse({
    steps,
    offices: Object.fromEntries(
      Object.entries(pack.offices).filter(([id]) => named.has(id)),
    ),
    sources: pack.sources.filter((s) => cited.has(s.id)),
  });
}

async function* unavailableEvents(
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
