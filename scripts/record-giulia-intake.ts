// Co-authored-by: Claude Code <noreply@anthropic.com>
/**
 * Walk Giulia's intake against a running dev server (#44).
 *
 * Posts the scripted demo turns to /api/intake: her opening sentence
 * (classify_request), answers typed into the chat (record_fact, sent with
 * the whole conversation like the client does) and
 * widget answers for the rest, confirming every proposal, until the server
 * says `done`. Synthetic persona only: no real personal data.
 *
 * - Server started with CIVICH_RECORD=1: every model call is written to
 *   fixtures/apertus/, so the demo replays in mock mode.
 * - Server started with CIVICH_MOCK=1: checks the recordings still replay.
 *   A changed prompt, pack fact or setting changes the request hash; this
 *   then fails with apertus_unavailable and the turn has to be re-recorded.
 *
 *   pnpm dev                                   # with CIVICH_RECORD=1 or CIVICH_MOCK=1
 *   pnpm intake:giulia [http://localhost:3000]
 *
 * Prints fact ids and response codes, and on a mismatch Giulia's expected and
 * read values (synthetic, never real data). Exit 1 on any failure.
 */
import { z } from "zod";

/** The demo sentence (AGENTS.md section 1). Keep in sync with the e2e test. */
const GIULIA_SENTENCE =
  "I'm moving from Morges to Lausanne on 1 March with my dog, a B permit and a car";

/**
 * Answers typed into the chat: each one is a record_fact call. Nationality
 * is not asked while no vd-moving rule reads it (#147).
 */
const TYPED: Record<string, string> = {
  has_children: "No, no children",
};

/** Answers picked from a widget: no model call. */
const WIDGET: Record<string, { label: string; value: string | boolean }> = {
  permit: { label: "B permit", value: "B" },
  permit_expires_soon: { label: "No", value: false },
};

/** Expected outcome for Giulia (fixtures/giulia-plan.json), as asked. */
const EXPECTED: Record<string, string | boolean> = {
  from_municipality: "Morges",
  to_municipality: "Lausanne",
  move_date: "2027-03-01",
  permit: "B",
  permit_expires_soon: false,
  has_car: true,
  has_dog: true,
  has_children: false,
};

const ValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.array(z.string()),
]);
const FactSchema = z.object({
  id: z.string(),
  value: ValueSchema,
  source: z.enum(["user", "document"]),
  confirmed: z.boolean(),
});
type Fact = z.infer<typeof FactSchema>;
const QuestionSchema = z.looseObject({ factId: z.string() });
type Question = z.infer<typeof QuestionSchema>;
const ResponseSchema = z.object({
  procedure: z
    .object({ packId: z.string().nullable(), confidence: z.number() })
    .optional(),
  clarify: z.string().optional(),
  proposedFacts: z.array(FactSchema),
  next: z.array(QuestionSchema),
  done: z.boolean(),
});
type IntakeResponse = z.infer<typeof ResponseSchema>;
const ErrorSchema = z.object({ error: z.object({ code: z.string() }) });

const PACK_ID = "vd-moving";
const MAX_TURNS = 20;
const baseUrl = process.argv[2] ?? "http://localhost:3000";

class TurnError extends Error {}

async function post(
  turn: string,
  body: Record<string, unknown>,
): Promise<IntakeResponse> {
  const res = await fetch(new URL("/api/intake", baseUrl), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  });
  const json: unknown = await res.json().catch(() => undefined);
  if (!res.ok) {
    const code = ErrorSchema.safeParse(json).data?.error.code ?? "unknown";
    throw new TurnError(`${turn}: HTTP ${res.status} ${code}`);
  }
  const parsed = ResponseSchema.safeParse(json);
  if (!parsed.success) throw new TurnError(`${turn}: unexpected response`);
  console.log(
    `${turn}: proposed [${parsed.data.proposedFacts.map((f) => f.id).join(", ")}]` +
      `, next [${parsed.data.next.map((q) => q.factId).join(", ")}]`,
  );
  return parsed.data;
}

const confirm = (facts: Fact[], proposed: Fact[]): Fact[] => [
  ...facts.filter((f) => !proposed.some((p) => p.id === f.id)),
  ...proposed.map((p) => ({ ...p, confirmed: true })),
];

/** Everything Giulia typed so far, oldest first. */
const typedSoFar: string[] = [GIULIA_SENTENCE];

async function answer(facts: Fact[], question: Question) {
  const id = question.factId;
  const typed = TYPED[id];
  if (typed !== undefined) {
    // Like the client: the whole conversation, oldest first (#195).
    typedSoFar.push(typed);
    const res = await post(`record_fact ${id}`, {
      text: typedSoFar.join("\n"),
      packId: PACK_ID,
      facts,
      answering: question,
    });
    if (!res.proposedFacts.some((f) => f.id === id)) {
      throw new TurnError(`record_fact ${id}: the answer was not read`);
    }
    return { facts: confirm(facts, res.proposedFacts), res };
  }
  const widget = WIDGET[id];
  if (!widget) throw new TurnError(`no scripted answer for ${id}`);
  const withAnswer = confirm(facts, [
    { id, value: widget.value, source: "user", confirmed: true },
  ]);
  const res = await post(`widget ${id}`, {
    text: widget.label,
    packId: PACK_ID,
    facts: withAnswer,
  });
  return { facts: withAnswer, res };
}

async function main() {
  let res = await post("classify_request", {
    text: GIULIA_SENTENCE,
    facts: [],
  });
  if (res.procedure?.packId !== PACK_ID) {
    throw new TurnError(`classify_request: expected ${PACK_ID}`);
  }
  let facts = confirm([], res.proposedFacts);

  for (let turn = 0; !res.done; turn++) {
    const question = res.next[0];
    if (!question || turn >= MAX_TURNS) {
      throw new TurnError("intake did not finish");
    }
    ({ facts, res } = await answer(facts, question));
  }

  // Giulia is synthetic, so naming her values is safe.
  const wrong = Object.entries(EXPECTED)
    .map(([id, v]) => ({ id, v, got: facts.find((f) => f.id === id)?.value }))
    .filter(({ v, got }) => got !== v)
    .map(({ id, v, got }) => `${id} (expected ${v}, got ${String(got)})`);
  if (wrong.length > 0) {
    throw new TurnError(`facts differ from Giulia's: ${wrong.join(", ")}`);
  }
  console.log(`done: ${facts.length} facts, all as expected`);
}

main().catch((err: unknown) => {
  console.error(
    err instanceof TurnError ? err.message : `failed: ${String(err)}`,
  );
  process.exit(1);
});
