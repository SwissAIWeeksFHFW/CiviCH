// Co-authored-by: Claude Code <noreply@anthropic.com>
// Browser client for POST /api/plan (ARCHITECTURE.md section 6): an NDJSON
// stream, one PlanEvent per line. Every line and the error body are parsed
// with Zod, never cast; nothing here logs, since the request carries facts.
import {
  ApiErrorSchema,
  type PlanEvent,
  PlanEventSchema,
  type PlanRequest,
} from "@/lib/schemas";
import type { PlanFailure } from "./plan-stream";

/** The lines of a text stream, split on "\n" across chunk boundaries. */
export async function* ndjsonLines(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      // stream: true keeps a character split across chunks for the next one.
      rest += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = rest.indexOf("\n")) !== -1) {
        const line = rest.slice(0, nl).trim();
        rest = rest.slice(nl + 1);
        if (line) yield line;
      }
    }
    rest += decoder.decode();
    if (rest.trim()) yield rest.trim();
  } finally {
    reader.releaseLock();
  }
}

/**
 * Post the request and hand each event to `onEvent` as it arrives.
 * Resolves with null when the stream ended, or with what went wrong.
 * Rejects only when `signal` aborts.
 */
export async function streamPlan(
  request: PlanRequest,
  onEvent: (event: PlanEvent) => void,
  signal?: AbortSignal,
): Promise<PlanFailure | null> {
  let res: Response;
  try {
    res = await fetch("/api/plan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
      signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    return "network";
  }
  if (!res.ok || !res.body) {
    const json: unknown = await res.json().catch(() => undefined);
    const error = ApiErrorSchema.safeParse(json);
    return error.success ? error.data.error.code : "network";
  }
  try {
    for await (const line of ndjsonLines(res.body)) {
      let json: unknown;
      try {
        json = JSON.parse(line);
      } catch {
        return "invalid_response";
      }
      const event = PlanEventSchema.safeParse(json);
      if (!event.success) return "invalid_response";
      onEvent(event.data);
    }
  } catch (err) {
    if (signal?.aborted) throw err;
    return "network";
  }
  return null;
}
