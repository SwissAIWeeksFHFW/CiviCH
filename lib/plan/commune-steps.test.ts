// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import type { CommuneStep, ConfirmedFact } from "@/lib/schemas";
import type { CommuneSources } from "@/lib/sources/commune-sources";
import {
  communeSteps,
  communesOfMove,
  foreignNational,
  type CommuneStepsContext,
  type CommuneStepsDeps,
} from "./commune-steps";

const fact = (id: string, value: string): ConfirmedFact => ({
  id,
  value,
  source: "user",
  confirmed: true,
});

const ctx: CommuneStepsContext = {
  facts: [
    fact("from_municipality", "Morges"),
    fact("to_municipality", "Lausanne"),
  ],
  phases: ["before_move", "after_move"],
  planSteps: {},
};

const PAGE = {
  id: "lausanne-web-1",
  url: "https://www.lausanne.ch/a",
  title: "Arrivée",
  fetched: "2026-12-05T10:00:00.000Z",
  sha256: "a".repeat(64),
  text: "Toute personne qui s'établit à Lausanne doit s'annoncer.",
};

const STEP: CommuneStep = {
  id: "lausanne-announce-arrival",
  commune: "Lausanne",
  role: "to",
  title: "Announce your arrival",
  summary: "Register.",
  phase: "after_move",
  office: "Contrôle des habitants",
  how: null,
  deadline: null,
  fee: null,
  documents: [],
  evidence: [{ source_id: "lausanne-web-1", quote: "doit s'annoncer" }],
  droppedClaims: 0,
};

const deps = (
  sources: CommuneSources | Error,
  generate: CommuneStepsDeps["generate"] = async () => [STEP],
): CommuneStepsDeps => ({
  getSources: async () => {
    if (sources instanceof Error) throw sources;
    return sources;
  },
  generate,
});

describe("communesOfMove", () => {
  it("lists the commune left, then the one moved to", () => {
    expect(communesOfMove(ctx.facts)).toEqual([
      { commune: "Morges", role: "from" },
      { commune: "Lausanne", role: "to" },
    ]);
  });

  it("reads a move within one commune once, as the new home", () => {
    expect(
      communesOfMove([
        fact("from_municipality", "Lausanne"),
        fact("to_municipality", "lausanne "),
      ]),
    ).toEqual([{ commune: "lausanne", role: "to" }]);
  });

  it("skips a commune that isn't known", () => {
    expect(communesOfMove([fact("to_municipality", "Lausanne")])).toEqual([
      { commune: "Lausanne", role: "to" },
    ]);
  });
});

describe("foreignNational", () => {
  it("reads the permit fact", () => {
    expect(foreignNational([fact("permit", "B")])).toBe(true);
    expect(foreignNational([fact("permit", "none")])).toBe(false);
    expect(foreignNational([])).toBeUndefined();
  });
});

describe("communeSteps", () => {
  const ok: CommuneSources = {
    ok: true,
    commune: "Lausanne",
    site: "https://www.lausanne.ch",
    pages: [PAGE],
  };

  it("returns the generated steps with the pages they quote", async () => {
    let asked: unknown;
    let focus: unknown;
    const result = await communeSteps(
      "Lausanne",
      "to",
      { ...ctx, facts: [...ctx.facts, fact("permit", "B")] },
      {
        getSources: async (_commune, f) => {
          focus = f;
          return ok;
        },
        generate: async (args) => {
          asked = args;
          return [STEP];
        },
      },
    );
    // The pages are ranked for the role and the user.
    expect(focus).toEqual({ role: "to", foreign: true });
    expect(result).toEqual({
      commune: "Lausanne",
      role: "to",
      status: "ok",
      site: "https://www.lausanne.ch",
      pages: [PAGE],
      steps: [STEP],
    });
    expect(asked).toMatchObject({
      commune: "Lausanne",
      role: "to",
      pages: [PAGE],
    });
  });

  it.each(["no_site", "blocked_by_robots", "unreadable"] as const)(
    "says why when the site is %s",
    async (reason) => {
      const result = await communeSteps(
        "Renens",
        "to",
        ctx,
        deps({ ok: false, commune: "Renens", reason }),
      );
      expect(result).toMatchObject({ status: reason, pages: [], steps: [] });
    },
  );

  it("marks the commune failed when reading or generating throws", async () => {
    expect(
      await communeSteps("Lausanne", "to", ctx, deps(new Error("boom"))),
    ).toMatchObject({ status: "failed", steps: [] });
    expect(
      await communeSteps(
        "Lausanne",
        "to",
        ctx,
        deps(ok, async () => {
          throw new Error("model down");
        }),
      ),
    ).toMatchObject({ status: "failed", pages: [], steps: [] });
  });

  it("rethrows when the plan was cancelled", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      communeSteps(
        "Lausanne",
        "to",
        { ...ctx, signal: controller.signal },
        deps(ok, async () => {
          throw new Error("aborted");
        }),
      ),
    ).rejects.toThrow("aborted");
  });
});
