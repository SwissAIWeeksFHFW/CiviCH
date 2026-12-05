// Co-authored-by: Claude Code <noreply@anthropic.com>
// POST /api/intake (ARCHITECTURE.md section 6). Stateless: the browser sends
// the facts it holds, nothing is stored, nothing user-related is logged.
import { ApertusError, callTool } from "@/lib/apertus";
import { loadPrompt } from "@/lib/apertus/prompts";
import { getServerEnv } from "@/lib/env";
import { handleIntake, UnknownPackError } from "@/lib/intake/handle-intake";
import { fileCatalog } from "@/lib/intake/packs";
import { PackLoadError } from "@/lib/engine/pack-errors";
import {
  IntakeRequestSchema,
  IntakeResponseSchema,
  type ErrorCode,
} from "@/lib/schemas";

/** Bodies are small JSON (text + facts); anything bigger is not ours. */
const MAX_BODY_BYTES = 64 * 1024;

/**
 * Recordings replay only if the request is byte-identical, so mock and
 * record runs use a fixed "today" (the day the sources were fetched).
 */
const DEMO_TODAY = "2026-12-04";

const packs = fileCatalog();

function error(status: number, code: ErrorCode, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

export async function POST(request: Request): Promise<Response> {
  const tooLarge = () =>
    error(400, "invalid_request", "The request is too large.");
  // Refuse early when the client says the body is too big; the header can
  // be missing or wrong, so the bytes read are checked as well.
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) {
    return tooLarge();
  }
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) return tooLarge();
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return error(400, "invalid_request", "The request is not valid JSON.");
  }
  const parsed = IntakeRequestSchema.safeParse(body);
  if (!parsed.success) {
    return error(
      400,
      "invalid_request",
      "The request does not match the schema.",
    );
  }

  const env = getServerEnv();
  try {
    const result = await handleIntake(parsed.data, {
      callTool,
      packs,
      prompts: {
        classifyRequest: loadPrompt("classifyRequest").text,
        recordFact: loadPrompt("recordFact").text,
        scopeTask: loadPrompt("scopeTask").text,
      },
      today:
        env.mock || env.record
          ? DEMO_TODAY
          : new Date().toISOString().slice(0, 10),
      signal: request.signal,
    });
    return Response.json(IntakeResponseSchema.parse(result));
  } catch (err) {
    if (err instanceof ApertusError) {
      return Response.json(err.toResponseBody(), { status: err.status });
    }
    if (
      err instanceof UnknownPackError ||
      (err instanceof PackLoadError && err.errorCode === "unknown_pack")
    ) {
      return error(404, "unknown_pack", "There is no such procedure pack.");
    }
    // Only the error's class name is logged: messages may carry details.
    console.error(
      JSON.stringify({
        event: "intake.error",
        error: err instanceof Error ? err.name : typeof err,
      }),
    );
    return error(500, "internal_error", "Something went wrong on our side.");
  }
}
