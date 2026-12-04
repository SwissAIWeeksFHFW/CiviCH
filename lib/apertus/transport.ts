// Co-authored-by: Claude Code <noreply@anthropic.com>
// One chat-completion request to the OpenAI-compatible Apertus endpoint. The
// SDK retries network errors, timeouts, 429 and 5xx with exponential backoff;
// whatever still fails becomes a typed ApertusError. The response is parsed
// with Zod, not trusted. callTool sits on top of a ChatTransport, so tests
// and mock mode (#32) can swap this file out without touching the API key.
import "server-only";
import OpenAI, {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
} from "openai";
import type {
  ChatCompletionCreateParamsNonStreaming,
  ChatCompletionMessageParam,
} from "openai/resources/chat/completions";
import { z } from "zod";
import { ApertusError } from "./errors";
import { TRANSPORT_RETRIES, USER_AGENT } from "./settings";

export type ChatMessage = ChatCompletionMessageParam;
export type ChatRequest = ChatCompletionCreateParamsNonStreaming;

const ToolCallSchema = z.object({
  id: z.string(),
  type: z.string().optional(),
  function: z.object({ name: z.string(), arguments: z.string() }),
});

export const ChatResponseSchema = z.object({
  /** The model that actually served the request. */
  model: z.string(),
  /** vLLM build and parallelism; the closest thing to a served revision. */
  system_fingerprint: z.string().nullish(),
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullish(),
        message: z.object({
          content: z.string().nullish(),
          tool_calls: z.array(ToolCallSchema).nullish(),
        }),
      }),
    )
    .min(1),
  usage: z
    .object({ prompt_tokens: z.number(), completion_tokens: z.number() })
    .nullish(),
});
export type ChatResponse = z.infer<typeof ChatResponseSchema>;

export type ChatTransport = (
  request: ChatRequest,
  options: { timeoutMs: number },
) => Promise<ChatResponse>;

/** Upstream statuses that mean "try again later" once the retries are used up. */
const UNAVAILABLE_STATUSES = new Set([429, 502, 503, 504]);

/** Map an SDK error to a typed error. Never copies the upstream message or body. */
export function toApertusError(err: unknown): ApertusError {
  if (err instanceof ApertusError) return err;
  if (err instanceof APIConnectionTimeoutError) {
    return new ApertusError("apertus_timeout");
  }
  if (err instanceof APIConnectionError) {
    return new ApertusError("apertus_unavailable");
  }
  if (err instanceof APIError) {
    const upstreamStatus = err.status;
    return new ApertusError(
      upstreamStatus !== undefined && UNAVAILABLE_STATUSES.has(upstreamStatus)
        ? "apertus_unavailable"
        : "apertus_error",
      { upstreamStatus },
    );
  }
  return new ApertusError("apertus_error");
}

export function createOpenAiTransport(config: {
  baseUrl: string;
  apiKey: string;
  /** For tests: a stub fetch instead of the network. */
  fetch?: typeof fetch;
}): ChatTransport {
  const client = new OpenAI({
    baseURL: config.baseUrl,
    apiKey: config.apiKey,
    maxRetries: TRANSPORT_RETRIES,
    defaultHeaders: { "User-Agent": USER_AGENT },
    fetch: config.fetch,
  });

  return async (request, { timeoutMs }) => {
    let raw: unknown;
    try {
      raw = await client.chat.completions.create(request, {
        timeout: timeoutMs,
      });
    } catch (err) {
      throw toApertusError(err);
    }
    const parsed = ChatResponseSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApertusError("apertus_error", {
        detail: "Unexpected response shape.",
      });
    }
    return parsed.data;
  };
}
