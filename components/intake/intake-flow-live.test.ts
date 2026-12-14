// Co-authored-by: Claude Code <noreply@anthropic.com>
// Live mode: the reducer asks for /api/intake requests and handles answers.
import { describe, expect, it } from "vitest";
import type { IntakeResponse, Question } from "@/lib/schemas";
import { booleanAnswer } from "./answer-value";
import { demoScript } from "./demo-script";
import { localizeQuestion } from "./localize-question";
import {
  initialIntakeState,
  intakeReducer,
  pendingAsk,
  type IntakeAction,
  type IntakeState,
} from "./intake-flow";

const q = (factId: string, type: Question["type"]): Question => ({
  factId,
  text: `${factId}?`,
  why: "because",
  type,
});
const children = q("has_children", "boolean");
const nationality = q("nationality", "text");
/** What the chat shows: the catalogue's English wording. */
const childrenEn = localizeQuestion(children);
const nationalityEn = localizeQuestion(nationality);

const run = (state: IntakeState, ...actions: IntakeAction[]) =>
  actions.reduce(intakeReducer, state);

/** Answer the pending request with `response`. */
const reply = (state: IntakeState, response: IntakeResponse) => {
  if (!state.request) throw new Error("no pending request");
  return intakeReducer(state, {
    type: "response",
    id: state.request.id,
    response,
  });
};

const started = run(initialIntakeState, {
  type: "startLive",
  text: "Moving from Morges to Lausanne with my dog",
});

const classified = reply(started, {
  procedure: {
    packId: "vd-moving",
    confidence: 0.9,
    restatement: "You're moving from Morges to Lausanne with your dog?",
  },
  proposedFacts: [
    {
      id: "from_municipality",
      value: "Morges",
      source: "user",
      confirmed: false,
    },
    { id: "has_dog", value: true, source: "user", confirmed: false },
  ],
  next: [children, nationality],
  done: false,
});

describe("intakeReducer, live mode", () => {
  it("classifies the opening text first", () => {
    expect(started.phase).toBe("thinking");
    expect(started.request).toMatchObject({
      kind: "classify",
      body: { text: "Moving from Morges to Lausanne with my dog", facts: [] },
    });
  });

  it("restates and keeps proposals unconfirmed until Yes", () => {
    expect(classified.phase).toBe("confirm");
    expect(classified.request).toBeNull();
    expect(classified.facts).toEqual([]);
    const s = run(classified, { type: "confirm" });
    expect(s.facts.map((f) => [f.id, f.confirmed])).toEqual([
      ["from_municipality", true],
      ["has_dog", true],
    ]);
    expect(pendingAsk(s)).toMatchObject({
      ask: { kind: "question", question: childrenEn },
    });
    expect(s.entries.at(-1)?.text).toBe(
      "Are school-age children moving with you?",
    );
  });

  it("ignores answers to stale requests", () => {
    expect(
      intakeReducer(started, {
        type: "response",
        id: started.requestSeq + 1,
        response: { proposedFacts: [], next: [], done: true },
      }),
    ).toBe(started);
  });

  it("asks the server what is next after a widget answer", () => {
    const s = run(
      classified,
      { type: "confirm" },
      { type: "answer", factId: "has_children", answer: booleanAnswer(false) },
    );
    expect(s.request).toMatchObject({
      kind: "next",
      body: { packId: "vd-moving" },
    });
    expect(s.request?.body.facts.map((f) => f.id)).toContain("has_children");
    const done = reply(s, { proposedFacts: [], next: [], done: true });
    expect(done.phase).toBe("done");
  });

  it("reads typed answers and confirms them with Yes", () => {
    let s = run(
      classified,
      { type: "confirm" },
      { type: "answer", factId: "has_children", answer: booleanAnswer(true) },
    );
    s = reply(s, { proposedFacts: [], next: [nationality], done: false });
    s = run(s, { type: "say", text: "I'm Italian" });
    expect(s.request).toMatchObject({
      kind: "read",
      body: {
        text: "Moving from Morges to Lausanne with my dog\nI'm Italian",
        answering: nationalityEn,
      },
    });
    s = reply(s, {
      proposedFacts: [
        { id: "nationality", value: "IT", source: "user", confirmed: false },
      ],
      next: [nationality],
      done: false,
    });
    expect(s.phase).toBe("understood");
    expect(s.entries.at(-1)?.text).toBe("I understood: Italy. Is that right?");
    expect(s.facts.some((f) => f.id === "nationality")).toBe(false);

    s = run(s, { type: "confirm" });
    expect(s.facts.find((f) => f.id === "nationality")).toMatchObject({
      value: "IT",
      confirmed: true,
    });
    expect(s.request?.kind).toBe("next");
  });

  it("sends the whole conversation and the facts with every typed answer", () => {
    let s = run(classified, { type: "confirm" }, { type: "say", text: "hmm" });
    s = reply(s, { proposedFacts: [], next: [children], done: false });
    s = run(s, { type: "say", text: "two kids, and I meant Renens" });
    expect(s.request?.kind).toBe("read");
    expect(s.request?.body.text).toBe(
      "Moving from Morges to Lausanne with my dog\nhmm\ntwo kids, and I meant Renens",
    );
    expect(s.request?.body.facts.map((f) => f.id)).toContain(
      "from_municipality",
    );
  });

  it("asks the question again when a typed answer can't be read", () => {
    let s = run(classified, { type: "confirm" }, { type: "say", text: "hmm" });
    s = reply(s, { proposedFacts: [], next: [children], done: false });
    expect(s.phase).toBe("asking");
    expect(pendingAsk(s)).toMatchObject({
      ask: { kind: "question", question: childrenEn },
    });
  });

  it("shows Apertus's reply when a typed answer can't be used", () => {
    let s = run(
      classified,
      { type: "confirm" },
      { type: "say", text: "Fribourg" },
    );
    s = reply(s, {
      clarify: "Fribourg is in the canton of Fribourg, not Vaud.",
      proposedFacts: [],
      next: [children],
      done: false,
    });
    expect(s.phase).toBe("asking");
    // The reply itself carries the answer widget: no repeated question.
    expect(pendingAsk(s)).toMatchObject({
      text: "Fribourg is in the canton of Fribourg, not Vaud.",
      ask: { kind: "question", question: childrenEn },
    });
  });

  it("confirms every fact read from one typed answer together", () => {
    let s = run(
      classified,
      { type: "confirm" },
      { type: "say", text: "yes, and a car" },
    );
    s = reply(s, {
      proposedFacts: [
        { id: "has_car", value: true, source: "user", confirmed: false },
        { id: "has_children", value: true, source: "user", confirmed: false },
      ],
      next: [],
      done: true,
    });
    expect(s.phase).toBe("understood");
    expect(s.entries.at(-1)?.text).toBe(
      "I understood: Children, Car. Is that right?",
    );
    s = run(s, { type: "confirm" });
    expect(
      s.facts.filter((f) => f.id === "has_car" || f.id === "has_children"),
    ).toHaveLength(2);
  });

  it("shows a note on left-out communes before the restatement", () => {
    const s = reply(started, {
      procedure: {
        packId: "vd-moving",
        confidence: 0.9,
        restatement: "You're moving from Morges. Is that right?",
      },
      clarify: "Fribourg is not in Vaud.",
      proposedFacts: [],
      next: [],
      done: false,
    });
    expect(s.entries.slice(-2).map((e) => e.text)).toEqual([
      "Fribourg is not in Vaud.",
      "You're moving from Morges. Is that right?",
    ]);
    expect(pendingAsk(s)).toMatchObject({ ask: { kind: "restatement" } });
  });

  it("re-classifies a correction with everything the user said", () => {
    const s = run(
      classified,
      { type: "reject" },
      { type: "say", text: "It's Renens, not Lausanne" },
    );
    expect(s.request).toMatchObject({
      kind: "classify",
      body: {
        text: "Moving from Morges to Lausanne with my dog\nIt's Renens, not Lausanne",
      },
    });
  });

  it("asks for more when the procedure is unclear", () => {
    const s = reply(started, {
      clarify: "Which procedure?",
      proposedFacts: [],
      next: [],
      done: false,
    });
    expect(s.phase).toBe("clarifying");
    expect(s.entries.at(-1)?.text).toBe("Which procedure?");
    expect(run(s, { type: "say", text: "moving" }).request?.kind).toBe(
      "classify",
    );
  });

  describe("a procedure without a pack (AI-drafted tier)", () => {
    const bornAbroad = q("born_abroad", "boolean");
    const birthPlace = q("birth_place", "text");
    const drafted = reply(started, {
      procedure: {
        packId: null,
        confidence: 0.9,
        restatement: "You want to declare your baby's birth?",
        task: "Declare a birth in Vaud",
      },
      proposedFacts: [
        { id: "born_abroad", value: false, source: "user", confirmed: false },
      ],
      next: [bornAbroad, birthPlace],
      done: false,
    });

    it("restates, then asks the drafted questions without the server", () => {
      expect(drafted.phase).toBe("confirm");
      expect(drafted.packId).toBeNull();
      expect(drafted.task).toBe("Declare a birth in Vaud");
      // Yes confirms born_abroad, so the next question is birth_place.
      const asking = run(drafted, { type: "confirm" });
      expect(asking.request).toBeNull();
      expect(asking.phase).toBe("asking");
      expect(pendingAsk(asking)).toMatchObject({
        ask: { kind: "question", question: birthPlace },
      });
    });

    it("reads a typed answer on the server, then finishes locally", () => {
      const asking = run(drafted, { type: "confirm" });
      const read = run(asking, { type: "say", text: "In Lausanne" });
      expect(read.request).toMatchObject({
        kind: "read",
        body: { packId: null, answering: birthPlace },
      });
      const understood = reply(read, {
        proposedFacts: [
          {
            id: "birth_place",
            value: "Lausanne",
            source: "user",
            confirmed: false,
          },
        ],
        next: [],
        done: true,
      });
      expect(understood.phase).toBe("understood");
      const done = run(understood, { type: "confirm" });
      expect(done.request).toBeNull();
      expect(done.phase).toBe("done");
      expect(done.facts.map((f) => f.id)).toEqual([
        "born_abroad",
        "birth_place",
      ]);
    });

    it("takes a widget answer locally", () => {
      const noProposals = reply(started, {
        procedure: {
          packId: null,
          confidence: 0.9,
          restatement: "Birth?",
          task: "Declare a birth in Vaud",
        },
        proposedFacts: [],
        next: [bornAbroad],
        done: false,
      });
      const asking = run(noProposals, { type: "confirm" });
      const done = run(asking, {
        type: "answer",
        factId: "born_abroad",
        answer: booleanAnswer(true),
      });
      expect(done.request).toBeNull();
      expect(done.phase).toBe("done");
    });

    it("goes straight to the plan when nothing needs asking", () => {
      const nothing = reply(started, {
        procedure: {
          packId: null,
          confidence: 0.9,
          restatement: "Birth?",
          task: "Declare a birth in Vaud",
        },
        proposedFacts: [],
        next: [],
        done: true,
      });
      expect(run(nothing, { type: "confirm" }).phase).toBe("done");
    });
  });

  it("offers retry and the demo when the API fails", () => {
    const failed = intakeReducer(started, {
      type: "failed",
      id: started.request?.id ?? -1,
      code: "apertus_unavailable",
    });
    expect(failed.phase).toBe("failed");
    expect(failed.request).toBeNull();

    const retried = run(failed, { type: "retry" });
    expect(retried.request).toMatchObject({
      kind: "classify",
      id: failed.requestSeq + 1,
    });

    const demo = run(failed, { type: "useDemo", script: demoScript });
    expect(demo.mode).toBe("demo");
    expect(demo.phase).toBe("confirm");
    expect(demo.entries[0]?.text).toBe(
      "Moving from Morges to Lausanne with my dog",
    );
    expect(pendingAsk(demo)).toMatchObject({ ask: { kind: "restatement" } });
  });

  it("skips classifying when a procedure was picked", () => {
    const s = run(initialIntakeState, {
      type: "startLive",
      text: "I'm moving",
      packId: "vd-moving",
    });
    expect(s.request).toMatchObject({
      kind: "begin",
      body: { packId: "vd-moving", facts: [] },
    });
    const asking = reply(s, {
      proposedFacts: [],
      next: [children],
      done: false,
    });
    expect(asking.phase).toBe("asking");
    expect(pendingAsk(asking)).toMatchObject({
      ask: { kind: "question", question: childrenEn },
    });
  });

  it("classifies when a picked procedure has no pack", () => {
    const none = run(initialIntakeState, {
      type: "startLive",
      text: "Become Swiss",
      packId: null,
    });
    expect(none.request).toMatchObject({
      kind: "classify",
      body: { text: "Become Swiss" },
    });

    const missing = run(initialIntakeState, {
      type: "startLive",
      text: "I'm getting married",
      packId: "marriage",
    });
    const s = intakeReducer(missing, {
      type: "failed",
      id: missing.request?.id ?? -1,
      code: "unknown_pack",
    });
    expect(s.packId).toBeUndefined();
    expect(s.request).toMatchObject({
      kind: "classify",
      body: { text: "I'm getting married" },
    });
  });

  describe("in mock mode", () => {
    const mockStart = run(initialIntakeState, {
      type: "startLive",
      text: "Moving with my dog",
      fallback: demoScript,
    });

    it("starts the demo when the opening text has no recording", () => {
      const s = intakeReducer(mockStart, {
        type: "failed",
        id: mockStart.request?.id ?? -1,
        code: "apertus_unavailable",
      });
      expect(s.mode).toBe("demo");
      expect(s.phase).toBe("confirm");
      expect(s.entries.map((e) => e.text)).not.toContain(
        "I can't reach Apertus right now. You can try again, or try the demo with a sample move.",
      );
    });

    it("asks for the widget when a typed answer has no recording", () => {
      let s = run(initialIntakeState, {
        type: "startLive",
        text: "I'm moving",
        packId: "vd-moving",
        fallback: demoScript,
      });
      s = reply(s, { proposedFacts: [], next: [children], done: false });
      s = run(s, { type: "say", text: "two kids" });
      s = intakeReducer(s, {
        type: "failed",
        id: s.request?.id ?? -1,
        code: "apertus_unavailable",
      });
      expect(s.phase).toBe("asking");
      expect(s.mode).toBe("live");
      expect(pendingAsk(s)).toMatchObject({
        ask: { kind: "question", question: childrenEn },
      });
    });
  });
});
