// Co-authored-by: Claude Code <noreply@anthropic.com>
// The key of a recorded Apertus response (ARCHITECTURE.md section 7, mock
// mode): sha256 of the canonical JSON of the chat request, without `model`.
// Recordings live in fixtures/apertus/<hash>.json. A hash, never the request,
// may appear in logs and error messages.
//
// The model id is left out so a recording made live replays in mock mode,
// where APERTUS_MODEL is usually unset; the recording itself keeps the model
// that served it. Anything else that changes (prompt, facts, tool schema,
// settings) changes the hash, so a stale recording is never replayed.
import "server-only";
import { canonicalJson, sha256 } from "@/lib/run-record/canonical";
import type { Recording } from "./recording";
import type { ChatRequest } from "./transport";

/** Takes a ChatRequest, or the `request` stored in a recording. */
export function requestHash(
  request: ChatRequest | Recording["request"],
): string {
  const keyed: { model?: unknown } = { ...request };
  delete keyed.model;
  return sha256(canonicalJson(keyed));
}
