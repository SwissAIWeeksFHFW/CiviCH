import { describe, expect, it } from "vitest";
import { evaluate, layout, loadPack, nextQuestions } from "@/lib/engine";
import type { ConfirmedFact } from "@/lib/schemas";
import versions from "./versions.json";

const loaded = await loadPack("vd-marriage");
const { pack } = loaded;

const statuses = (facts: readonly ConfirmedFact[]) =>
  Object.fromEntries(
    evaluate(pack, facts).decisions.map((d) => [d.stepId, d.status]),
  );

/** A user-confirmed fact, which is the only kind the engine acts on. */
const fact = (id: string, value: ConfirmedFact["value"]): ConfirmedFact => ({
  id,
  value,
  source: "user",
  confirmed: true,
});

/**
 * Persona: Noémie (Swiss) marries Samir (B permit, already living in Vaud) in
 * Lausanne on 12 June 2027, and they take a common surname.
 */
const noemie: ConfirmedFact[] = [
  fact("wedding_date", "2027-06-12"),
  fact("wedding_canton", "vaud"),
  fact("both_swiss", false),
  fact("fiance_abroad", false),
  fact("common_surname", true),
];

describe("packs/vd-marriage/pack.yaml", () => {
  it("loads and validates (schema, references, snapshot hashes)", () => {
    expect(pack.id).toBe("vd-marriage");
    expect(pack.sources).toHaveLength(Object.keys(loaded.snapshots).length);
  });

  it("records its packHash for the current version in versions.json", () => {
    expect((versions as Record<string, string>)[pack.version]).toBe(
      loaded.packHash,
    );
  });

  it("is the smaller second pack: 6 to 9 steps, each backed by a source", () => {
    expect(pack.steps.length).toBeGreaterThanOrEqual(6);
    expect(pack.steps.length).toBeLessThanOrEqual(9);
    for (const step of pack.steps) {
      expect(step.sources.length, step.id).toBeGreaterThan(0);
    }
  });

  it("only uses sources listed in sources.json, unchanged", async () => {
    const { default: list } = await import("./sources.json");
    expect(pack.sources).toEqual(list);
  });

  it("gives every fact a reason to be asked (non-negotiable 7)", () => {
    for (const f of pack.facts) {
      expect(f.why.length, f.id).toBeGreaterThan(20);
    }
  });
});

describe("packs/vd-marriage for Noémie and Samir", () => {
  it("decides every step", () => {
    expect(statuses(noemie)).toEqual({
      open_ppm: "included",
      pre_reserve_date: "excluded", // pre-reservation needs two Swiss fiancés
      authorise_other_canton: "excluded", // celebrated in Vaud
      close_ppm: "included",
      residence_permit_for_marriage: "excluded", // Samir already lives here
      celebrate_wedding: "included",
      notify_after_marriage: "included",
      update_documents: "included", // they take a common surname
    });
  });

  it("dates the ceremony and gives the closure no due date", () => {
    const plan = layout(pack, evaluate(pack, noemie), noemie);

    expect(plan.nodes.find((n) => n.stepId === "celebrate_wedding")?.due).toBe(
      "2027-06-12",
    );
    // The sources bound the closure from below ("la célébration au plus tard
    // 3 mois APRÈS la clôture"), and DeadlineSchema can only say "due by". A
    // due-by date here would tell the couple to close early, which expires
    // the procedure before the wedding, so there must be no deadline at all.
    expect(
      pack.steps.find((s) => s.id === "close_ppm")?.deadline,
    ).toBeUndefined();
    expect(plan.nodes.find((n) => n.stepId === "close_ppm")?.due).toBeNull();
  });

  it("states the closure window as a subtask instead", () => {
    const closure = pack.steps.find((s) => s.id === "close_ppm");

    expect(
      closure?.subtasks.some((t) => /au plus t\u00f4t 3 mois/.test(t)),
    ).toBe(true);
  });

  it("puts the appointment chain in order", () => {
    const plan = layout(pack, evaluate(pack, noemie), noemie);
    const order = plan.nodes.map((n) => n.stepId);

    expect(order.indexOf("open_ppm")).toBeLessThan(order.indexOf("close_ppm"));
    expect(order.indexOf("close_ppm")).toBeLessThan(
      order.indexOf("celebrate_wedding"),
    );
    expect(order.indexOf("celebrate_wedding")).toBeLessThan(
      order.indexOf("update_documents"),
    );
  });

  it("waits for the residence permit before the ceremony", () => {
    const jonas = [
      fact("wedding_date", "2027-09-04"),
      fact("wedding_canton", "other_canton"),
      fact("both_swiss", true),
      fact("fiance_abroad", true),
      fact("common_surname", false),
    ];
    const plan = layout(pack, evaluate(pack, jonas), jonas);
    const order = plan.nodes.map((n) => n.stepId);

    // A fiancé-e abroad has to be allowed into the country first, so the two
    // must not sit side by side on the board.
    expect(order.indexOf("residence_permit_for_marriage")).toBeLessThan(
      order.indexOf("celebrate_wedding"),
    );
  });

  it("asks nothing more once every fact is confirmed", () => {
    expect(nextQuestions(pack, noemie)).toEqual([]);
  });
});

describe("packs/vd-marriage with facts still missing", () => {
  const started = [
    fact("wedding_date", "2027-06-12"),
    fact("wedding_canton", "vaud"),
  ];

  // Non-negotiable 8: an unanswered fact leaves the step undecided rather
  // than quietly dropping it from the board.
  it("leaves the steps that depend on them undecidable", () => {
    const decided = statuses(started);

    expect(decided["residence_permit_for_marriage"]).toBe("undecidable");
    expect(decided["update_documents"]).toBe("undecidable");
    expect(decided["pre_reserve_date"]).toBe("undecidable");
    expect(decided["authorise_other_canton"]).toBe("excluded");
    expect(decided["open_ppm"]).toBe("included");
  });

  it("asks exactly the facts that can still change the plan, with a why", () => {
    const asked = nextQuestions(pack, started);

    expect(asked.map((q) => q.factId)).toEqual([
      "both_swiss",
      "fiance_abroad",
      "common_surname",
    ]);
    for (const question of asked) {
      expect(question.why, question.factId).toBeTruthy();
    }
  });
});
