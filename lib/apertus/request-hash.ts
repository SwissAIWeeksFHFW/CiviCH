// Co-authored-by: Claude Code <noreply@anthropic.com>
// The key of a recorded Apertus response (ARCHITECTURE.md section 7, mock
// mode): sha256 of the canonical JSON of the chat request. #32 stores
// recordings under fixtures/apertus/<hash>.json. A hash, never the request,
// may appear in logs and error messages.
import "server-only";
import { canonicalJson, sha256 } from "@/lib/run-record/canonical";
import type { ChatRequest } from "./transport";

export function requestHash(request: ChatRequest): string {
  return sha256(canonicalJson(request));
}
