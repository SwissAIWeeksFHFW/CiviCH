// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import {
  checkDraft,
  type DraftPlanOutput,
  DraftPlanOutputSchema,
  verifyDraft,
} from "./draft-plan";

const pages = [
  {
    id: "vd-naissance",
    text: "La naissance doit être annoncée dans les 3 jours.\nÉmolument : 75 francs.\nPrésenter le livret de famille.",
  },
  {
    id: "chch-allocations",
    text: "Les allocations familiales sont versées par la caisse.",
  },
];

const step = (
  over: Partial<DraftPlanOutput["steps"][number]>,
): DraftPlanOutput["steps"][number] => ({
  id: "declare-birth",
  title: "Declare the birth",
  summary: "Go to the civil registry.",
  phase: "after-birth",
  after: [],
  office: "Office de l'état civil",
  how: "in_person",
  deadline: null,
  fee: null,
  documents: [],
  evidence: [
    { source_id: "vd-naissance", quote: "La naissance doit être annoncée" },
  ],
  ...over,
});

const draft = (steps: DraftPlanOutput["steps"]): DraftPlanOutput =>
  DraftPlanOutputSchema.parse({
    thinking: "x",
    reasoning_summary: "Declare the birth, then ask for allowances.",
    phases: [
      { id: "after-birth", label: "After the birth" },
      { id: "later", label: "Later" },
    ],
    steps,
  });

describe("checkDraft", () => {
  it("accepts a well-formed draft", () => {
    expect(checkDraft(draft([step({})]))).toBeNull();
  });

  it("names what is wrong, for the repair retry", () => {
    expect(checkDraft(draft([step({}), step({})]))).toMatch(/unique/);
    expect(checkDraft(draft([step({ phase: "nowhere" })]))).toMatch(/phase/);
    expect(checkDraft(draft([step({ after: ["ghost"] })]))).toMatch(/after/);
    expect(
      checkDraft(
        draft([
          step({ id: "a", after: ["b"] }),
          step({ id: "b", after: ["a"] }),
        ]),
      ),
    ).toMatch(/cycle/);
    expect(
      checkDraft(
        draft([
          step({ id: "a", phase: "after-birth", after: ["b"] }),
          step({ id: "b", phase: "later" }),
        ]),
      ),
    ).toMatch(/earlier phase/);
    expect(
      checkDraft(
        draft(["a", "b", "c", "d"].map((id) => step({ id, evidence: [] }))),
      ),
    ).toMatch(/at most 3/);
  });
});

describe("verifyDraft", () => {
  it("keeps quotes that are in their page and drops the rest", () => {
    const { steps, droppedClaims } = verifyDraft(
      draft([
        step({
          deadline: {
            text: "Within 3 days",
            source_id: "vd-naissance",
            quote: "dans les 3 jours",
          },
          fee: { text: "CHF 75", source_id: "vd-naissance", quote: "75 CHF" },
          documents: [
            {
              text: "Family book",
              source_id: "vd-naissance",
              quote: "livret de famille",
            },
          ],
        }),
      ]),
      pages,
    );
    expect(steps[0]).toMatchObject({
      id: "declare-birth",
      deadline: { quote: "dans les 3 jours" },
      // Not verbatim: dropped, never fixed up.
      fee: null,
      documents: [{ quote: "livret de famille" }],
      droppedClaims: 1,
    });
    expect(droppedClaims).toBe(1);
  });

  it("keeps a step without verified evidence as unverified, with no claims", () => {
    const { steps, layout } = verifyDraft(
      draft([
        step({
          id: "allowances",
          summary: "Ask for CHF 300 a month. Your employer helps.",
          evidence: [{ source_id: "vd-naissance", quote: "invented" }],
          fee: { text: "CHF 1", source_id: "vd-naissance", quote: "75 francs" },
        }),
      ]),
      pages,
    );
    expect(steps[0]).toMatchObject({
      evidence: [],
      fee: null,
      documents: [],
      droppedClaims: 2,
      // A figure in free text would escape the quote check.
      summary: "Your employer helps.",
    });
    expect(layout.nodes.map((n) => n.stepId)).toEqual(["allowances"]);
  });

  it("takes a fee only from a page the step's evidence cites", () => {
    const { steps } = verifyDraft(
      draft([
        step({
          evidence: [
            {
              source_id: "chch-allocations",
              quote: "Les allocations familiales",
            },
          ],
          fee: {
            text: "CHF 75",
            source_id: "vd-naissance",
            quote: "Émolument : 75 francs.",
          },
        }),
      ]),
      pages,
    );
    expect(steps[0]?.fee).toBeNull();
  });

  it("makes ids safe and unique and keeps the after links", () => {
    const { steps, layout } = verifyDraft(
      draft([
        step({ id: "Déclarer naissance" }),
        step({ id: "next", after: ["Déclarer naissance"], phase: "later" }),
      ]),
      pages,
    );
    expect(steps.map((s) => s.id)).toEqual(["declarer-naissance", "next"]);
    expect(steps[1]?.after).toEqual(["declarer-naissance"]);
    expect(layout.edges).toEqual([{ from: "declarer-naissance", to: "next" }]);
  });
});

describe("figure filter", () => {
  it("drops a written-out figure with a word before its unit", async () => {
    const { figureFreeSummary } = await import("./generate-steps");
    expect(
      figureFreeSummary(
        "Declare it within three working days. Bring your ID.",
        "Declare",
      ),
    ).toBe("Bring your ID.");
  });
});
