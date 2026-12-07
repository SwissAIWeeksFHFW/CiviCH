// Co-authored-by: Claude Code <noreply@anthropic.com>
// The intake conversation as a pure reducer: restatement → Yes / Not quite →
// one question at a time → done.
//
// Live mode talks to /api/intake: the reducer never fetches, it sets
// `request` and IntakeApp sends it, then dispatches `response` or `failed`.
// Demo mode runs on a fixture script (demo-script.ts) and needs no server;
// it is the fallback when Apertus can't be reached.
import { answeredFacts } from "@/lib/facts";
import { format } from "@/lib/i18n/format";
import { messages } from "@/lib/i18n/messages";
import {
  FUTURE_YEARS,
  PAST_MONTHS,
  otherCanton,
  parseDateText,
  unusualDate,
  validateFact,
  vaudCommune,
} from "@/lib/intake/validate-fact";
import {
  INTAKE_TEXT_MAX,
  type ConfirmedFact,
  type Fact,
  type IntakeRequest,
  type IntakeResponse,
  type PackFact,
  type Question,
} from "@/lib/schemas";
import { MAX_TEXT_ANSWER, type Answer } from "./answer-value";
import type { IntakeFailure } from "./intake-api";
import { factChips } from "./fact-chips";
import { localizeQuestion } from "./localize-question";

/** What the assistant would get back from /api/intake for the opening text. */
export type IntakeScript = {
  restatement: string;
  /** Facts read from the opening text: proposals until the user says Yes. */
  proposed: Fact[];
  /** Candidate questions; only those whose fact is still unknown are asked. */
  questions: Question[];
};

type Ask =
  | { kind: "restatement" }
  /** "I understood: …" after a typed answer, confirmed with Yes / Not quite. */
  | { kind: "understood" }
  | { kind: "question"; question: Question }
  /**
   * The user named a place outside Vaud as their origin (#194): go on with
   * the Vaud steps only (Yes, then `question` again) or stop (No).
   */
  | { kind: "outsideVaud"; question: Question };

export type Entry =
  | { id: number; role: "user"; text: string }
  | {
      id: number;
      role: "assistant";
      text: string;
      /** What the assistant waits for after this message, if anything. */
      ask?: Ask;
    };

export type Phase =
  | "home"
  /** Waiting for /api/intake. */
  | "thinking"
  /** The procedure was unclear; the next message is classified again. */
  | "clarifying"
  | "confirm"
  | "correcting"
  | "asking"
  /** A typed answer was read; waiting for Yes / Not quite. */
  | "understood"
  | "done"
  /** /api/intake failed; offer to try again or switch to the demo. */
  | "failed";

/**
 * - classify: read the opening text (or a correction) into a procedure.
 * - begin: the user picked a procedure; ask the engine for its questions.
 * - read: read a typed answer to the open question.
 * - next: the user confirmed a fact; ask the engine what is left.
 */
export type IntakeRequestKind = "classify" | "begin" | "read" | "next";

export type PendingRequest = {
  id: number;
  kind: IntakeRequestKind;
  body: IntakeRequest;
};

export type IntakeState = {
  phase: Phase;
  mode: "live" | "demo";
  entries: Entry[];
  proposed: Fact[];
  facts: ConfirmedFact[];
  script: IntakeScript | null;
  /** Questions still to ask, in order (the engine's `next` in live mode). */
  questions: Question[];
  /** Every question seen so far, for chip labels. */
  seen: Question[];
  /** What the user wrote to describe the procedure, for (re)classifying. */
  context: string;
  /**
   * The procedure's pack; null for one without a pack (AI-drafted tier,
   * whose questions Apertus drafted and the browser asks itself); undefined
   * until the procedure is known.
   */
  packId: string | null | undefined;
  /** AI-drafted tier: the procedure in a few words, for /api/plan. */
  task: string | undefined;
  /** The request IntakeApp should send now, if any. */
  request: PendingRequest | null;
  /** The last request sent, so a failure can be retried. */
  lastRequest: PendingRequest | null;
  requestSeq: number;
  /**
   * Mock mode only: the demo script to switch to when a request has no
   * recording, instead of an error (the demo must always work offline).
   */
  fallback: IntakeScript | null;
};

export type IntakeAction =
  | {
      type: "start";
      text: string;
      script: IntakeScript;
      /** Facts the profile store already holds (#56): not asked again. */
      facts?: ConfirmedFact[];
    }
  | {
      type: "startLive";
      text: string;
      /** Facts the profile store already holds (#56): not asked again. */
      facts?: ConfirmedFact[];
      /** Picked on the home screen: skip classifying. null = no pack. */
      packId?: string | null;
      fallback?: IntakeScript | null;
    }
  | {
      type: "response";
      id: number;
      response: IntakeResponse;
      /** Today as YYYY-MM-DD, for the date checks; defaults to the clock. */
      today?: string;
    }
  | { type: "failed"; id: number; code: IntakeFailure }
  | { type: "retry" }
  | { type: "useDemo"; script: IntakeScript }
  | { type: "confirm" }
  | { type: "reject" }
  | {
      type: "say";
      text: string;
      /** Today as YYYY-MM-DD, for reading dates; defaults to the clock. */
      today?: string;
    }
  | { type: "answer"; factId: string; answer: Answer }
  /** The user changed a fact on its chip ("What I know about you", #56). */
  | { type: "editFact"; fact: ConfirmedFact }
  /** The user removed a chip's facts (the route chip holds two). */
  | { type: "removeFacts"; ids: string[] }
  /** Another tab changed the stored profile: adopt its facts. */
  | { type: "factsChanged"; facts: ConfirmedFact[] }
  | { type: "reset" };

export const initialIntakeState: IntakeState = {
  phase: "home",
  mode: "demo",
  entries: [],
  proposed: [],
  facts: [],
  script: null,
  questions: [],
  seen: [],
  context: "",
  packId: undefined,
  task: undefined,
  request: null,
  lastRequest: null,
  requestSeq: 0,
  fallback: null,
};

const t = messages.chat;

type NewEntry =
  | Omit<Extract<Entry, { role: "user" }>, "id">
  | Omit<Extract<Entry, { role: "assistant" }>, "id">;

function push(state: IntakeState, ...entries: NewEntry[]): Entry[] {
  let id = state.entries.length;
  return [
    ...state.entries,
    ...entries.map((e) => ({ ...e, id: id++ }) as Entry),
  ];
}

/** Keep the newest text when the user's messages add up past the limit. */
const clip = (text: string) => text.slice(-INTAKE_TEXT_MAX);

function withRequest(
  state: IntakeState,
  kind: IntakeRequestKind,
  body: IntakeRequest,
): IntakeState {
  const request = { id: state.requestSeq + 1, kind, body };
  return {
    ...state,
    phase: "thinking",
    request,
    lastRequest: request,
    requestSeq: request.id,
  };
}

function remember(seen: Question[], next: Question[]): Question[] {
  const known = new Set(seen.map((q) => q.factId));
  return [...seen, ...next.filter((q) => !known.has(q.factId))];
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
  if (
    state.phase !== "confirm" &&
    state.phase !== "asking" &&
    state.phase !== "understood"
  ) {
    return undefined;
  }
  const last = state.entries.at(-1);
  return last?.role === "assistant" && last.ask ? last : undefined;
}

function openQuestion(state: IntakeState): Question | undefined {
  const open = pendingAsk(state);
  return open?.role === "assistant" && open.ask?.kind === "question"
    ? open.ask.question
    : undefined;
}

function askNextOrFinish(
  state: IntakeState,
  facts: ConfirmedFact[],
  ...lead: NewEntry[]
): IntakeState {
  const question = nextQuestion(state.questions, facts);
  return {
    ...state,
    phase: question ? "asking" : "done",
    facts,
    entries: push(
      state,
      ...lead,
      question
        ? {
            role: "assistant",
            text: question.text,
            ask: { kind: "question", question },
          }
        : { role: "assistant", text: t.done },
    ),
  };
}

function withFact(facts: ConfirmedFact[], fact: ConfirmedFact) {
  return [...facts.filter((f) => f.id !== fact.id), fact];
}

const sameFacts = (a: readonly Fact[], b: readonly Fact[]) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * The user's facts changed outside the question flow (#56). Once all
 * questions were answered, what to ask (and so the plan) depends on the new
 * facts: live mode asks the engine again, the demo re-checks its script. A
 * removed fact is then asked again, and the plan waits until it is. During
 * the questions the next answer already sends the new facts.
 */
function withChangedFacts(
  state: IntakeState,
  facts: ConfirmedFact[],
): IntakeState {
  if (sameFacts(state.facts, facts)) return state;
  const updated = { ...state, facts };
  if (state.phase !== "done") return updated;
  if (state.mode === "live") {
    // A procedure without a pack has no engine to ask again.
    if (state.packId === undefined || state.packId === null) return updated;
    return withRequest(
      {
        ...updated,
        entries: push(state, { role: "assistant", text: t.factsUpdated }),
      },
      "next",
      { text: t.factsUpdated, packId: state.packId, facts },
    );
  }
  return askNextOrFinish(updated, facts, {
    role: "assistant",
    text: t.factsUpdated,
  });
}

const clockToday = () => new Date().toISOString().slice(0, 10);

/** The pack fact a question was made from, for the shared validator. */
export function packFactOf(q: Question): PackFact {
  return {
    id: q.factId,
    type: q.type,
    question: q.text,
    why: q.why,
    ...(q.options && { options: q.options.map((o) => o.value) }),
  };
}

/**
 * Proposals checked with the shared validator (#194): values normalised
 * (a commune's official name), invalid ones dropped so they are asked
 * instead of accepted. Facts no question describes and "I don't know"
 * pass unchanged.
 */
function checkProposals(
  proposals: readonly Fact[],
  questions: readonly Question[],
  today: string,
): Fact[] {
  return proposals.flatMap((f) => {
    const q = questions.find((q) => q.factId === f.id);
    if (!q || f.value === null) return [f];
    const check = validateFact(packFactOf(q), f.value, today);
    return check.status === "invalid" ? [] : [{ ...f, value: check.value }];
  });
}

/** "Careful: …" before a date far from today (#194), or nothing. */
function dateWarnings(
  proposals: readonly Fact[],
  questions: readonly Question[],
  today: string,
): NewEntry[] {
  return proposals.flatMap((f): NewEntry[] => {
    const q = questions.find((q) => q.factId === f.id);
    if (q?.type !== "date" || typeof f.value !== "string") return [];
    const reason = unusualDate(f.value, today);
    if (!reason) return [];
    return [
      {
        role: "assistant",
        text:
          reason === "date_past"
            ? format(t.dateUnusualPast, { months: String(PAST_MONTHS) })
            : format(t.dateUnusualFuture, { years: String(FUTURE_YEARS) }),
      },
    ];
  });
}

/** "I understood: …": typed answers wait for Yes / Not quite. */
function understood(
  state: IntakeState,
  proposals: Fact[],
  question: Question,
  today: string,
  ...lead: NewEntry[]
): IntakeState {
  const seen = remember(state.seen, [question]);
  const chips = factChips(
    proposals.map((f) => ({ ...f, confirmed: true })),
    seen,
  );
  const label =
    chips.map((c) => c.label).join(", ") || String(proposals[0]?.value);
  return {
    ...state,
    phase: "understood",
    proposed: proposals,
    entries: push(state, ...lead, ...dateWarnings(proposals, seen, today), {
      role: "assistant",
      text: format(t.understood, { answer: label }),
      ask: { kind: "understood" },
    }),
  };
}

const YES = new Set(["yes", "y", "yep", "yeah", "oui", "ja", "si"]);
const NO = new Set(["no", "n", "nope", "non", "nein"]);

const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[.!]+$/, "")
    .trim();

/** A typed answer to `question` read without the model, if it is one. */
function typedValue(
  question: Question,
  text: string,
  today: string,
  mode: IntakeState["mode"],
): Fact["value"] | undefined {
  const s = plain(text);
  switch (question.type) {
    case "date":
      return parseDateText(text, today) ?? undefined;
    case "municipality":
      return vaudCommune(text);
    case "boolean":
      return YES.has(s) ? true : NO.has(s) ? false : undefined;
    case "choice":
      return question.options?.find(
        (o) => plain(o.label) === s || plain(o.value) === s,
      )?.value;
    case "text":
      // Live mode lets Apertus read free text ("I'm Italian" → IT); the
      // demo keeps what was typed.
      return mode === "demo"
        ? text.trim().slice(0, MAX_TEXT_ANSWER) || undefined
        : undefined;
    default:
      return undefined;
  }
}

/**
 * Read a typed answer to the open question in code (#194): a date ("20
 * May", "next month"), a Vaud commune by its name, Yes / No, an option.
 * A place outside Vaud is never accepted silently. undefined when the
 * text is none of these; live mode then asks Apertus.
 */
function readTyped(
  state: IntakeState,
  question: Question,
  text: string,
  today: string,
): IntakeState | undefined {
  const typed: NewEntry = { role: "user", text };
  const canton = question.type === "municipality" ? otherCanton(text) : null;
  if (canton) {
    // vd-moving's destination: nothing to plan outside Vaud, ask again.
    const destination = question.factId === "to_municipality";
    return {
      ...state,
      phase: "asking",
      entries: push(state, typed, {
        role: "assistant",
        text: format(destination ? t.destinationOutsideVaud : t.outsideVaud, {
          canton,
        }),
        ask: destination
          ? { kind: "question", question }
          : { kind: "outsideVaud", question },
      }),
    };
  }
  const value = typedValue(question, text, today, state.mode);
  if (value === undefined) return undefined;
  return understood(
    state,
    [{ id: question.factId, value, source: "user", confirmed: false }],
    question,
    today,
    typed,
  );
}

/** What to say in demo mode when a typed answer can't be read. */
function unreadLead(question: Question): string {
  if (question.type === "date") return t.couldNotReadDate;
  if (question.type === "municipality") return t.notVaudCommune;
  return t.typedOffline;
}

function onResponse(
  state: IntakeState,
  kind: IntakeRequestKind,
  r: IntakeResponse,
  answering: Question | undefined,
  today: string,
): IntakeState {
  const next = r.next.map(localizeQuestion);
  const base: IntakeState = {
    ...state,
    request: null,
    questions: next,
    seen: remember(state.seen, next),
  };
  switch (kind) {
    case "classify":
      if (!r.procedure) {
        return {
          ...base,
          phase: "clarifying",
          entries: push(state, {
            role: "assistant",
            text: r.clarify ?? t.clarify,
          }),
        };
      }
      return {
        ...base,
        phase: "confirm",
        // null: no pack, the questions are Apertus's (AI-drafted tier).
        packId: r.procedure.packId,
        task: r.procedure.task,
        proposed: checkProposals(r.proposedFacts, base.seen, today),
        entries: push(
          state,
          // Apertus's note on what it left out, e.g. a commune in another
          // canton, comes before the restatement the user confirms.
          ...(r.clarify
            ? [{ role: "assistant" as const, text: r.clarify }]
            : []),
          ...dateWarnings(r.proposedFacts, base.seen, today),
          {
            role: "assistant",
            text: r.procedure.restatement,
            ask: { kind: "restatement" },
          },
        ),
      };

    case "read": {
      const checked = checkProposals(
        r.proposedFacts,
        answering ? remember(state.seen, [answering]) : state.seen,
        today,
      );
      const proposal = checked.find((f) => f.id === answering?.factId);
      if (
        answering &&
        !proposal &&
        r.proposedFacts.some((f) => f.id === answering.factId)
      ) {
        // Apertus read a value the validator refuses, e.g. a commune
        // outside Vaud: ask again instead of accepting it (#194).
        return {
          ...base,
          questions: state.questions,
          phase: "asking",
          entries: push(state, ...reask(unreadLead(answering), answering)),
        };
      }
      if (!proposal || !answering) {
        // Apertus's own reply to what the user said. It already asks again,
        // so the answer widget goes right under it.
        return {
          ...base,
          questions: state.questions,
          phase: "asking",
          entries: push(
            state,
            ...(r.clarify && answering
              ? [
                  {
                    role: "assistant" as const,
                    text: r.clarify,
                    ask: { kind: "question" as const, question: answering },
                  },
                ]
              : reask(t.couldNotRead, answering)),
          ),
        };
      }
      // The asked fact first, then anything else stated in the same answer.
      return understood(
        { ...base, questions: state.questions },
        [proposal, ...checked.filter((f) => f !== proposal)],
        answering,
        today,
      );
    }

    case "begin":
      return askNextOrFinish(base, state.facts, {
        role: "assistant",
        text: t.begin,
      });

    case "next":
      return askNextOrFinish(base, state.facts);
  }
}

/** Restart the conversation from the user's first words on the demo script. */
function startDemo(state: IntakeState, script: IntakeScript): IntakeState {
  const demo = intakeReducer(initialIntakeState, {
    type: "start",
    text: state.entries[0]?.role === "user" ? state.entries[0].text : "",
    script,
    // Keep what the user already confirmed (and the profile store holds).
    facts: state.facts,
  });
  return {
    ...demo,
    entries: push(
      state,
      { role: "assistant", text: t.demoStarted },
      ...demo.entries.slice(1),
    ),
  };
}

function reask(lead: string, question: Question | undefined): NewEntry[] {
  return [
    { role: "assistant", text: lead },
    ...(question
      ? [
          {
            role: "assistant" as const,
            text: question.text,
            ask: { kind: "question" as const, question },
          },
        ]
      : []),
  ];
}

export function intakeReducer(
  state: IntakeState,
  action: IntakeAction,
): IntakeState {
  switch (action.type) {
    case "reset":
      return initialIntakeState;

    case "editFact":
      if (state.phase === "home") return state;
      return withChangedFacts(state, withFact(state.facts, action.fact));

    case "removeFacts":
      if (state.phase === "home") return state;
      return withChangedFacts(
        state,
        state.facts.filter((f) => !action.ids.includes(f.id)),
      );

    case "factsChanged":
      if (state.phase === "home") return state;
      return withChangedFacts(state, action.facts);

    case "start":
      if (state.phase !== "home") return state;
      return {
        ...initialIntakeState,
        phase: "confirm",
        mode: "demo",
        script: action.script,
        questions: action.script.questions,
        seen: action.script.questions,
        context: action.text,
        facts: action.facts ?? [],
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

    case "startLive": {
      if (state.phase !== "home") return state;
      const started: IntakeState = {
        ...initialIntakeState,
        mode: "live",
        fallback: action.fallback ?? null,
        context: clip(action.text),
        facts: action.facts ?? [],
        entries: [{ id: 0, role: "user", text: action.text }],
      };
      // No pack (picked on the home screen): Apertus scopes the procedure.
      if (action.packId !== undefined && action.packId !== null) {
        // The procedure is known: no model call, the engine asks.
        return withRequest({ ...started, packId: action.packId }, "begin", {
          text: clip(action.text),
          packId: action.packId,
          facts: started.facts,
        });
      }
      return withRequest(started, "classify", {
        text: clip(action.text),
        facts: started.facts,
      });
    }

    case "response": {
      if (state.request?.id !== action.id) return state;
      return onResponse(
        state,
        state.request.kind,
        action.response,
        state.request.body.answering,
        action.today ?? clockToday(),
      );
    }

    case "failed": {
      const { request } = state;
      if (request?.id !== action.id) return state;
      if (request.kind === "begin" && action.code === "unknown_pack") {
        // The picked procedure has no pack after all: classify the words.
        return withRequest({ ...state, packId: undefined }, "classify", {
          text: state.context,
          facts: state.facts,
        });
      }
      if (state.fallback) {
        // Mock mode: a request without a recording is expected, not an
        // error. Typed answers need the model, so ask for the widget.
        if (request.kind === "read") {
          return {
            ...state,
            phase: "asking",
            request: null,
            entries: push(
              state,
              ...reask(t.typedOffline, request.body.answering),
            ),
          };
        }
        return startDemo(state, state.fallback);
      }
      return {
        ...state,
        phase: "failed",
        request: null,
        entries: push(state, {
          role: "assistant",
          text: action.code.startsWith("apertus_")
            ? t.unavailable
            : t.somethingWrong,
        }),
      };
    }

    case "retry":
      if (state.phase !== "failed" || !state.lastRequest) return state;
      return withRequest(state, state.lastRequest.kind, state.lastRequest.body);

    case "useDemo":
      if (state.phase !== "failed") return state;
      return startDemo(state, action.script);

    case "confirm": {
      const open = pendingAsk(state);
      if (open?.role === "assistant" && open.ask?.kind === "outsideVaud") {
        // Go on with the Vaud side only; the origin is asked again.
        return {
          ...state,
          entries: push(
            state,
            { role: "user", text: messages.answers.yes },
            {
              role: "assistant",
              text: t.outsideVaudContinue,
              ask: { kind: "question", question: open.ask.question },
            },
          ),
        };
      }
      if (state.phase === "understood") {
        // Non-negotiable 3: a typed answer becomes a fact only on this Yes.
        if (state.proposed.length === 0) return state;
        const facts = state.proposed
          .map((f): ConfirmedFact => ({ ...f, confirmed: true }))
          .reduce(withFact, state.facts);
        const yes: NewEntry = { role: "user", text: messages.answers.yes };
        // AI-drafted tier: the browser holds every drafted question; the
        // demo runs on its script. Neither asks the engine.
        if (state.packId === null || state.mode === "demo") {
          return askNextOrFinish({ ...state, proposed: [] }, facts, yes);
        }
        return withRequest(
          {
            ...state,
            proposed: [],
            facts,
            entries: push(state, { role: "user", text: messages.answers.yes }),
          },
          "next",
          { text: messages.answers.yes, packId: state.packId, facts },
        );
      }
      if (state.phase !== "confirm") return state;
      // Non-negotiable 3: proposals become facts only on this explicit Yes.
      const confirmed = state.proposed.map((f): ConfirmedFact => ({
        ...f,
        confirmed: true,
      }));
      return askNextOrFinish(
        { ...state, proposed: [] },
        confirmed.reduce(withFact, state.facts),
        { role: "user", text: messages.answers.yes },
        { role: "assistant", text: t.confirmed },
      );
    }

    case "reject": {
      const open = pendingAsk(state);
      if (open?.role === "assistant" && open.ask?.kind === "outsideVaud") {
        // Only moves within Vaud are covered: end here, record nothing.
        return {
          ...state,
          phase: "done",
          entries: push(
            state,
            { role: "user", text: messages.answers.no },
            { role: "assistant", text: t.vaudOnlyEnd },
          ),
        };
      }
      if (state.phase === "understood") {
        const question = state.seen.find(
          (q) => q.factId === state.proposed[0]?.id,
        );
        return {
          ...state,
          phase: "asking",
          proposed: [],
          entries: push(
            state,
            { role: "user", text: messages.answers.notQuite },
            ...reask(t.answerAgain, question),
          ),
        };
      }
      if (state.phase !== "confirm") return state;
      return {
        ...state,
        phase: "correcting",
        proposed: [],
        entries: push(
          state,
          { role: "user", text: messages.answers.notQuite },
          { role: "assistant", text: t.correct },
        ),
      };
    }

    case "say": {
      // The composer is disabled in "done" (intake-app.tsx), so the "done"
      // check only guards a programmatic dispatch; either way the thread
      // never takes a message it has no answer for (#134).
      if (
        state.phase === "home" ||
        state.phase === "thinking" ||
        state.phase === "done"
      ) {
        return state;
      }
      const said = push(state, { role: "user", text: action.text });

      if (
        state.mode === "live" &&
        (state.phase === "correcting" || state.phase === "clarifying")
      ) {
        // Read everything the user said about the procedure again.
        const context = clip(`${state.context}\n${action.text}`);
        return withRequest({ ...state, context, entries: said }, "classify", {
          text: context,
          facts: state.facts,
        });
      }

      const question = openQuestion(state);
      if (state.phase === "asking" && question) {
        // Every answer is typed in the composer (#194): dates and communes
        // are read in code, anything else by Apertus (live) or asked again.
        const today = action.today ?? clockToday();
        const read = readTyped(state, question, action.text, today);
        if (read) return read;
        if (state.mode === "live") {
          return withRequest({ ...state, entries: said }, "read", {
            text: clip(action.text),
            packId: state.packId,
            facts: state.facts,
            answering: question,
          });
        }
        return {
          ...state,
          entries: push(
            state,
            { role: "user", text: action.text },
            ...reask(unreadLead(question), question),
          ),
        };
      }

      if (state.phase === "correcting" && state.script === null) {
        // Live mode re-classifies above. In the demo, a correction with no
        // script to restate has no exit, so say so and end the flow rather
        // than swallow the message (#134).
        return {
          ...state,
          phase: "done",
          entries: push(
            state,
            { role: "user", text: action.text },
            { role: "assistant", text: t.noScript },
          ),
        };
      }
      if (state.phase === "correcting" && state.script) {
        // The demo can't re-extract facts from text; restate and ask again.
        return {
          ...state,
          phase: "confirm",
          proposed: state.script.proposed.map((f) => ({
            ...f,
            confirmed: false,
          })),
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
      const question = openQuestion(state);
      if (state.phase !== "asking" || question?.factId !== action.factId) {
        return state;
      }
      const fact: ConfirmedFact = {
        id: action.factId,
        value: action.answer.value,
        source: "user",
        confirmed: true,
      };
      const facts = withFact(state.facts, fact);
      const answered: NewEntry = { role: "user", text: action.answer.label };
      if (state.mode === "live" && state.packId !== null) {
        // The engine may open new questions (e.g. a B permit asks about
        // its expiry), so the server decides what comes next.
        return withRequest(
          { ...state, facts, entries: push(state, answered) },
          "next",
          { text: action.answer.label, packId: state.packId, facts },
        );
      }
      return askNextOrFinish(state, facts, answered);
    }
  }
}
