// Co-authored-by: Claude Code <noreply@anthropic.com>
// POST /api/intake (ARCHITECTURE.md section 6). Stateless: the browser sends
// the facts it holds, nothing is stored, nothing user-related is logged.
import { ApertusError, callTool } from "@/lib/apertus";
import { loadPrompt } from "@/lib/apertus/prompts";
import { getServerEnv } from "@/lib/env";
import { handleIntake, UnknownPackError } from "@/lib/intake/handle-intake";
import { fileCatalog } from "@/lib/intake/packs";
import { IntakeRequestSchema, IntakeResponseSchema } from "@/lib/schemas";

export const runtime = "nodejs";

/** Bodies are small JSON (text + facts); anything bigger is not ours. */
const MAX_BODY_BYTES = 64 * 1024;

/**
 * Recordings replay only if the request is byte-identical, so mock and
 * record runs use a fixed "today" (the day the sources were fetched).
 */
const DEMO_TODAY = "2026-12-04";

const packs = fileCatalog();

function error(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

export async function POST(request: Request): Promise<Response> {
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) {
    return error(400, "invalid_request", "The request is too large.");
  }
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
    if (err instanceof UnknownPackError) {
      return error(404, "unknown_pack", "There is no such procedure pack.");
    }
    throw err;
  }
}
