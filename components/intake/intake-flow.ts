// Co-authored-by: Claude Code <noreply@anthropic.com>
// The intake conversation as a pure reducer: restatement → Yes / Not quite →
// one question at a time → done. Until /api/intake is wired (#53) it runs on
// a fixture script (demo-script.ts); the reducer itself stays the same.
import { answeredFacts } from "@/lib/facts";
import type { ConfirmedFact, Fact, Question } from "@/lib/schemas";
import { messages } from "@/lib/i18n/messages";
import type { Answer } from "./answer-value";

/** What the assistant would get back from /api/intake for the opening text. */
export type IntakeScript = {
  restatement: string;
  /** Facts read from the opening text: proposals until the user says Yes. */
  proposed: Fact[];
  /** Candidate questions; only those whose fact is still unknown are asked. */
  questions: Question[];
};

export type Entry =
  | { id: number; role: "user"; text: string }
  | {
      id: number;
      role: "assistant";
      text: string;
      /** What the assistant waits for after this message, if anything. */
      ask?: { kind: "restatement" } | { kind: "question"; question: Question };
    };

export type Phase = "home" | "confirm" | "correcting" | "asking" | "done";

export type IntakeState = {
  phase: Phase;
  entries: Entry[];
  proposed: Fact[];
  facts: ConfirmedFact[];
  script: IntakeScript | null;
};

export type IntakeAction =
  | { type: "start"; text: string; script: IntakeScript }
  | { type: "confirm" }
  | { type: "reject" }
  | { type: "say"; text: string }
  | { type: "answer"; factId: string; answer: Answer }
  | { type: "reset" };

export const initialIntakeState: IntakeState = {
  phase: "home",
  entries: [],
  proposed: [],
  facts: [],
  script: null,
};

const t = messages.chat;

function push(
  state: IntakeState,
  ...entries: (
    | Omit<Extract<Entry, { role: "user" }>, "id">
    | Omit<Extract<Entry, { role: "assistant" }>, "id">
  )[]
): Entry[] {
  let id = state.entries.length;
  return [
    ...state.entries,
    ...entries.map((e) => ({ ...e, id: id++ }) as Entry),
  ];
}

/**
 * The next question whose fact is still unanswered, if any.
 *
 * "Unanswered" is `isAnswered` from lib/facts, the same test the engine uses:
 * a fact only counts once the user has confirmed it and it has a value. An
 * id on its own is not enough — a proposal the user never ticked, or an
 * "I don't know", would otherwise skip the question and leave nothing on
 * screen, since factChips renders no chip for either.
 */
export function nextQuestion(
  questions: readonly Question[],
  facts: readonly Fact[],
): Question | undefined {
  const answered = answeredFacts(facts);
  return questions.find((q) => !answered.has(q.factId));
}

/** The question or restatement the user should answer now, if any. */
export function pendingAsk(state: IntakeState): Entry | undefined {
  if (state.phase !== "confirm" && state.phase !== "asking") return undefined;
  const last = state.entries.at(-1);
  return last?.role === "assistant" && last.ask ? last : undefined;
}

function askNextOrFinish(
  state: IntakeState,
  facts: ConfirmedFact[],
  lead: string | null,
  userText: string,
): IntakeState {
  const question = nextQuestion(state.script?.questions ?? [], facts);
  const leadEntry = lead ? [{ role: "assistant" as const, text: lead }] : [];
  if (!question) {
    return {
      ...state,
      phase: "done",
      facts,
      entries: push(state, { role: "user", text: userText }, ...leadEntry, {
        role: "assistant",
        text: t.done,
      }),
    };
  }
  return {
    ...state,
    phase: "asking",
    facts,
    entries: push(state, { role: "user", text: userText }, ...leadEntry, {
      role: "assistant",
      text: question.text,
      ask: { kind: "question", question },
    }),
  };
}

export function intakeReducer(
  state: IntakeState,
  action: IntakeAction,
): IntakeState {
  switch (action.type) {
    case "reset":
      return initialIntakeState;

    case "start":
      if (state.phase !== "home") return state;
      return {
        ...initialIntakeState,
        phase: "confirm",
        script: action.script,
        proposed: action.script.proposed.map((f) => ({
          ...f,
          confirmed: false,
        })),
        entries: [
          { id: 0, role: "user", text: action.text },
          {
            id: 1,
            role: "assistant",
            text: action.script.restatement,
            ask: { kind: "restatement" },
          },
        ],
      };

    case "confirm": {
      if (state.phase !== "confirm") return state;
      // Non-negotiable 3: proposals become facts only on this explicit Yes.
      const confirmed = state.proposed.map((f): ConfirmedFact => ({
        ...f,
        confirmed: true,
      }));
      return askNextOrFinish(
        { ...state, proposed: [] },
        [...state.facts, ...confirmed],
        t.confirmed,
        messages.answers.yes,
      );
    }

    case "reject":
      if (state.phase !== "confirm") return state;
      return {
        ...state,
        phase: "correcting",
        entries: push(
          state,
          { role: "user", text: messages.answers.notQuite },
          { role: "assistant", text: t.correct },
        ),
      };

    case "say": {
      if (state.phase === "home") return state;
      if (state.phase === "correcting" && state.script) {
        // The demo can't re-extract facts from text; restate and ask again.
        return {
          ...state,
          phase: "confirm",
          entries: push(
            state,
            { role: "user", text: action.text },
            { role: "assistant", text: t.demoNoUpdate },
            {
              role: "assistant",
              text: state.script.restatement,
              ask: { kind: "restatement" },
            },
          ),
        };
      }
      // Free text outside a correction is kept in the thread; any open
      // question is asked again so it stays the last message.
      const open = pendingAsk(state);
      return {
        ...state,
        entries: push(
          state,
          { role: "user", text: action.text },
          ...(open?.role === "assistant"
            ? [{ role: "assistant" as const, text: open.text, ask: open.ask }]
            : []),
        ),
      };
    }

    case "answer": {
      const open = pendingAsk(state);
      if (
        state.phase !== "asking" ||
        open?.role !== "assistant" ||
        open.ask?.kind !== "question" ||
        open.ask.question.factId !== action.factId
      ) {
        return state;
      }
      const fact: ConfirmedFact = {
        id: action.factId,
        value: action.answer.value,
        source: "user",
        confirmed: true,
      };
      return askNextOrFinish(
        state,
        [...state.facts.filter((f) => f.id !== fact.id), fact],
        null,
        action.answer.label,
      );
    }
  }
}
