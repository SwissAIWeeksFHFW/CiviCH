import { describe, expect, it } from "vitest";
import { evaluate, layout, loadPack, nextQuestions } from "@/lib/engine";
import type { LoadedPack } from "@/lib/schemas";
import {
  expectedStatuses,
  loadPersonas,
  PERSONA_STATUSES,
  type Persona,
} from "./persona";

const personas = await loadPersonas();

const packs = new Map<string, LoadedPack>(
  await Promise.all(
    [...new Set(personas.map((p) => p.pack))].map(
      async (id) => [id, await loadPack(id)] as const,
    ),
  ),
);

const packOf = (persona: Persona) => {
  const loaded = packs.get(persona.pack);
  if (loaded === undefined)
    throw new Error(`pack "${persona.pack}" not loaded`);
  return loaded.pack;
};

describe("eval/personas", () => {
  it("holds 6 to 10 personas, each named after its file", () => {
    expect(personas.length).toBeGreaterThanOrEqual(6);
    expect(personas.length).toBeLessThanOrEqual(10);
    expect(new Set(personas.map((p) => p.id)).size).toBe(personas.length);
  });

  it("covers both packs", () => {
    expect(new Set(personas.map((p) => p.pack))).toEqual(
      new Set(["vd-moving", "vd-marriage"]),
    );
  });

  // The personas stand in for real residents in eval/results.md, so a persona
  // that forgets a step is worse than no persona: it would score as green.
  it("expects every step of its pack exactly once", () => {
    for (const persona of personas) {
      const expected = expectedStatuses(persona);
      expect([...expected.keys()].sort(), persona.id).toEqual(
        packOf(persona)
          .steps.map((s) => s.id)
          .sort(),
      );
      // The map above cannot see a step listed under two statuses, because a
      // repeated id overwrites. Count the entries as written instead.
      const listed = PERSONA_STATUSES.reduce(
        (n, status) => n + persona.expected[status].length,
        0,
      );
      expect(listed, persona.id).toBe(packOf(persona).steps.length);
    }
  });

  it("only uses facts the pack declares", () => {
    for (const persona of personas) {
      const declared = new Set(packOf(persona).facts.map((f) => f.id));
      for (const fact of persona.facts) {
        expect(declared.has(fact.id), `${persona.id}: ${fact.id}`).toBe(true);
      }
    }
  });

  it("contains no real personal data: no e-mail, phone or AVS number", () => {
    for (const persona of personas) {
      const text = JSON.stringify(persona);
      expect(text, persona.id).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
      expect(text, persona.id).not.toMatch(/\+41[\s\d]{9,}/);
      expect(text, persona.id).not.toMatch(/756\.\d{4}\.\d{4}\.\d{2}/);
    }
  });
});

describe("eval/personas against the engine", () => {
  // persona.facts, not confirmedFacts(persona): filtering here would test the
  // helper instead of the engine, and the whole point is that the engine
  // ignores an unconfirmed or null-valued fact itself (non-negotiables 3, 8).
  it.each(personas.map((p) => [p.id, p] as const))(
    "%s gets the reviewed status for every step",
    (_id, persona) => {
      const facts = persona.facts;
      const decided = Object.fromEntries(
        evaluate(packOf(persona), facts).decisions.map((d) => [
          d.stepId,
          d.status,
        ]),
      );

      expect(decided).toEqual(Object.fromEntries(expectedStatuses(persona)));
    },
  );

  it.each(personas.map((p) => [p.id, p] as const))(
    "%s lays out without an error and dates every included step",
    (_id, persona) => {
      const facts = persona.facts;
      const pack = packOf(persona);
      const plan = layout(pack, evaluate(pack, facts), facts);

      expect(plan.nodes.map((n) => n.stepId).sort()).toEqual(
        [...persona.expected.included, ...persona.expected.undecidable].sort(),
      );
      // Every step the pack gives a deadline gets a due date, because every
      // persona answers the anchor fact.
      for (const node of plan.nodes) {
        const step = pack.steps.find((s) => s.id === node.stepId);
        if (step?.deadline !== undefined) {
          expect(node.due, `${persona.id}/${node.stepId}`).toBeTruthy();
        }
      }
    },
  );

  it("asks nothing more of a fully answered persona", () => {
    for (const persona of personas.filter(
      (p) => p.expected.undecidable.length === 0,
    )) {
      expect(nextQuestions(packOf(persona), persona.facts), persona.id).toEqual(
        [],
      );
    }
  });

  // Non-negotiable 3: an unconfirmed fact is not a fact.
  it("still asks a persona whose facts are only proposed", () => {
    const elena = personas.find((p) => p.id === "elena-half-answered");
    expect(elena).toBeDefined();
    // has_children is present but confirmed: false, so only the engine's own
    // filter can keep it in the list.
    expect(
      elena!.facts.some((f) => f.id === "has_children" && !f.confirmed),
    ).toBe(true);
    const asked = nextQuestions(packOf(elena!), elena!.facts).map(
      (q) => q.factId,
    );

    expect(asked).toContain("permit_expires_soon");
    expect(asked).toContain("has_children");
  });
});
