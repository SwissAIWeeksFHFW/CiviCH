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

  it("counts the closure deadline back from the wedding: 14 March 2027", () => {
    const plan = layout(pack, evaluate(pack, noemie), noemie);

    expect(pack.steps.find((s) => s.id === "close_ppm")?.deadline).toEqual({
      relative_to: "wedding_date",
      days: -90,
    });
    expect(plan.nodes.find((n) => n.stepId === "close_ppm")?.due).toBe(
      "2027-03-14",
    );
    expect(plan.nodes.find((n) => n.stepId === "celebrate_wedding")?.due).toBe(
      "2027-06-12",
    );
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
