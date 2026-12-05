// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import { plainLabel } from "@/lib/i18n/plain-label";
import { z } from "zod";
import giuliaPlan from "@/fixtures/giulia-plan.json";
import questionsJson from "@/fixtures/questions.json";
import { FactSchema, QuestionSchema, type Fact } from "@/lib/schemas";
import { factChips } from "./fact-chips";

const questions = z.array(QuestionSchema).parse(questionsJson);
const giulia = z.array(FactSchema).parse(giuliaPlan.manifest.facts);

/** A user-confirmed fact, which is the only kind a chip may show. */
const answered = (id: string, value: Fact["value"]): Fact => ({
  id,
  value,
  source: "user",
  confirmed: true,
});

describe("factChips", () => {
  it("renders Giulia's facts like the Figma card", () => {
    expect(
      factChips(giulia, questions).map((c) => plainLabel(c.label)),
    ).toEqual([
      "Morges → Lausanne",
      "1 March 2027",
      "B permit",
      "Italy",
      "Car",
      "Dog",
      "No children",
    ]);
  });

  it("marks facts read from a document", () => {
    const chips = factChips(giulia, questions);
    expect(chips.find((c) => c.key === "permit")?.fromDocument).toBe(true);
    expect(chips.find((c) => c.key === "has_dog")?.fromDocument).toBe(false);
  });

  it("leaves out facts the user has not confirmed", () => {
    const facts: Fact[] = [
      { id: "has_dog", value: true, source: "user", confirmed: false },
      { id: "has_car", value: true, source: "user", confirmed: true },
    ];
    expect(factChips(facts).map((c) => c.label)).toEqual(["Car"]);
  });

  it("shows a lone municipality on its own and unknown yes/no facts by question", () => {
    const facts: Fact[] = [
      {
        id: "to_municipality",
        value: "Lausanne",
        source: "user",
        confirmed: true,
      },
      { id: "has_boat", value: false, source: "user", confirmed: true },
    ];
    expect(factChips(facts).map((c) => c.label)).toEqual([
      "Lausanne",
      "has_boat: No",
    ]);
  });
});

describe("factChips: what counts as answered (#125)", () => {
  it("renders no chip for a fact with no value", () => {
    expect(factChips([answered("has_car", null)], questions)).toEqual([]);
  });

  it("renders no chip for a fact the user only proposed", () => {
    const proposed: Fact = {
      id: "has_car",
      value: true,
      source: "document",
      confirmed: false,
    };

    expect(factChips([proposed], questions)).toEqual([]);
  });

  it("does not print a half-known route", () => {
    // The route chip stringifies both values, so a null destination used to
    // render as "Morges → null".
    const chips = factChips(
      [
        answered("from_municipality", "Morges"),
        answered("to_municipality", null),
      ],
      questions,
    );

    for (const chip of chips) expect(chip.label).not.toContain("null");
  });

  it("still shows the route once both communes are known", () => {
    const chips = factChips(
      [
        answered("from_municipality", "Morges"),
        answered("to_municipality", "Lausanne"),
      ],
      questions,
    );

    expect(chips.map((c) => c.label)).toEqual(["Morges → Lausanne"]);
    // Editing or removing the route chip acts on both facts (#56).
    expect(chips[0]?.factIds).toEqual(["from_municipality", "to_municipality"]);
  });
});

describe("factChips: facts restored from the profile store (#56)", () => {
  it("labels a choice fact from the catalogue when its question was not asked", () => {
    expect(factChips([answered("permit", "C")]).map((c) => c.label)).toEqual([
      "C permit",
    ]);
  });
});

describe("factChips: a fact id that repeats", () => {
  // The chips and the questions have to agree on what is answered: a chip for
  // a question that is being asked again is worse than no chip (#133 review).
  it("drops the chip when a correction clears the value", () => {
    const chips = factChips(
      [answered("has_dog", true), answered("has_dog", null)],
      questions,
    );

    expect(chips).toEqual([]);
  });

  it("shows one chip, the corrected one, when the value changes", () => {
    const chips = factChips(
      [answered("has_dog", true), answered("has_dog", false)],
      questions,
    );

    expect(chips.map((c) => c.label)).toEqual(["No dog"]);
  });

  it("drops the route when one commune is corrected away", () => {
    const chips = factChips(
      [
        answered("from_municipality", "Morges"),
        answered("to_municipality", "Lausanne"),
        answered("to_municipality", null),
      ],
      questions,
    );

    expect(chips.map((c) => c.label)).toEqual(["Morges"]);
  });
});
