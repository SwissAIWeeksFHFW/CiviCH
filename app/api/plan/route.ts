// Co-authored-by: Claude Code <noreply@anthropic.com>
// POST /api/plan (ARCHITECTURE.md section 6): the plan as an NDJSON stream of
// PlanEvents. Stateless: the browser sends its confirmed facts, nothing is
// stored, nothing user-related is logged (non-negotiables 1 and 2).
import { PackLoadError } from "@/lib/engine/pack-errors";
import { toNdjsonStream } from "@/lib/plan/ndjson";
import { liveCommuneSteps } from "@/lib/plan/live-commune-steps";
import { liveDraft } from "@/lib/plan/live-draft";
import { cachedPackLoader } from "@/lib/plan/packs";
import {
  FactsUnconfirmedError,
  InvalidFactsError,
  startPlan,
} from "@/lib/plan/plan-events";
import { type ErrorCode, PlanRequestSchema } from "@/lib/schemas";

/** Facts plus up to 50 cached cards with their justifications. */
const MAX_BODY_BYTES = 512 * 1024;

const loadPack = cachedPackLoader();

function error(status: number, code: ErrorCode, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

/** Only the error's class name: messages may carry details. */
function logError(err: unknown) {
  console.error(
    JSON.stringify({
      event: "plan.error",
      error: err instanceof Error ? err.name : typeof err,
    }),
  );
}

export async function POST(request: Request): Promise<Response> {
  const tooLarge = () =>
    error(400, "invalid_request", "The request is too large.");
  // The header can be missing or wrong, so the bytes read are checked too.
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
  const parsed = PlanRequestSchema.safeParse(body);
  if (!parsed.success) {
    return error(
      400,
      "invalid_request",
      "The request does not match the schema.",
    );
  }

  let events: Awaited<ReturnType<typeof startPlan>>;
  try {
    events = await startPlan(parsed.data, {
      loadPack,
      communeSteps: liveCommuneSteps,
      ...(parsed.data.packId === null && { draft: liveDraft() }),
    });
  } catch (err) {
    if (err instanceof FactsUnconfirmedError) {
      return error(
        422,
        "facts_unconfirmed",
        "Every fact must be confirmed before planning.",
      );
    }
    if (err instanceof InvalidFactsError) {
      return error(
        400,
        "invalid_request",
        "Some facts can't be used: every commune must be in Vaud.",
      );
    }
    if (err instanceof PackLoadError && err.errorCode === "unknown_pack") {
      return error(404, "unknown_pack", "There is no such procedure pack.");
    }
    logError(err);
    return error(500, "internal_error", "Something went wrong on our side.");
  }

  return new Response(toNdjsonStream(events, logError), {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
