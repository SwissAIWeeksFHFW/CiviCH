// Co-authored-by: Claude Code <noreply@anthropic.com>
// Entry point of the Apertus client (track C). Server only: it reads the API
// key through lib/env. Route handlers call `callTool`; everything else here
// is exported for tests and for the run record.
import "server-only";
import type { z } from "zod";
import { getServerEnv } from "@/lib/env";
import { createApertus, type ToolCall, type ToolResult } from "./call-tool";
import { ApertusError } from "./errors";
import { requestHash } from "./request-hash";
import { createOpenAiTransport, type ChatTransport } from "./transport";

export * from "./call-tool";
export * from "./errors";
export { requestHash } from "./request-hash";
export { MODEL_SETTINGS, TIMEOUTS_MS, USER_AGENT } from "./settings";
export type { ChatMessage, ChatTransport } from "./transport";

/**
 * Mock mode has no network. Recorded responses replace this transport in #32;
 * until then every call fails the way an unknown recording will, naming the
 * request hash so the missing fixture can be recorded. Routes must not call
 * callTool on the demo path before #32 lands (main must run in mock mode).
 */
const noRecordingTransport: ChatTransport = async (request) => {
  throw new ApertusError("apertus_unavailable", {
    detail: `No recording for request ${requestHash(request)} (mock mode).`,
  });
};

let client: ReturnType<typeof createApertus> | undefined;

function getClient() {
  if (!client) {
    const env = getServerEnv();
    client = env.mock
      ? createApertus({
          transport: noRecordingTransport,
          model: env.apertus.model ?? "mock",
        })
      : createApertus({
          transport: createOpenAiTransport(env.apertus),
          model: env.apertus.model,
        });
  }
  return client;
}

/** Call one Apertus tool and get its arguments, parsed by the tool's schema. */
export function callTool<S extends z.ZodType>(
  req: ToolCall<S>,
): Promise<ToolResult<z.output<S>>> {
  return getClient().callTool(req);
}
