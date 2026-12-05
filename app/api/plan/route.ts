// Co-authored-by: Claude Code <noreply@anthropic.com>
// POST /api/plan (ARCHITECTURE.md section 6): streams the plan as NDJSON, one
// PlanEvent per line. Stateless: the browser sends its confirmed facts,
// nothing is stored, nothing user-related is logged.
import {
  cachedPackLoader,
  PlanRequestSchema,
  preparePlan,
} from "@/lib/plan/stream-plan";
import { PlanEventSchema, type ErrorCode, type PlanEvent } from "@/lib/schemas";

/** Bodies are small JSON (facts + cached cards); anything bigger is not ours. */
const MAX_BODY_BYTES = 64 * 1024;

const loadPackById = cachedPackLoader();

function error(status: number, code: ErrorCode, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

/** Only the error's class name is logged: messages may carry details. */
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
  const parsed = PlanRequestSchema.safeParse(body);
  if (!parsed.success) {
    return error(
      400,
      "invalid_request",
      "The request does not match the schema.",
    );
  }

  let prepared;
  try {
    prepared = await preparePlan(parsed.data, loadPackById);
  } catch (err) {
    logError(err);
    return error(500, "internal_error", "Something went wrong on our side.");
  }
  if (!prepared.ok) {
    return error(prepared.status, prepared.code, prepared.message);
  }

  const { events } = prepared;
  const encoder = new TextEncoder();
  const line = (event: PlanEvent) =>
    encoder.encode(`${JSON.stringify(event)}\n`);

  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await events.next();
        if (next.done) {
          controller.close();
          return;
        }
        controller.enqueue(line(next.value));
      } catch (err) {
        // The 200 is already sent, so the failure becomes the last event.
        logError(err);
        controller.enqueue(
          line(
            PlanEventSchema.parse({
              type: "error",
              code: "internal_error",
              message: "Something went wrong on our side.",
            }),
          ),
        );
        controller.close();
      }
    },
    async cancel() {
      await events.return();
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
