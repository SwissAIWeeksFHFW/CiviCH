// Co-authored-by: Claude Code <noreply@anthropic.com>
// The key of a recorded Apertus response (ARCHITECTURE.md section 7, mock
// mode): sha256 of the canonical JSON of the chat request, without `model`
// and with every non-text content part replaced by its hash. Recordings live
// in fixtures/apertus/<hash>.json. A hash, never the request, may appear in
// logs and error messages.
//
// The model id is left out so a recording made live replays in mock mode,
// where APERTUS_MODEL is usually unset; the recording itself keeps the model
// that served it. Anything else that changes (prompt, facts, tool schema,
// settings, the image) changes the hash, so a stale recording is never
// replayed.
import "server-only";
import { canonicalJson, sha256 } from "@/lib/run-record/canonical";
import type { Recording } from "./recording";
import type { ChatRequest } from "./transport";

type AnyRequest = ChatRequest | Recording["request"];

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Replace a non-text content part (image, audio, file) by its type and the
 * sha256 of its canonical JSON. Already-redacted parts stay as they are.
 */
function redactPart(part: unknown): unknown {
  if (!isRecord(part) || part.type === "text") return part;
  if (typeof part.sha256 === "string" && Object.keys(part).length === 2) {
    return part;
  }
  return { type: part.type, sha256: sha256(canonicalJson(part)) };
}

/**
 * The request as it may be stored: uploaded images and other non-text parts
 * replaced by their hash, so no document ever reaches disk (AGENTS.md
 * non-negotiable 1, ARCHITECTURE.md section 7 "Images").
 */
export function redactRequest(request: AnyRequest): Recording["request"] {
  return {
    ...request,
    messages: request.messages.map((message: unknown) =>
      isRecord(message) && Array.isArray(message.content)
        ? { ...message, content: message.content.map(redactPart) }
        : message,
    ),
  };
}

/** Takes a ChatRequest, or the redacted `request` stored in a recording. */
export function requestHash(request: AnyRequest): string {
  const keyed: { model?: unknown } = redactRequest(request);
  delete keyed.model;
  return sha256(canonicalJson(keyed));
}
