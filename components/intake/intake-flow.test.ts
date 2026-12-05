// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import { messages } from "@/lib/i18n/messages";
import { ConfirmedFactSchema, type Fact, type Question } from "@/lib/schemas";
import {
  booleanAnswer,
  choiceAnswer,
  dateAnswer,
  textAnswer,
} from "./answer-value";
import { demoScript, questions } from "./demo-script";
import {
  initialIntakeState,
  intakeReducer,
  nextQuestion,
  pendingAsk,
  type IntakeAction,
  type IntakeState,
} from "./intake-flow";

const fact = (id: string, value: Fact["value"]): Fact => ({
  id,
  value,
  source: "user",
  confirmed: true,
});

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

/** Answers every open demo question (No, B permit, Italy) until done. */
function answerAll(s: IntakeState): IntakeState {
  for (let open = pendingAsk(s); open; open = pendingAsk(s)) {
    if (open.role !== "assistant" || open.ask?.kind !== "question") break;
    const q = open.ask.question;
    const answer =
      q.type === "boolean"
        ? booleanAnswer(false)
        : q.type === "choice"
          ? choiceAnswer(q, "B")
          : textAnswer("IT");
    if (!answer) throw new Error(`no answer for ${q.factId}`);
    s = intakeReducer(s, { type: "answer", factId: q.factId, answer });
  }
  return s;
}

describe("facts from the profile store (#56)", () => {
  const stored = [
    { ...fact("has_children", false), confirmed: true as const },
    { ...fact("permit", "B"), confirmed: true as const },
  ];

  it("a new conversation starts from the stored facts and skips their questions", () => {
    const s = run({ ...start, facts: stored }, { type: "confirm" });
    expect(s.facts.map((f) => f.id)).toEqual(
      expect.arrayContaining(["has_children", "permit"]),
    );
    expect(pendingAsk(s)).toMatchObject({
      ask: { question: { factId: "nationality" } },
    });
  });

  it("live mode sends the stored facts with its first request", () => {
    const s = run({
      type: "startLive",
      text: "I'm moving",
      packId: "vd-moving",
      facts: stored,
    });
    expect(s.request?.body.facts).toEqual(stored);
  });

  it("switching to the demo keeps the confirmed facts", () => {
    let s = run({
      type: "startLive",
      text: "I'm moving",
      packId: "vd-moving",
      facts: stored,
    });
    const id = s.request?.id ?? 0;
    s = intakeReducer(s, { type: "failed", id, code: "apertus_unavailable" });
    s = intakeReducer(s, { type: "useDemo", script: demoScript });
    expect(s.facts).toEqual(stored);
  });

  it("editing a fact during the questions only updates the facts", () => {
    const s = run(start, { type: "confirm" });
    const edited = { ...fact("has_dog", false), confirmed: true as const };
    const after = intakeReducer(s, { type: "editFact", fact: edited });
    expect(after.facts.find((f) => f.id === "has_dog")).toEqual(edited);
    expect(after.entries).toEqual(s.entries);
    expect(after.phase).toBe(s.phase);
  });

  it("removing a fact once done asks its question again (the plan waits)", () => {
    const done = answerAll(run(start, { type: "confirm" }));
    expect(done.phase).toBe("done");
    const s = intakeReducer(done, { type: "removeFacts", ids: ["permit"] });
    expect(s.facts.some((f) => f.id === "permit")).toBe(false);
    expect(s.phase).toBe("asking");
    expect(pendingAsk(s)).toMatchObject({
      ask: { question: { factId: "permit" } },
    });
    expect(s.entries.at(-2)).toMatchObject({
      role: "assistant",
      text: "Got it, I've updated what I know about you.",
    });
  });

  it("editing a fact once done in live mode asks the engine again", () => {
    const live: IntakeState = {
      ...answerAll(run(start, { type: "confirm" })),
      mode: "live",
      packId: "vd-moving",
    };
    const edited = { ...fact("has_car", false), confirmed: true as const };
    const s = intakeReducer(live, { type: "editFact", fact: edited });
    expect(s.phase).toBe("thinking");
    expect(s.request).toMatchObject({
      kind: "next",
      body: { packId: "vd-moving" },
    });
    expect(s.request?.body.facts).toContainEqual(edited);
  });

  it("removing the route chip removes both facts", () => {
    const s = intakeReducer(run(start, { type: "confirm" }), {
      type: "removeFacts",
      ids: ["from_municipality", "to_municipality"],
    });
    expect(s.facts.map((f) => f.id)).not.toContain("from_municipality");
    expect(s.facts.map((f) => f.id)).not.toContain("to_municipality");
  });

  it("adopts facts changed in another tab, and ignores an unchanged list", () => {
    const s = run(start, { type: "confirm" });
    expect(intakeReducer(s, { type: "factsChanged", facts: s.facts })).toBe(s);
    const after = intakeReducer(s, { type: "factsChanged", facts: stored });
    expect(after.facts).toEqual(stored);
  });

  it("ignores fact changes on the home screen", () => {
    expect(
      intakeReducer(initialIntakeState, {
        type: "factsChanged",
        facts: stored,
      }),
    ).toBe(initialIntakeState);
  });
});

describe("nextQuestion: what counts as answered (#125)", () => {
  const question: Question = {
    factId: "has_dog",
    type: "boolean",
    text: "Are you moving with a dog?",
    why: "Dogs are registered with your new commune.",
  };

  it("asks the question when no fact answers it", () => {
    expect(nextQuestion([question], [])).toBe(question);
  });

  it("stops asking once the fact is answered", () => {
    expect(nextQuestion([question], [fact("has_dog", true)])).toBeUndefined();
  });

  it("keeps asking when the fact has no value", () => {
    // "I don't know" cannot answer the question, and factChips renders no chip
    // for it either, so skipping it would leave nothing on screen.
    expect(nextQuestion([question], [fact("has_dog", null)])).toBe(question);
  });

  it("keeps asking when the fact is only a proposal", () => {
    // Non-negotiable 3: model output is a proposal until the user ticks it.
    const proposed: Fact = {
      id: "has_dog",
      value: true,
      source: "document",
      confirmed: false,
    };

    expect(nextQuestion([question], [proposed])).toBe(question);
  });

  it("asks again when an answer is edited back to no value", () => {
    const facts = [fact("has_dog", true), fact("has_dog", null)];

    expect(nextQuestion([question], facts)).toBe(question);
  });
});

describe("intakeReducer: free text with nothing left to ask (#134)", () => {
  /** Answers every question of the demo script, ending in phase "done". */
  function finish(): IntakeState {
    let s = run(start, { type: "confirm" });
    for (let i = 0; i < questions.length + 1; i++) {
      const open = pendingAsk(s);
      if (open?.role !== "assistant" || open.ask?.kind !== "question") break;
      const question = open.ask.question;
      const answer =
        question.type === "boolean"
          ? booleanAnswer(true)
          : question.type === "choice"
            ? choiceAnswer(question, question.options?.[0]?.value ?? "")
            : question.type === "date"
              ? dateAnswer("2027-03-01")
              : textAnswer("Lausanne");
      if (!answer) throw new Error(`no answer for ${question.factId}`);
      s = intakeReducer(s, {
        type: "answer",
        factId: question.factId,
        answer,
      });
    }
    return s;
  }

  it("reaches the done phase with a closing message", () => {
    const s = finish();
    expect(s.phase).toBe("done");
    expect(s.entries.at(-1)).toMatchObject({ text: messages.chat.done });
  });

  // The composer is disabled in "done", so this can only come from a
  // programmatic dispatch; before the fix it pushed a user bubble and no
  // reply at all, and the thread went silent with no way forward.
  it("ignores free text instead of answering with silence", () => {
    const s = finish();
    const after = intakeReducer(s, { type: "say", text: "and my bike?" });

    expect(after).toBe(s);
  });

  it("never leaves a user message as the last entry", () => {
    const after = intakeReducer(finish(), { type: "say", text: "hello?" });

    expect(after.entries.at(-1)?.role).toBe("assistant");
  });
});

describe("intakeReducer: correcting with no script (#134)", () => {
  /** Phase "correcting" with script null, as a failed /api/intake would give. */
  const stuck: IntakeState = {
    ...initialIntakeState,
    phase: "correcting",
    script: null,
  };

  it("replies and ends the flow instead of looping in silence", () => {
    const s = intakeReducer(stuck, { type: "say", text: "it's 2 March" });

    expect(s.phase).toBe("done");
    expect(s.entries.map((e) => e.role)).toEqual(["user", "assistant"]);
    expect(s.entries.at(-1)).toMatchObject({ text: messages.chat.noScript });
  });

  it("cannot be asked again once it has ended", () => {
    const ended = intakeReducer(stuck, { type: "say", text: "it's 2 March" });

    expect(intakeReducer(ended, { type: "say", text: "hello?" })).toBe(ended);
  });

  it("still restates when a script is there", () => {
    const s = intakeReducer(
      { ...stuck, script: demoScript },
      { type: "say", text: "it's 2 March" },
    );

    expect(s.phase).toBe("confirm");
  });
});
