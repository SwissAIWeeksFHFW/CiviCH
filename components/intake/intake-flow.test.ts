// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import { ConfirmedFactSchema } from "@/lib/schemas";
import { booleanAnswer, choiceAnswer, textAnswer } from "./answer-value";
import { demoScript, questions } from "./demo-script";
import {
  initialIntakeState,
  intakeReducer,
  pendingAsk,
  type IntakeAction,
  type IntakeState,
} from "./intake-flow";

const run = (...actions: IntakeAction[]): IntakeState =>
  actions.reduce(intakeReducer, initialIntakeState);

const start: IntakeAction = {
  type: "start",
  text: "I'm moving",
  script: demoScript,
};

const permit = questions.find((q) => q.factId === "permit");
if (!permit) throw new Error("fixture lost the permit question");

describe("intakeReducer", () => {
  it("starts with the user's text and a restatement to confirm", () => {
    const s = run(start);
    expect(s.phase).toBe("confirm");
    expect(s.entries.map((e) => e.role)).toEqual(["user", "assistant"]);
    expect(pendingAsk(s)).toMatchObject({ ask: { kind: "restatement" } });
    expect(s.facts).toEqual([]);
    expect(s.proposed.every((f) => !f.confirmed)).toBe(true);
  });

  it("turns proposals into facts only after Yes", () => {
    const s = run(start, { type: "confirm" });
    expect(s.proposed).toEqual([]);
    expect(s.facts.map((f) => f.id)).toEqual([
      "from_municipality",
      "to_municipality",
      "move_date",
      "has_car",
      "has_dog",
    ]);
    for (const f of s.facts) expect(ConfirmedFactSchema.parse(f)).toEqual(f);
  });

  it("asks only questions whose fact is still unknown, in order", () => {
    const asked: string[] = [];
    let s = run(start, { type: "confirm" });
    for (let open = pendingAsk(s); open; open = pendingAsk(s)) {
      if (open.role !== "assistant" || open.ask?.kind !== "question") break;
      const q = open.ask.question;
      asked.push(q.factId);
      const answer =
        q.type === "boolean"
          ? booleanAnswer(false)
          : q.type === "choice"
            ? choiceAnswer(q, "B")
            : textAnswer("IT");
      if (!answer) throw new Error(`no answer for ${q.factId}`);
      s = intakeReducer(s, { type: "answer", factId: q.factId, answer });
    }
    expect(asked).toEqual(["has_children", "permit", "nationality"]);
    expect(s.phase).toBe("done");
    expect(s.facts.find((f) => f.id === "permit")).toEqual({
      id: "permit",
      value: "B",
      source: "user",
      confirmed: true,
    });
  });

  it("ignores an answer to a question that is not open", () => {
    const s = run(start, { type: "confirm" });
    const answer = choiceAnswer(permit, "B");
    if (!answer) throw new Error("no answer");
    expect(intakeReducer(s, { type: "answer", factId: "permit", answer })).toBe(
      s,
    );
  });

  it("Not quite asks for a correction, then restates again", () => {
    let s = run(start, { type: "reject" });
    expect(s.phase).toBe("correcting");
    expect(pendingAsk(s)).toBeUndefined();
    expect(s.facts).toEqual([]);
    s = intakeReducer(s, { type: "say", text: "It's 2 March" });
    expect(s.phase).toBe("confirm");
    expect(pendingAsk(s)).toMatchObject({ ask: { kind: "restatement" } });
  });

  it("free text during a question keeps that question open", () => {
    let s = run(start, { type: "confirm" });
    const before = pendingAsk(s);
    s = intakeReducer(s, { type: "say", text: "hmm" });
    expect(pendingAsk(s)).toMatchObject({
      ask: before?.role === "assistant" ? before.ask : {},
    });
  });

  it("reset returns to the home screen", () => {
    expect(run(start, { type: "reset" })).toEqual(initialIntakeState);
  });
});
