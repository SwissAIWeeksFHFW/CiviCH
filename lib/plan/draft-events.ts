// Co-authored-by: Claude Code <noreply@anthropic.com>
// The /api/plan stream of the AI-drafted tier (ARCHITECTURE.md section 5;
// #78): procedures CiviCH has no pack for.
//
//   plan_research  → subgoals + French queries
//   our snapshots  → BM25 passages from every packs/<id>/sources.json
//   check_coverage → subgoals those passages miss (only with a web search)
//   official sites → pages found for the gaps (ch.ch, sem.admin.ch, vd.ch)
//   draft_plan     → steps from those pages only, quotes checked by code
//
// Events: facts_locked → pack_loaded (tier ai_drafted) → research × 1–3 →
// draft_ready → layout_ready. The structure is model output, so the board
// labels it "AI-drafted · not rule-checked"; what code guarantees is that
// every quote shown is in the page it cites (non-negotiable 4) and that a
// step without one says "⚠ Unverified" (non-negotiable 8).
import { ApertusError } from "@/lib/apertus/errors";
import {
  buildCoverageMessages,
  buildDraftMessages,
  buildResearchMessages,
  CHECK_COVERAGE_TOOL,
  checkDraft,
  DRAFT_PLAN_TOOL,
  type DraftRequest,
  PLAN_RESEARCH_TOOL,
  verifyDraft,
} from "@/lib/apertus/draft-plan";
import type { CallTool } from "@/lib/apertus/explain-steps";
import type { Prompt } from "@/lib/apertus/prompts";
import {
  type CorpusPage,
  createPassageIndex,
  groupByPage,
  type Passage,
} from "@/lib/retrieval/passages";
import { factsHash } from "@/lib/run-record/manifest";
import {
  type ConfirmedFact,
  type DraftSource,
  type PlanEvent,
  PlanEventSchema,
  type PlanRequest,
} from "@/lib/schemas";

/** Passages taken from our own snapshots for the draft. */
export const KNOWN_PASSAGES = 14;
/** Passages taken from each page found on the web. */
export const WEB_PASSAGES = 6;

export type DraftDeps = {
  callTool: CallTool;
  prompts: { planResearch: Prompt; checkCoverage: Prompt; draftPlan: Prompt };
  /** The official snapshots we hold, indexed (lib/retrieval/known-sources). */
  known(): Promise<{
    pages: CorpusPage[];
    index: { search(queries: readonly string[], limit: number): Passage[] };
  }>;
  /**
   * Official pages for queries (lib/sources/official-search); never throws
   * for a site that can't be read. Without it the draft uses our snapshots
   * only and check_coverage is skipped.
   */
  searchWeb?(
    queries: readonly string[],
    options: { exclude: readonly string[]; signal?: AbortSignal },
  ): Promise<CorpusPage[]>;
  /** Today as YYYY-MM-DD. */
  today: string;
  signal?: AbortSignal;
  /** Counts only (non-negotiable 2). */
  log?: (entry: DraftLogEntry) => void;
};

export type DraftLogEntry = {
  event: "plan.ai_drafted";
  subgoals: number;
  knownPages: number;
  gaps: number;
  webPages: number;
  steps: number;
  unverifiedSteps: number;
  droppedClaims: number;
};

const event = (e: PlanEvent): PlanEvent => PlanEventSchema.parse(e);

const toDraftSource = (page: CorpusPage): DraftSource => ({
  id: page.id,
  title: page.title,
  url: page.url,
  origin: page.origin,
  fetched: page.fetched,
  sha256: page.sha256,
});

/** Passages of one page, joined in page order, as the model reads them. */
const excerpt = (passages: readonly Passage[]) =>
  passages.map((p) => p.text).join("\n[…]\n");

export async function* aiDraftedEvents(
  req: PlanRequest,
  facts: readonly ConfirmedFact[],
  deps: DraftDeps,
): AsyncGenerator<PlanEvent> {
  yield event({
    type: "facts_locked",
    factsHash: factsHash(facts),
    count: facts.length,
  });
  const known = await deps.known();
  yield event({
    type: "pack_loaded",
    pack: null,
    tier: "ai_drafted",
    sourceCount: known.pages.length,
  });
  yield event({ type: "research", stage: "known_sources", sources: 0 });

  const draftReq: DraftRequest = {
    task: req.procedure,
    facts,
    today: deps.today,
    ...(req.locale !== undefined && { locale: req.locale }),
  };

  try {
    const research = await deps.callTool({
      tool: PLAN_RESEARCH_TOOL,
      messages: buildResearchMessages(deps.prompts.planResearch, draftReq),
      signal: deps.signal,
      check: (v) =>
        v.queries.every((q) => v.subgoals.some((s) => s.id === q.subgoal))
          ? null
          : "every query's subgoal must be one of the subgoal ids",
    });
    const { subgoals, queries } = research.value;

    const passages = known.index.search(
      queries.map((q) => q.q),
      KNOWN_PASSAGES,
    );
    const pages = groupByPage(passages, known.pages).map((g) => ({
      page: g.page,
      excerpt: excerpt(g.passages),
    }));

    let gaps = 0;
    let webPages = 0;
    if (deps.searchWeb) {
      const coverage = await deps.callTool({
        tool: CHECK_COVERAGE_TOOL,
        messages: buildCoverageMessages(
          deps.prompts.checkCoverage,
          subgoals,
          passages,
          new Map(known.pages.map((p) => [p.id, p])),
        ),
        signal: deps.signal,
      });
      const gapQueries = coverage.value.gaps.map((g) => g.query);
      gaps = gapQueries.length;
      if (gapQueries.length > 0) {
        yield event({ type: "research", stage: "web", sources: pages.length });
        let found: CorpusPage[] = [];
        try {
          found = await deps.searchWeb(gapQueries, {
            exclude: known.pages.map((p) => p.url),
            signal: deps.signal,
          });
        } catch (err) {
          if (deps.signal?.aborted) throw err;
          // Official sites unreachable: the draft uses our snapshots only.
        }
        for (const page of found) {
          // Web ids never clash with snapshot ids ("web-1", …).
          const best = createPassageIndex([page]).search(
            gapQueries,
            WEB_PASSAGES,
          );
          pages.push({
            page,
            excerpt:
              best.length > 0
                ? excerpt([...best].sort((a, b) => a.index - b.index))
                : page.text,
          });
        }
        webPages = found.length;
      }
    }

    yield event({ type: "research", stage: "drafting", sources: pages.length });
    const drafted = await deps.callTool({
      tool: DRAFT_PLAN_TOOL,
      messages: buildDraftMessages(
        deps.prompts.draftPlan,
        draftReq,
        subgoals,
        pages,
      ),
      timeout: "long",
      signal: deps.signal,
      check: checkDraft,
    });

    const verified = verifyDraft(
      drafted.value,
      pages.map((p) => p.page),
    );
    deps.log?.({
      event: "plan.ai_drafted",
      subgoals: subgoals.length,
      knownPages: pages.length - webPages,
      gaps,
      webPages,
      steps: verified.steps.length,
      unverifiedSteps: verified.steps.filter((s) => s.evidence.length === 0)
        .length,
      droppedClaims: verified.droppedClaims,
    });

    yield event({
      type: "draft_ready",
      draft: {
        task: req.procedure,
        reasoning_summary: drafted.value.reasoning_summary,
        phases: verified.phases,
        steps: verified.steps,
        sources: pages.map((p) => toDraftSource(p.page)),
        searchedWeb: webPages > 0,
      },
    });
    yield event({
      type: "layout_ready",
      layout: verified.layout,
      titles: Object.fromEntries(verified.steps.map((s) => [s.id, s.title])),
      details: null,
    });
  } catch (err) {
    if (!(err instanceof ApertusError)) throw err;
    // Fixed text only: never the model's output or the request.
    yield event({
      type: "error",
      code: err.code,
      message: err.toResponseBody().error.message,
    });
  }
}
