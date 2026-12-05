// Co-authored-by: Claude Code <noreply@anthropic.com>
// The /api/plan pipeline up to the board layout (ARCHITECTURE.md sections 3
// and 6): lock the confirmed facts, load the pack, let the rules engine decide
// and lay out the steps, and stream each stage as a validated PlanEvent.
// Stateless: everything comes from the request and the immutable pack files.
import "server-only";
import { z } from "zod";
import { evaluate, layout, loadPack, PackLoadError } from "@/lib/engine";
import { factsHash, RunRecordError } from "@/lib/run-record/manifest";
import {
  CardTextSchema,
  FactSchema,
  PackIdSchema,
  PlanDetailsSchema,
  PlanEventSchema,
  StepDetailSchema,
  type ConfirmedFact,
  type ErrorCode,
  type Evaluation,
  type LoadedPack,
  type Pack,
  type PlanDetails,
  type PlanEvent,
} from "@/lib/schemas";

/** Longest procedure description accepted (same cap as an intake message). */
export const PROCEDURE_TEXT_MAX = 2000;
/** Most facts in one request; a pack has far fewer. */
export const PLAN_FACTS_MAX = 200;
/** Most cached cards in one request; a pack has far fewer steps. */
export const PLAN_CARDS_MAX = 200;

/**
 * The request body from ARCHITECTURE.md section 6. Kept here until it moves to
 * lib/schemas in its own schema PR (AGENTS.md section 2).
 */
export const PlanRequestSchema = z.strictObject({
  /** null: no pack matched, the AI-drafted tier. */
  packId: PackIdSchema.nullable(),
  procedure: z.string().max(PROCEDURE_TEXT_MAX),
  /** All confirmed; an unconfirmed fact is refused with facts_unconfirmed. */
  facts: z.array(FactSchema).max(PLAN_FACTS_MAX),
  /** Signed cards from an earlier plan; used once card_explained is wired. */
  cachedCards: z.array(CardTextSchema).max(PLAN_CARDS_MAX).optional(),
  locale: z.string().min(2).max(35).optional(),
});
export type PlanRequest = z.infer<typeof PlanRequestSchema>;

/** Loads a pack by id; throws PackLoadError ("unknown_pack" when absent). */
export type PackLoader = (id: string) => Promise<LoadedPack>;

/**
 * Loads each pack once per server process: packs are immutable files, so the
 * cache holds no request data. A failed load is not cached.
 */
export function cachedPackLoader(packsDir?: string): PackLoader {
  const loaded = new Map<string, Promise<LoadedPack>>();
  return (id) => {
    let pack = loaded.get(id);
    if (!pack) {
      pack = loadPack(id, { packsDir });
      loaded.set(id, pack);
      pack.catch(() => loaded.delete(id));
    }
    return pack;
  };
}

/** A request refused before streaming starts, as an HTTP error response. */
export type PlanRefusal = {
  ok: false;
  status: number;
  code: ErrorCode;
  message: string;
};

export type PreparedPlan = {
  ok: true;
  events: AsyncGenerator<PlanEvent, void, undefined>;
};

/**
 * Checks what can be refused with a status code (unconfirmed or repeated
 * facts, unknown pack) and returns the event stream for the rest. Errors after
 * this point arrive as an `error` event, because the 200 is already sent.
 */
export async function preparePlan(
  request: PlanRequest,
  loadPackById: PackLoader,
): Promise<PlanRefusal | PreparedPlan> {
  // Non-negotiable 3: model output is a proposal until the user confirms it,
  // so an unconfirmed fact never reaches the rules.
  if (!request.facts.every((fact) => fact.confirmed)) {
    return refusal(
      422,
      "facts_unconfirmed",
      "Every fact must be confirmed before a plan is built.",
    );
  }
  const facts = request.facts as ConfirmedFact[];

  let hash: string;
  try {
    hash = factsHash(facts);
  } catch (err) {
    if (err instanceof RunRecordError) {
      return refusal(400, "invalid_request", "Each fact may appear only once.");
    }
    throw err;
  }

  let loaded: LoadedPack | null = null;
  if (request.packId !== null) {
    try {
      loaded = await loadPackById(request.packId);
    } catch (err) {
      if (err instanceof PackLoadError && err.errorCode === "unknown_pack") {
        return refusal(404, "unknown_pack", "There is no such procedure pack.");
      }
      throw err;
    }
  }

  return { ok: true, events: planEvents(facts, hash, loaded) };
}

async function* planEvents(
  facts: readonly ConfirmedFact[],
  hash: string,
  loaded: LoadedPack | null,
): AsyncGenerator<PlanEvent, void, undefined> {
  yield event({ type: "facts_locked", factsHash: hash, count: facts.length });

  if (loaded === null) {
    yield event({
      type: "pack_loaded",
      pack: null,
      tier: "ai_drafted",
      sourceCount: 0,
    });
    // TODO(#78): draft_plan builds the AI-drafted plan here; until then the
    // stream ends with an error instead of an unlabelled guess.
    yield event({
      type: "error",
      code: "unknown_pack",
      message: "Plans for procedures without a pack are not available yet.",
    });
    return;
  }

  const { pack, packHash } = loaded;
  yield event({
    type: "pack_loaded",
    pack: { id: pack.id, version: pack.version, sha256: packHash },
    tier: "rule_checked",
    sourceCount: pack.sources.length,
  });

  // Non-negotiable 5: the steps, their order and their dates come from here,
  // never from the model.
  const evaluation = evaluate(pack, facts);
  yield event({ type: "rules_evaluated", evaluation });

  yield event({
    type: "layout_ready",
    layout: layout(pack, evaluation, facts),
    titles: stepTitles(pack, evaluation),
    details: planDetails(pack, evaluation),
  });

  // TODO(#73, draft PR #160): explain_steps seam. For each step in the layout,
  // reuse a valid entry of request.cachedCards or ask Apertus for its card
  // text, verify the quotes against loaded.snapshots, and yield
  //   { type: "card_explained", card, cached }
  // per step. Then build the manifest (buildManifest in
  // lib/run-record/manifest.ts) and yield runRecordReadyEvent(manifest).
}

/** Step id → pack title, for every step the engine decided. */
function stepTitles(
  pack: Pack,
  evaluation: Evaluation,
): Record<string, string> {
  const steps = new Map(pack.steps.map((s) => [s.id, s]));
  return Object.fromEntries(
    evaluation.decisions.flatMap((d) => {
      const step = steps.get(d.stepId);
      return step ? [[d.stepId, step.title]] : [];
    }),
  );
}

/**
 * The pack data the board renders: each decided step without its rule and
 * dependencies, the offices those steps name and the sources they cite (in
 * pack order).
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

/** Every event is parsed before it leaves the server (AGENTS.md section 6). */
function event(value: PlanEvent): PlanEvent {
  return PlanEventSchema.parse(value);
}

function refusal(
  status: number,
  code: ErrorCode,
  message: string,
): PlanRefusal {
  return { ok: false, status, code, message };
}
