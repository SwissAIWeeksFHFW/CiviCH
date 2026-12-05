// Co-authored-by: Claude Code <noreply@anthropic.com>
// Typed answers in the composer (#194): dates, communes, Yes / No and
// options are read in code; places outside Vaud are never accepted.
import { describe, expect, it } from "vitest";
import { format } from "@/lib/i18n/format";
import { messages } from "@/lib/i18n/messages";
import { IntakeResponseSchema, type Question } from "@/lib/schemas";
import { questions } from "./demo-script";
import {
  initialIntakeState,
  intakeReducer,
  pendingAsk,
  type IntakeAction,
  type IntakeState,
} from "./intake-flow";

const t = messages.chat;
const today = "2026-12-05";

const question = (id: string): Question => {
  const q = questions.find((q) => q.factId === id);
  if (q) return q;
  // The fixture asks the destination only; the origin is the same kind.
  const to = questions.find((q) => q.factId === "to_municipality");
  if (id === "from_municipality" && to) return { ...to, factId: id };
  throw new Error(`fixture lost ${id}`);
};

/** The demo flow, waiting for an answer to `id`. */
const asking = (id: string): IntakeState =>
  (
    [
      {
        type: "start",
        text: "I'm moving",
        script: { restatement: "r", proposed: [], questions: [question(id)] },
      },
      { type: "confirm" },
    ] satisfies IntakeAction[]
  ).reduce(intakeReducer, initialIntakeState);

const say = (state: IntakeState, text: string) =>
  intakeReducer(state, { type: "say", text, today });

const texts = (s: IntakeState) => s.entries.map((e) => e.text);

describe("typed answers (#194)", () => {
  it("reads a natural date and waits for Yes before it is a fact", () => {
    const s = say(asking("move_date"), "20 May");
    expect(s.phase).toBe("understood");
    expect(s.proposed).toEqual([
      {
        id: "move_date",
        value: "2027-05-20",
        source: "user",
        confirmed: false,
      },
    ]);
    expect(s.facts).toEqual([]);
    const done = intakeReducer(s, { type: "confirm" });
    expect(done.facts).toMatchObject([
      { id: "move_date", value: "2027-05-20" },
    ]);
    expect(done.phase).toBe("done");
  });

  it("warns before a date more than 3 months ago", () => {
    const s = say(asking("move_date"), "1.1.2026");
    expect(texts(s)).toContain(format(t.dateUnusualPast, { months: "3" }));
    expect(s.phase).toBe("understood");
  });

  it("asks again with an example when the date can't be read", () => {
    const s = say(asking("move_date"), "soonish");
    expect(s.phase).toBe("asking");
    expect(texts(s)).toContain(t.couldNotReadDate);
    expect(pendingAsk(s)).toMatchObject({ ask: { kind: "question" } });
  });

  it("stores a commune under its official name", () => {
    const s = say(asking("to_municipality"), "lausanne");
    expect(s.proposed[0]?.value).toBe("Lausanne");
  });

  it("refuses a commune that is not in Vaud", () => {
    const s = say(asking("to_municipality"), "Atlantis");
    expect(s.phase).toBe("asking");
    expect(s.proposed).toEqual([]);
    expect(texts(s)).toContain(t.notVaudCommune);
  });

  it("asks again for a destination in another canton", () => {
    const s = say(asking("to_municipality"), "Zurich");
    expect(texts(s)).toContain(
      format(t.destinationOutsideVaud, { canton: "ZH" }),
    );
    expect(pendingAsk(s)).toMatchObject({ ask: { kind: "question" } });
    expect(s.proposed).toEqual([]);
  });

  it("asks whether to go on when the origin is outside Vaud", () => {
    const s = say(asking("from_municipality"), "Geneva");
    expect(pendingAsk(s)).toMatchObject({ ask: { kind: "outsideVaud" } });
    const goOn = intakeReducer(s, { type: "confirm" });
    expect(texts(goOn).at(-1)).toBe(t.outsideVaudContinue);
    expect(pendingAsk(goOn)).toMatchObject({ ask: { kind: "question" } });
    expect(goOn.facts).toEqual([]);
    const stop = intakeReducer(s, { type: "reject" });
    expect(stop.phase).toBe("done");
    expect(texts(stop).at(-1)).toBe(t.vaudOnlyEnd);
    expect(stop.facts).toEqual([]);
  });

  it("reads Yes / No typed for a boolean question", () => {
    const s = say(asking("has_children"), "oui");
    expect(s.proposed[0]).toMatchObject({ id: "has_children", value: true });
  });

  it("drops a commune Apertus read that is outside Vaud", () => {
    const q = question("to_municipality");
    const live: IntakeState = {
      ...initialIntakeState,
      mode: "live",
      phase: "asking",
      packId: "vd-moving",
      questions: [q],
      seen: [q],
      entries: [
        {
          id: 0,
          role: "assistant",
          text: q.text,
          ask: { kind: "question", question: q },
        },
      ],
    };
    const sent = say(live, "to the big city by the lake");
    expect(sent.request?.kind).toBe("read");
    const response = IntakeResponseSchema.parse({
      proposedFacts: [
        {
          id: "to_municipality",
          value: "Genève",
          source: "user",
          confirmed: false,
        },
      ],
      next: [q],
      done: false,
    });
    const s = intakeReducer(sent, {
      type: "response",
      id: sent.request?.id ?? -1,
      response,
      today,
    });
    expect(s.proposed).toEqual([]);
    expect(texts(s)).toContain(t.notVaudCommune);
  });
});
