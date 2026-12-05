// Co-authored-by: Claude Code <noreply@anthropic.com>
// The commune part of a plan (ARCHITECTURE.md section 5, stage 7c): for the
// commune the user leaves and the one they move to, read its official pages
// and let Apertus generate the steps they describe, quotes checked. Only a
// cancelled plan throws: a commune whose site can't be read, or whose
// generation fails, comes back with a status the board explains ("ask its
// population office").
import type { GenerateStepsArgs } from "@/lib/apertus/generate-steps";
import {
  type CommuneSteps,
  CommuneStepsSchema,
  type CommuneStep,
  type ConfirmedFact,
} from "@/lib/schemas";
import type { CommuneSources } from "@/lib/sources/commune-sources";
import type { RankFocus } from "@/lib/sources/rank-links";

/** The facts that name a commune, and the commune's role in the move. */
export const COMMUNE_FACTS = {
  from_municipality: "from",
  to_municipality: "to",
} as const satisfies Record<string, "from" | "to">;

export type CommuneStepsDeps = {
  getSources(commune: string, focus: RankFocus): Promise<CommuneSources>;
  generate(
    args: Omit<GenerateStepsArgs, "callTool" | "prompt">,
  ): Promise<CommuneStep[]>;
};

export type CommuneStepsContext = {
  facts: readonly ConfirmedFact[];
  phases: readonly string[];
  planSteps: Readonly<Record<string, string>>;
  signal?: AbortSignal;
};

/** The communes of the move in role order (from, then to); one per name. */
export function communesOfMove(
  facts: readonly Pick<ConfirmedFact, "id" | "value">[],
): { commune: string; role: "from" | "to" }[] {
  const out: { commune: string; role: "from" | "to" }[] = [];
  for (const [id, role] of Object.entries(COMMUNE_FACTS)) {
    const value = facts.find((f) => f.id === id)?.value;
    if (typeof value !== "string" || value.trim() === "") continue;
    const commune = value.trim();
    // Moving within one commune: its pages are read once, as the new home.
    const same = out.findIndex(
      (c) => c.commune.toLowerCase() === commune.toLowerCase(),
    );
    if (same >= 0) out.splice(same, 1);
    out.push({ commune, role });
  }
  return out;
}

/** From the permit fact: true with a permit, false with none, else unknown. */
export function foreignNational(
  facts: readonly Pick<ConfirmedFact, "id" | "value">[],
): boolean | undefined {
  const permit = facts.find((f) => f.id === "permit")?.value;
  if (typeof permit !== "string") return undefined;
  return permit !== "none";
}

export async function communeSteps(
  commune: string,
  role: "from" | "to",
  ctx: CommuneStepsContext,
  deps: CommuneStepsDeps,
): Promise<CommuneSteps> {
  const result = (
    status: CommuneSteps["status"],
    rest: Partial<CommuneSteps> = {},
  ) =>
    CommuneStepsSchema.parse({
      commune,
      role,
      status,
      site: null,
      pages: [],
      steps: [],
      ...rest,
    });

  let sources: CommuneSources;
  try {
    sources = await deps.getSources(commune, {
      role,
      ...(foreignNational(ctx.facts) !== undefined && {
        foreign: foreignNational(ctx.facts),
      }),
    });
  } catch {
    return result("failed");
  }
  if (!sources.ok) return result(sources.reason);

  try {
    const steps = await deps.generate({
      commune,
      role,
      pages: sources.pages,
      phases: ctx.phases,
      planSteps: ctx.planSteps,
      facts: ctx.facts,
      signal: ctx.signal,
    });
    return result("ok", { site: sources.site, pages: sources.pages, steps });
  } catch (err) {
    // A cancelled plan stops here; anything else is this commune's failure.
    if (ctx.signal?.aborted) throw err;
    return result("failed", { site: sources.site });
  }
}
