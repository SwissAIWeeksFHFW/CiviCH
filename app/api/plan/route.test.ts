// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it, vi } from "vitest";
import giuliaPlanJson from "@/fixtures/giulia-plan.json";
import { PlanEventSchema, PlanResultSchema } from "@/lib/schemas";
import { POST } from "./route";

// The commune part reads websites and calls Apertus: stubbed here, tested in
// lib/plan/commune-steps.test.ts and by the e2e in mock mode.
vi.mock("@/lib/plan/live-commune-steps", () => ({
  liveCommuneSteps: async (commune: string, role: "from" | "to") => ({
    commune,
    role,
    status: "unreadable",
    site: null,
    pages: [],
    steps: [],
  }),
}));

const giulia = PlanResultSchema.parse(giuliaPlanJson);

const post = (body: unknown) =>
  POST(
    new Request("http://localhost/api/plan", {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

const request = {
  packId: "vd-moving",
  procedure: "vd-moving",
  facts: giulia.manifest.facts,
};

async function errorCode(res: Response) {
  return ((await res.json()) as { error: { code: string } }).error.code;
}

describe("POST /api/plan", () => {
  it("streams Giulia's plan as NDJSON, then her communes", async () => {
    const res = await post(request);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^application\/x-ndjson/);
    const text = await res.text();
    expect(text.endsWith("\n")).toBe(true);
    const events = text
      .trimEnd()
      .split("\n")
      .map((line) => PlanEventSchema.parse(JSON.parse(line)));
    expect(events.map((e) => e.type)).toEqual([
      "facts_locked",
      "pack_loaded",
      "rules_evaluated",
      "layout_ready",
      "commune_steps",
      "commune_steps",
    ]);
  });

  it("answers 400 for bodies that are not a valid request", async () => {
    for (const body of [
      "not json",
      { ...request, packId: undefined },
      { ...request, extra: 1 },
      "x".repeat(600_000),
    ]) {
      const res = await post(body);
      expect(res.status).toBe(400);
      expect(await errorCode(res)).toBe("invalid_request");
    }
  });

  it("answers 422 when a fact is not confirmed", async () => {
    const res = await post({
      ...request,
      facts: [{ id: "has_dog", value: true, source: "user", confirmed: false }],
    });
    expect(res.status).toBe(422);
    expect(await errorCode(res)).toBe("facts_unconfirmed");
  });

  it("answers 400 when a commune is not in Vaud", async () => {
    const res = await post({
      ...request,
      facts: [
        {
          id: "to_municipality",
          value: "Fribourg",
          source: "user",
          confirmed: true,
        },
      ],
    });
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe("invalid_request");
  });

  it("answers 404 for an unknown pack", async () => {
    const res = await post({ ...request, packId: "vd-nothing" });
    expect(res.status).toBe(404);
    expect(await errorCode(res)).toBe("unknown_pack");
  });

  it("logs no facts", async () => {
    const spies = (["log", "info", "warn", "error"] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => {}),
    );
    try {
      await (await post(request)).text();
      await post({ ...request, packId: "vd-nothing" });
      const printed = JSON.stringify(spies.map((s) => s.mock.calls));
      expect(printed).not.toContain("Morges");
    } finally {
      for (const s of spies) s.mockRestore();
    }
  });
});
