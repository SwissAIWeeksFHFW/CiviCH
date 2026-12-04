// Co-authored-by: Claude Code <noreply@anthropic.com>
// Entry point of the Apertus client (track C). Server only: it reads the API
// key through lib/env. Route handlers call `callTool`; everything else here
// is exported for tests and for the run record.
import "server-only";
import path from "node:path";
import type { z } from "zod";
import { getServerEnv } from "@/lib/env";
import { createApertus, type ToolCall, type ToolResult } from "./call-tool";
import {
  createReplayTransport,
  RECORDINGS_DIR,
  withRecorder,
} from "./recording";
import { createOpenAiTransport } from "./transport";

export * from "./call-tool";
export * from "./errors";
export { RECORDINGS_DIR, RecordingSchema, type Recording } from "./recording";
export { requestHash } from "./request-hash";
export { MODEL_SETTINGS, TIMEOUTS_MS, USER_AGENT } from "./settings";
export type { ChatMessage, ChatTransport } from "./transport";

let client: ReturnType<typeof createApertus> | undefined;

/**
 * Mock mode answers from fixtures/apertus/ with no network; an unknown
 * request fails with `apertus_unavailable` naming its hash. Live mode calls
 * the endpoint and, with CIVICH_RECORD=1 (dev only), records each answer.
 */
function getClient() {
  if (!client) {
    const env = getServerEnv();
    const dir = path.join(process.cwd(), RECORDINGS_DIR);
    if (env.mock) {
      client = createApertus({
        transport: createReplayTransport(dir),
        model: env.apertus.model ?? "mock",
      });
    } else {
      const live = createOpenAiTransport(env.apertus);
      client = createApertus({
        transport: env.record ? withRecorder(live, dir) : live,
        model: env.apertus.model,
      });
    }
  }
  return client;
}

/** Call one Apertus tool and get its arguments, parsed by the tool's schema. */
export function callTool<S extends z.ZodType>(
  req: ToolCall<S>,
): Promise<ToolResult<z.output<S>>> {
  return getClient().callTool(req);
}
