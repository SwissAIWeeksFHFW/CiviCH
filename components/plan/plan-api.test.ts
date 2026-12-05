// Co-authored-by: Claude Code <noreply@anthropic.com>
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlanEvent, PlanRequest } from "@/lib/schemas";
import { ndjsonLines, streamPlan } from "./plan-api";

const request: PlanRequest = {
  packId: "vd-moving",
  procedure: "vd-moving",
  facts: [],
};
const locked: PlanEvent = {
  type: "facts_locked",
  factsHash: "a".repeat(64),
  count: 0,
};

/** A body that arrives in the given chunks. */
function body(...chunks: (string | Uint8Array)[]) {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) {
        controller.enqueue(typeof c === "string" ? encoder.encode(c) : c);
      }
      controller.close();
    },
  });
}

async function lines(stream: ReadableStream<Uint8Array>) {
  const out: string[] = [];
  for await (const line of ndjsonLines(stream)) out.push(line);
  return out;
}

afterEach(() => vi.unstubAllGlobals());

describe("ndjsonLines", () => {
  it("splits lines across chunk boundaries and skips blank ones", async () => {
    expect(
      await lines(body('{"a":', '1}\n\n{"b"', ":2}\n", '{"c":3}')),
    ).toEqual(['{"a":1}', '{"b":2}', '{"c":3}']);
  });

  it("keeps a character split across two chunks", async () => {
    const bytes = new TextEncoder().encode('"é"\n');
    expect(await lines(body(bytes.slice(0, 2), bytes.slice(2)))).toEqual([
      '"é"',
    ]);
  });
});

describe("streamPlan", () => {
  const respond = (res: Response | Error) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        if (res instanceof Error) throw res;
        return res;
      }),
    );

  it("hands each parsed event over and resolves with null", async () => {
    respond(new Response(body(`${JSON.stringify(locked)}\n`)));
    const seen: PlanEvent[] = [];
    await expect(streamPlan(request, (e) => seen.push(e))).resolves.toBeNull();
    expect(seen).toEqual([locked]);
  });

  it("returns the API error code", async () => {
    respond(
      Response.json(
        { error: { code: "unknown_pack", message: "x" } },
        { status: 404 },
      ),
    );
    await expect(streamPlan(request, () => {})).resolves.toBe("unknown_pack");
  });

  it("stops at a line that is not a valid event", async () => {
    respond(new Response(body(`${JSON.stringify(locked)}\n{"type":"nope"}\n`)));
    const seen: PlanEvent[] = [];
    await expect(streamPlan(request, (e) => seen.push(e))).resolves.toBe(
      "invalid_response",
    );
    expect(seen).toEqual([locked]);
  });

  it("reports a network failure", async () => {
    respond(new TypeError("Failed to fetch"));
    await expect(streamPlan(request, () => {})).resolves.toBe("network");
  });

  it("rejects when aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    respond(new DOMException("aborted", "AbortError"));
    await expect(
      streamPlan(request, () => {}, controller.signal),
    ).rejects.toThrow();
  });
});
