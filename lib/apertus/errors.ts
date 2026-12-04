// Co-authored-by: Claude Code <noreply@anthropic.com>
// Typed errors of the Apertus client (ARCHITECTURE.md section 6). Messages are
// fixed strings: they never carry prompts, facts, model output or the
// upstream error body, which may echo the request.
import "server-only";
import type { ErrorCode } from "@/lib/schemas";

export type ApertusErrorCode = Extract<
  ErrorCode,
  | "model_output_invalid"
  | "apertus_error"
  | "apertus_unavailable"
  | "apertus_timeout"
>;

const HTTP_STATUS: Record<ApertusErrorCode, number> = {
  model_output_invalid: 422,
  apertus_error: 502,
  apertus_unavailable: 503,
  apertus_timeout: 504,
};

const MESSAGES: Record<ApertusErrorCode, string> = {
  model_output_invalid: "The model's answer was still invalid after a retry.",
  apertus_error: "Apertus returned an error.",
  apertus_unavailable: "Apertus is unreachable. Demo mode still works.",
  apertus_timeout: "Apertus did not answer in time.",
};

export class ApertusError extends Error {
  readonly code: ApertusErrorCode;
  /** HTTP status a route handler should answer with. */
  readonly status: number;
  /** Upstream HTTP status, if there was one. Safe to log. */
  readonly upstreamStatus: number | undefined;

  /**
   * @param options.detail Appended to `message`, which may be logged. Only
   *   fixed text or IDs and hashes: never user text, facts, Zod messages,
   *   model output or upstream bodies (AGENTS.md non-negotiable 2).
   */
  constructor(
    code: ApertusErrorCode,
    options: { upstreamStatus?: number; detail?: string } = {},
  ) {
    super(
      options.detail ? `${MESSAGES[code]} ${options.detail}` : MESSAGES[code],
    );
    this.name = "ApertusError";
    this.code = code;
    this.status = HTTP_STATUS[code];
    this.upstreamStatus = options.upstreamStatus;
  }

  /** The `{ error: { code, message } }` body for a route handler response. */
  toResponseBody() {
    return { error: { code: this.code, message: MESSAGES[this.code] } };
  }
}
