// Co-authored-by: Claude Code <noreply@anthropic.com>
// Giulia's intake replays from fixtures/apertus/ in mock mode (#44, #51).
// If this fails with apertus_unavailable, a prompt, pack fact or setting
// changed the request: re-record with `pnpm intake:giulia` against a server
// started with CIVICH_RECORD=1 (fixtures/apertus/README.md).
import { beforeAll, describe, expect, it, vi } from "vitest";
import { IntakeResponseSchema, type Fact } from "@/lib/schemas";

let POST: (request: Request) => Promise<Response>;

beforeAll(async () => {
  vi.stubEnv("CIVICH_MOCK", "1");
  ({ POST } = await import("./route"));
});

/** The demo sentence; same text as scripts/record-giulia-intake.ts. */
const SENTENCE =
  "I'm moving from Morges to Lausanne on 1 March with my dog, a B permit and a car";

async function post(body: unknown) {
  const res = await POST(
    new Request("http://localhost/api/intake", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  );
  expect(res.status).toBe(200);
  return IntakeResponseSchema.parse(await res.json());
}

const confirmed = (id: string, value: Fact["value"]): Fact => ({
  id,
  value,
  source: "user",
  confirmed: true,
});

/** What Giulia has confirmed once her opening sentence is restated. */
const stated = [
  confirmed("from_municipality", "Morges"),
  confirmed("to_municipality", "Lausanne"),
  confirmed("move_date", "2027-03-01"),
  confirmed("permit", "B"),
  confirmed("has_car", true),
  confirmed("has_dog", true),
];

const question = (factId: string, type: "boolean" | "text") => ({
  factId,
  text: `${factId}?`,
  why: "because",
  type,
});

describe("Giulia's intake in mock mode", () => {
  it("classifies her sentence as vd-moving with the facts she stated", async () => {
    const res = await post({ text: SENTENCE, facts: [] });
    expect(res.procedure?.packId).toBe("vd-moving");
    expect(res.procedure?.restatement).toMatch(/Morges/);
    expect(res.proposedFacts).toEqual(
      expect.arrayContaining(stated.map((f) => ({ ...f, confirmed: false }))),
    );
    expect(res.proposedFacts.every((f) => !f.confirmed)).toBe(true);
    expect(res.done).toBe(false);
  });

  it("reads a typed answer about children", async () => {
    const res = await post({
      text: "No, no children",
      packId: "vd-moving",
      facts: stated,
      answering: question("has_children", "boolean"),
    });
    expect(res.proposedFacts).toEqual([
      { id: "has_children", value: false, source: "user", confirmed: false },
    ]);
  });

  it("reads a typed nationality", async () => {
    const res = await post({
      text: "I'm Italian",
      packId: "vd-moving",
      facts: [...stated, confirmed("has_children", false)],
      answering: question("nationality", "text"),
    });
    expect(res.proposedFacts).toEqual([
      { id: "nationality", value: "IT", source: "user", confirmed: false },
    ]);
  });
});
