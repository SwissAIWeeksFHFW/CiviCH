// Co-authored-by: Claude Code <noreply@anthropic.com>
// Turn plan events into an application/x-ndjson body: one JSON object per
// line (ARCHITECTURE.md section 6). The HTTP status is already 200 once the
// first byte is out, so a failure mid-stream becomes an `error` event with
// fixed text, and the stream ends there.
import type { PlanEvent } from "@/lib/schemas";

/** Fixed text for an unexpected failure; never the error's own message. */
export const STREAM_FAILED = "Something went wrong on our side.";

export function toNdjsonStream(
  events: AsyncIterator<PlanEvent>,
  /** Called once with the failure; log its class name only. */
  onError: (err: unknown) => void,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const line = (e: PlanEvent) => encoder.encode(`${JSON.stringify(e)}\n`);
  // Set when the browser goes away: an event still being computed (commune
  // steps take seconds) is then dropped, not written to a closed stream.
  let cancelled = false;

  return new ReadableStream({
    async pull(controller) {
      try {
        const next = await events.next();
        if (cancelled) return;
        if (next.done) controller.close();
        else controller.enqueue(line(next.value));
      } catch (err) {
        if (cancelled) return;
        onError(err);
        controller.enqueue(
          line({
            type: "error",
            code: "internal_error",
            message: STREAM_FAILED,
          }),
        );
        controller.close();
      }
    },
    // The browser went away: stop the generator, no more work.
    async cancel() {
      cancelled = true;
      await events.return?.(undefined);
    },
  });
}
