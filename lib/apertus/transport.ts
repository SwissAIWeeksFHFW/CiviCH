// Co-authored-by: Claude Code <noreply@anthropic.com>
// One chat-completion request to the OpenAI-compatible Apertus endpoint,
// within a time budget. Network errors, 429 and 5xx are retried up to
// TRANSPORT_RETRIES times with backoff (honouring retry-after) while the
// budget lasts; a timeout is final, so a slow endpoint surfaces at once as
// `apertus_timeout`. The caller's AbortSignal cancels the request and any
// backoff. The response is parsed with Zod, not trusted. callTool sits on top
// of a ChatTransport, so tests and mock mode (#32) can swap this file out
// without touching the API key.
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

export type ChatTransportOptions = {
  /** Total budget for this request, retries and backoff included. */
  timeoutMs: number;
  /** Cancels the request (e.g. the browser disconnected); rejects with `signal.reason`. */
  signal?: AbortSignal;
};

export type ChatTransport = (
  request: ChatRequest,
  options: ChatTransportOptions,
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

/** Network errors, 429 and 5xx are worth another try; timeouts are not. */
function isRetryable(err: unknown): boolean {
  if (err instanceof APIConnectionTimeoutError) return false;
  if (err instanceof APIConnectionError) return true;
  if (err instanceof APIError && err.status !== undefined) {
    return err.status === 429 || err.status >= 500;
  }
  return false;
}

/** retry-after(-ms) if the server sent one, else 0.5 s, 1 s, … with jitter. */
function backoffMs(err: unknown, retry: number): number {
  const headers = err instanceof APIError ? err.headers : undefined;
  const ms = Number(headers?.get("retry-after-ms"));
  if (headers?.has("retry-after-ms") && Number.isFinite(ms) && ms >= 0) {
    return ms;
  }
  const seconds = Number(headers?.get("retry-after"));
  if (headers?.has("retry-after") && Number.isFinite(seconds) && seconds >= 0) {
    return seconds * 1000;
  }
  return 500 * 2 ** retry * (0.75 + Math.random() * 0.25);
}

function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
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
    // Retries are ours (below), so a timeout is never retried.
    maxRetries: 0,
    defaultHeaders: { "User-Agent": USER_AGENT },
    fetch: config.fetch,
  });

  return async (request, { timeoutMs, signal }) => {
    const deadline = Date.now() + timeoutMs;
    for (let retry = 0; ; retry++) {
      signal?.throwIfAborted();
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new ApertusError("apertus_timeout");

      let raw: unknown;
      try {
        raw = await client.chat.completions.create(request, {
          timeout: remaining,
          signal,
        });
      } catch (err) {
        signal?.throwIfAborted();
        const error = toApertusError(err);
        if (!isRetryable(err) || retry >= TRANSPORT_RETRIES) throw error;
        const wait = backoffMs(err, retry);
        if (Date.now() + wait >= deadline) throw error;
        await sleep(wait, signal);
        continue;
      }

      const parsed = ChatResponseSchema.safeParse(raw);
      if (!parsed.success) {
        throw new ApertusError("apertus_error", {
          detail: "Unexpected response shape.",
        });
      }
      return parsed.data;
    }
  };
}
