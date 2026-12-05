// Co-authored-by: Claude Code <noreply@anthropic.com>
// Browser client for POST /api/intake (ARCHITECTURE.md section 6). Both the
// answer and the error body are parsed with Zod, never cast; nothing here
// logs, since request and response carry the user's facts.
import {
  ApiErrorSchema,
  IntakeResponseSchema,
  type IntakeRequest,
  type IntakeResponse,
} from "@/lib/schemas";

/** An API error code, or what went wrong before one could be read. */
export type IntakeFailure =
  | ReturnType<typeof ApiErrorSchema.parse>["error"]["code"]
  | "network"
  | "invalid_response";

export type IntakeResult =
  { ok: true; response: IntakeResponse } | { ok: false; code: IntakeFailure };

export async function postIntake(
  body: IntakeRequest,
  signal?: AbortSignal,
): Promise<IntakeResult> {
  let res: Response;
  try {
    res = await fetch("/api/intake", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    return { ok: false, code: "network" };
  }
  const json: unknown = await res.json().catch(() => undefined);
  if (!res.ok) {
    const error = ApiErrorSchema.safeParse(json);
    return {
      ok: false,
      code: error.success ? error.data.error.code : "network",
    };
  }
  const parsed = IntakeResponseSchema.safeParse(json);
  return parsed.success
    ? { ok: true, response: parsed.data }
    : { ok: false, code: "invalid_response" };
}
