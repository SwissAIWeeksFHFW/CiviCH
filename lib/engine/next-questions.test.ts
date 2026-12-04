// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import giuliaPlanJson from "@/fixtures/giulia-plan.json";
import { type Fact, PlanResultSchema, QuestionSchema } from "@/lib/schemas";
import { z } from "zod";
import { cascadePack } from "./__fixtures__/cascade-pack";
import { giuliaPack } from "./__fixtures__/giulia-pack";
import { loadPack } from "./load-pack";
import { nextQuestions } from "./next-questions";

const giuliaPlan = PlanResultSchema.parse(giuliaPlanJson);
const giuliaFacts: Fact[] = giuliaPlan.manifest.facts;

const fact = (id: string, value: Fact["value"]): Fact => ({
  id,
  value,
  source: "user",
  confirmed: true,
});

const askedIds = (...args: Parameters<typeof nextQuestions>) =>
  nextQuestions(...args).map((question) => question.factId);

describe("nextQuestions: only facts that can still change the plan", () => {
  it("stops asking behind a fact once it is ruled out", () => {
    // dog_is_dangerous only matters while has_dog can still be true.
    expect(askedIds(cascadePack, [])).toContain("dog_is_dangerous");
    expect(askedIds(cascadePack, [fact("has_dog", false)])).not.toContain(
      "dog_is_dangerous",
    );
  });

  it("asks it again once the dog is confirmed", () => {
    expect(askedIds(cascadePack, [fact("has_dog", true)])).toContain(
      "dog_is_dangerous",
    );
  });

  it("drops the whole branch, not just the step that was excluded", () => {
    // has_dog=false excludes register_dog and, through `and`, the permit step
    // too, so nothing behind either is worth asking.
    expect(askedIds(cascadePack, [fact("has_dog", false)])).toEqual([
      "has_car",
    ]);
  });

  it("never asks for a fact that has already been answered", () => {
    const asked = askedIds(cascadePack, [
      fact("has_dog", true),
      fact("has_car", true),
      fact("move_date", "2027-03-01"),
    ]);

    expect(asked).toEqual(["dog_is_dangerous"]);
  });

  it("asks again for a fact the user only proposed but never confirmed", () => {
    const proposed: Fact = {
      id: "has_dog",
      value: true,
      source: "document",
      confirmed: false,
    };

    // Non-negotiable 3: a proposal is not an answer, so the question stands.
    expect(askedIds(cascadePack, [proposed])).toContain("has_dog");
  });

  it("asks again for a fact answered with no value", () => {
    expect(askedIds(cascadePack, [fact("has_dog", null)])).toContain("has_dog");
  });
});

describe("nextQuestions: facts that change the dates", () => {
  it("asks for the anchor even though no rule reads it", () => {
    // Nothing in any `applies_if` mentions move_date, but every deadline is
    // counted from it, so without this the board would have no dates.
    expect(askedIds(cascadePack, [])).toContain("move_date");
  });

  it("stops asking for it once no step on the board is dated", () => {
    // has_dog=false excludes the only step with a deadline.
    expect(askedIds(cascadePack, [fact("has_dog", false)])).not.toContain(
      "move_date",
    );
  });

  it("keeps asking for it while a dated step may still appear", () => {
    expect(askedIds(cascadePack, [fact("has_dog", true)])).toContain(
      "move_date",
    );
  });
});

describe("nextQuestions: intake is complete when every rule is decidable", () => {
  it("returns an empty list once nothing can change", () => {
    const answered = [
      fact("move_date", "2027-03-01"),
      fact("has_dog", true),
      fact("dog_is_dangerous", false),
      fact("has_car", true),
    ];

    expect(nextQuestions(cascadePack, answered)).toEqual([]);
  });

  it("is complete as soon as the remaining facts cannot change anything", () => {
    // has_dog=false settles both dog steps; has_car=false settles the third.
    const answered = [fact("has_dog", false), fact("has_car", false)];

    expect(nextQuestions(cascadePack, answered)).toEqual([]);
  });
});

describe("nextQuestions: the Giulia pack", () => {
  it("asks every plan-changing fact when nothing is known yet", () => {
    expect(askedIds(giuliaPack, [])).toEqual([
      "from_municipality",
      "to_municipality",
      "move_date",
      "permit",
      "permit_expires_soon",
      "has_car",
      "has_dog",
      "has_children",
    ]);
  });

  it("asks in the pack's own order", () => {
    const packOrder = giuliaPack.facts.map((f) => f.id);
    const asked = askedIds(giuliaPack, []);

    expect(asked).toEqual(packOrder.filter((id) => asked.includes(id)));
  });

  it("has one question left for Giulia: her permit's expiry", () => {
    // The fixture's story: everything confirmed except permit_expires_soon,
    // which is why renew_permit is the one undecidable step.
    expect(askedIds(giuliaPack, giuliaFacts)).toEqual(["permit_expires_soon"]);
  });

  it("does not ask for the expiry once the permit rules it out", () => {
    const withC = giuliaFacts.map((f) =>
      f.id === "permit" ? fact("permit", "C") : f,
    );

    // in(C, [B, L]) is false, so `and` settles without the expiry date.
    expect(askedIds(giuliaPack, withC)).toEqual([]);
  });

  it("is deterministic", () => {
    expect(nextQuestions(giuliaPack, giuliaFacts)).toEqual(
      nextQuestions(giuliaPack, giuliaFacts),
    );
  });
});

describe("nextQuestions: what a Question carries", () => {
  it("carries the pack's wording and its why (non-negotiable 7)", () => {
    const question = nextQuestions(cascadePack, [fact("has_dog", true)])[0];

    expect(question).toEqual({
      factId: "move_date",
      type: "date",
      text: "When do you move?",
      why: "Deadlines are counted from your moving date.",
    });
  });

  it("gives every question a non-empty why", () => {
    const questions = nextQuestions(giuliaPack, []);

    expect(questions.length).toBeGreaterThan(0);
    for (const question of questions) expect(question.why).not.toBe("");
  });

  it("turns a choice fact's values into options", () => {
    const permit = nextQuestions(giuliaPack, []).find(
      (q) => q.factId === "permit",
    );

    expect(permit?.type).toBe("choice");
    expect(permit?.options).toEqual([
      { value: "B", label: "B" },
      { value: "C", label: "C" },
      { value: "L", label: "L" },
      { value: "none", label: "none" },
    ]);
  });

  it("returns values the Question schema accepts", () => {
    expect(
      z.array(QuestionSchema).safeParse(nextQuestions(giuliaPack, [])).success,
    ).toBe(true);
  });
});

describe("nextQuestions: the real vd-moving pack", async () => {
  const { pack: vdMoving } = await loadPack("vd-moving");

  it("never asks a fact no rule reads (nationality)", () => {
    expect(vdMoving.facts.map((f) => f.id)).toContain("nationality");
    expect(askedIds(vdMoving, [])).not.toContain("nationality");
  });

  it("leaves only permit_expires_soon open for Giulia's fixture facts", () => {
    expect(askedIds(vdMoving, giuliaFacts)).toEqual(["permit_expires_soon"]);
  });

  it("returns an empty list once Giulia's permit expiry is known", () => {
    const complete = [...giuliaFacts, fact("permit_expires_soon", false)];
    expect(nextQuestions(vdMoving, complete)).toEqual([]);
  });

  it("carries each pack fact's wording, why and options", () => {
    for (const question of nextQuestions(vdMoving, [])) {
      const packFact = vdMoving.facts.find((f) => f.id === question.factId);
      expect(question.text).toBe(packFact?.question);
      expect(question.why).toBe(packFact?.why);
      expect(question.options).toEqual(
        packFact?.options?.map((o) => ({ value: o, label: o })),
      );
    }
  });
});

describe("nextQuestions: corrected facts", () => {
  it("lets a later entry for the same fact win", () => {
    expect(
      askedIds(cascadePack, [fact("has_car", true), fact("has_car", null)]),
    ).toContain("has_car");
    expect(
      askedIds(cascadePack, [fact("has_car", null), fact("has_car", true)]),
    ).not.toContain("has_car");
  });
});
