// Co-authored-by: Claude Code <noreply@anthropic.com>
import { beforeAll, describe, expect, it, vi } from "vitest";

let POST: (request: Request) => Promise<Response>;

beforeAll(async () => {
  // Mock mode: no key, no network; unknown requests have no recording.
  vi.stubEnv("CIVICH_MOCK", "1");
  ({ POST } = await import("./route"));
});

const post = (body: unknown) =>
  POST(
    new Request("http://localhost/api/intake", {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

const confirmed = (id: string, value: unknown) => ({
  id,
  value,
  source: "user",
  confirmed: true,
});

describe("POST /api/intake", () => {
  it("answers 400 for bodies that are not a valid request", async () => {
    for (const body of [
      "not json",
      { text: "" },
      { text: "hi", facts: [], x: 1 },
    ]) {
      const res = await post(body);
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("invalid_request");
    }
  });

  it("answers 400 for oversized bodies", async () => {
    const res = await post("x".repeat(70_000));
    expect(res.status).toBe(400);
  });

  it("answers 503 with a typed error when a model call has no recording", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await post({ text: "A sentence nobody recorded", facts: [] });
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error.code).toBe("apertus_unavailable");
    expect(JSON.stringify(body)).not.toContain("nobody recorded");
  });

  it("answers widget turns from the engine alone, even offline", async () => {
    const res = await post({
      text: "No",
      packId: "vd-moving",
      facts: [
        confirmed("from_municipality", "Morges"),
        confirmed("to_municipality", "Lausanne"),
        confirmed("move_date", "2027-03-01"),
        confirmed("has_dog", true),
        confirmed("has_car", true),
        confirmed("permit", "C"),
        confirmed("has_children", false),
      ],
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      proposedFacts: [],
      next: [],
      done: true,
    });
  });

  it("answers 404 for an unknown pack", async () => {
    const res = await post({ text: "hi", facts: [], packId: "vd-nothing" });
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("unknown_pack");
  });
});
