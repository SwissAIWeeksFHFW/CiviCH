// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it, vi } from "vitest";
import type { PlanEvent } from "@/lib/schemas";
import { STREAM_FAILED, toNdjsonStream } from "./ndjson";

const locked: PlanEvent = {
  type: "facts_locked",
  factsHash: "a".repeat(64),
  count: 1,
};

const read = (stream: ReadableStream<Uint8Array>) =>
  new Response(stream).text();

describe("toNdjsonStream", () => {
  it("writes one JSON object per line", async () => {
    async function* events() {
      yield locked;
      yield locked;
    }
    const text = await read(toNdjsonStream(events(), () => {}));
    expect(text).toBe(`${JSON.stringify(locked)}\n`.repeat(2));
  });

  it("ends with a fixed error event when the events fail", async () => {
    async function* events(): AsyncGenerator<PlanEvent> {
      yield locked;
      throw new Error("secret detail: Rue du Lac 1");
    }
    const onError = vi.fn();
    const lines = (await read(toNdjsonStream(events(), onError)))
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as unknown);
    expect(lines).toEqual([
      locked,
      { type: "error", code: "internal_error", message: STREAM_FAILED },
    ]);
    expect(onError).toHaveBeenCalledOnce();
  });

  it("stops the events when the reader cancels", async () => {
    let finished = false;
    async function* events(): AsyncGenerator<PlanEvent> {
      try {
        for (;;) yield locked;
      } finally {
        finished = true;
      }
    }
    const reader = toNdjsonStream(events(), () => {}).getReader();
    await reader.read();
    await reader.cancel();
    expect(finished).toBe(true);
  });

  it("drops an event still being computed when the reader cancels", async () => {
    const onError = vi.fn();
    async function* slow(): AsyncGenerator<PlanEvent> {
      yield locked;
      // Commune steps take a while; the browser goes away meanwhile.
      await new Promise((r) => setTimeout(r, 30));
      yield locked;
    }
    const reader = toNdjsonStream(slow(), onError).getReader();
    await reader.read();
    const pending = reader.read();
    await reader.cancel();
    await pending;
    await new Promise((r) => setTimeout(r, 60));
    expect(onError).not.toHaveBeenCalled();
  });
});
