// Co-authored-by: Claude Code <noreply@anthropic.com>
// The board's side of the /api/plan stream (ARCHITECTURE.md section 5):
// fold PlanEvents into what the board shows. layout_ready brings the outline
// cards (titles, phases, due dates) and the pack's step details (fees,
// offices, documents; #141); card_explained (#73) fills in their text;
// commune_steps (#186) brings each commune's generated steps. Without a pack
// (#78), research events say what Apertus is reading and draft_ready brings
// the AI-drafted steps.
// Pure: the fetch lives in plan-api.ts, the effect in use-plan-stream.ts.
import { format } from "@/lib/i18n/format";
import { messages } from "@/lib/i18n/messages";
import type {
  AiDraft,
  CardText,
  CommuneSteps,
  ErrorCode,
  Evaluation,
  PlanDetails,
  PlanEvent,
  PlanLayout,
  ResearchStage,
} from "@/lib/schemas";

/** An API error code, or what went wrong before one could be read. */
export type PlanFailure = ErrorCode | "network" | "invalid_response";

export type PlanStreamState = {
  /**
   * loading: request sent, no layout yet. outline: layout shown, card text
   * may still come. ready: the stream ended. failed: see `failure`.
   */
  status: "loading" | "outline" | "ready" | "failed";
  /** facts_locked: how many confirmed facts the plan uses. */
  factCount: number | null;
  evaluation: Evaluation | null;
  layout: PlanLayout | null;
  /** Step id → pack title, for outline cards. */
  titles: Readonly<Record<string, string>>;
  /** Pack step details, offices and sources (#141); null before layout_ready. */
  details: PlanDetails | null;
  /** Step id → Apertus card text, as it arrives. */
  cards: Readonly<Record<string, CardText>>;
  /** Generated steps of the commune left and the one moved to (#186). */
  communes: Readonly<Partial<Record<CommuneSteps["role"], CommuneSteps>>>;
  /** AI-drafted tier: the research stage running, and pages found so far. */
  research: { stage: ResearchStage; sources: number } | null;
  /** AI-drafted tier: the drafted steps, quotes checked (#78). */
  draft: AiDraft | null;
  failure: PlanFailure | null;
};

export const initialPlanStream: PlanStreamState = {
  status: "loading",
  factCount: null,
  evaluation: null,
  layout: null,
  titles: {},
  details: null,
  cards: {},
  communes: {},
  research: null,
  draft: null,
  failure: null,
};

export type PlanStreamAction =
  | { type: "start" }
  | { type: "event"; event: PlanEvent }
  /** The stream ended without an error event. */
  | { type: "end" }
  | { type: "failed"; failure: PlanFailure };

export function planStreamReducer(
  state: PlanStreamState,
  action: PlanStreamAction,
): PlanStreamState {
  switch (action.type) {
    case "start":
      return initialPlanStream;
    case "failed":
      return { ...state, status: "failed", failure: action.failure };
    case "end":
      // A stream that ends before the layout has nothing to show.
      if (state.status === "failed") return state;
      return state.layout
        ? { ...state, status: "ready" }
        : { ...state, status: "failed", failure: "invalid_response" };
    case "event":
      return applyEvent(state, action.event);
  }
}

function applyEvent(state: PlanStreamState, e: PlanEvent): PlanStreamState {
  switch (e.type) {
    case "facts_locked":
      return { ...state, factCount: e.count };
    case "rules_evaluated":
      return { ...state, evaluation: e.evaluation };
    case "layout_ready":
      return {
        ...state,
        status: "outline",
        layout: e.layout,
        titles: e.titles,
        details: e.details,
      };
    case "card_explained":
      return { ...state, cards: { ...state.cards, [e.card.stepId]: e.card } };
    case "error":
      // Layout already shown stays valid when explanation fails (section 5).
      return { ...state, status: "failed", failure: e.code };
    case "commune_steps":
      return {
        ...state,
        communes: { ...state.communes, [e.commune.role]: e.commune },
      };
    case "research":
      return { ...state, research: { stage: e.stage, sources: e.sources } };
    case "draft_ready":
      return { ...state, draft: e.draft };
    case "pack_loaded":
    case "run_record_ready":
      return state;
  }
}

const t = messages.plan.stream;

/** "8 facts confirmed · 9 steps apply · writing the details…" */
export function streamStatus(state: PlanStreamState): string {
  if (state.status === "failed") {
    return state.failure === "unknown_pack" ? t.unknownPack : t.error;
  }
  const parts: string[] = [];
  if (state.factCount !== null) {
    parts.push(
      state.factCount === 1
        ? t.factsLockedOne
        : format(t.factsLocked, { n: String(state.factCount) }),
    );
  }
  if (state.layout) {
    const n = state.layout.nodes.length;
    parts.push(
      n === 1 ? t.stepsApplyOne : format(t.stepsApply, { n: String(n) }),
    );
  }
  if (state.status === "loading") parts.push(researchStatus(state.research));
  // A drafted plan has no card text still to come.
  if (state.status === "outline" && !state.draft) parts.push(t.explaining);
  return parts.join(" · ");
}

/** What the AI-drafted tier is reading, or "Building your plan…". */
function researchStatus(research: PlanStreamState["research"]): string {
  if (!research) return t.loading;
  switch (research.stage) {
    case "known_sources":
      return t.researchKnown;
    case "web":
      return t.researchWeb;
    case "drafting":
      return research.sources === 1
        ? t.researchDraftingOne
        : format(t.researchDrafting, { n: String(research.sources) });
  }
}
