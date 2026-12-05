// Co-authored-by: Claude Code <noreply@anthropic.com>
// callTool: one forced tool call to Apertus, its arguments parsed with the
// tool's Zod schema (ARCHITECTURE.md section 7). If they don't parse, or the
// caller's extra check rejects them, the model gets one repair retry with the
// problem; a second failure is `model_output_invalid`. Transport retries
// (network, 429, 5xx) happen below, in the transport.
//
// Arguments are normally a JSON object. Since 2026-12-05 the hosted endpoint
// returns them in other wrappers too, in the tool call or in the message
// text; readToolArguments unwraps them (never fixes values) and Zod still
// checks the result (#159).
//
// Time: the whole call, repair and transport retries included, has one
// deadline of DEADLINE_FACTOR × the timeout class (30 s short, 90 s long).
// The caller's AbortSignal cancels it at any point.
//
// Logging: one line per call with the tool name, outcome, attempts, latency
// and token counts. Never prompts, facts, arguments or model output.
import "server-only";
import { z } from "zod";
import { ApertusError, type ApertusErrorCode } from "./errors";
import { readToolArguments } from "./tool-arguments";
import {
  DEADLINE_FACTOR,
  MODEL_SETTINGS,
  TIMEOUTS_MS,
  type TimeoutClass,
} from "./settings";
import type {
  ChatMessage,
  ChatRequest,
  ChatResponse,
  ChatTransport,
} from "./transport";

export type ToolDefinition<S extends z.ZodType> = {
  /** Tool name the model calls, e.g. `classify_request`. */
  name: string;
  description: string;
  /** Parses the tool-call arguments; also sent to the model as JSON Schema. */
  schema: S;
};

export type ToolCall<S extends z.ZodType> = {
  tool: ToolDefinition<S>;
  /** System prompt first; untrusted content in delimited blocks (section 7). */
  messages: ChatMessage[];
  /** `short` (20 s) for intake and ask, `long` (60 s) for extract and explain. */
  timeout?: TimeoutClass;
  maxTokens?: number;
  /**
   * Cancels the call, e.g. when the browser disconnects from the route.
   * The call then rejects with `signal.reason` and makes no further request.
   */
  signal?: AbortSignal;
  /**
   * Checks the schema can't express, e.g. "stepIds must be in the requested
   * set". Return a description of the problem (sent to the model in the
   * repair retry, never logged) or null when the value is fine. Exceptions
   * thrown here are bugs and propagate unchanged.
   */
  check?: (value: z.output<S>) => string | null;
};

export type ToolResult<T> = {
  value: T;
  meta: {
    tool: string;
    /** Model id the endpoint reports as having served the call. */
    servedModel: string;
    systemFingerprint: string | null;
    attempts: number;
    latencyMs: number;
    usage: { promptTokens: number; completionTokens: number };
  };
};

/** A log line. IDs, counts and durations only (AGENTS.md non-negotiable 2). */
export type ApertusLogEntry = {
  event: "apertus.tool_call";
  tool: string;
  /** `error` without a code means a bug on our side, not Apertus. */
  outcome: "ok" | "error" | "aborted";
  code?: ApertusErrorCode;
  upstreamStatus?: number;
  attempts: number;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  /** Tool calls beyond the first matching one, which are ignored. A count only. */
  extraToolCalls?: number;
};
export type ApertusLogger = (entry: ApertusLogEntry) => void;

const consoleLogger: ApertusLogger = (entry) => {
  const line = JSON.stringify(entry);
  if (entry.outcome === "ok") console.info(line);
  else console.warn(line);
};

const MAX_ATTEMPTS = 2;

export function createApertus(deps: {
  transport: ChatTransport;
  /** Requested model id (APERTUS_MODEL). */
  model: string;
  log?: ApertusLogger;
  now?: () => number;
}) {
  const log = deps.log ?? consoleLogger;
  const now = deps.now ?? (() => performance.now());

  async function callTool<S extends z.ZodType>(
    req: ToolCall<S>,
  ): Promise<ToolResult<z.output<S>>> {
    const { tool, signal } = req;
    const started = now();
    const attemptMs = TIMEOUTS_MS[req.timeout ?? "short"];
    const deadline = started + attemptMs * DEADLINE_FACTOR;
    const usage = { promptTokens: 0, completionTokens: 0 };
    let attempts = 0;
    let extraToolCalls = 0;
    let messages = req.messages;

    const finish = (outcome: ApertusLogEntry["outcome"], err?: unknown) => {
      const entry: ApertusLogEntry = {
        event: "apertus.tool_call",
        tool: tool.name,
        outcome,
        ...(err instanceof ApertusError && { code: err.code }),
        ...(err instanceof ApertusError &&
          err.upstreamStatus !== undefined && {
            upstreamStatus: err.upstreamStatus,
          }),
        attempts,
        latencyMs: Math.round(now() - started),
        ...usage,
        ...(extraToolCalls > 0 && { extraToolCalls }),
      };
      log(entry);
      return entry;
    };

    /** Only errors from the transport are upstream errors. */
    const send = async (request: ChatRequest, timeoutMs: number) => {
      try {
        return await deps.transport(request, { timeoutMs, signal });
      } catch (err) {
        signal?.throwIfAborted();
        throw err instanceof ApertusError
          ? err
          : new ApertusError("apertus_error");
      }
    };

    try {
      const toolSpec = toToolSpec(tool);
      // A cut-off answer gets one extra attempt, so the repair retry for an
      // invalid answer is still there after it.
      let cutOffs = 0;
      while (attempts < MAX_ATTEMPTS + cutOffs) {
        signal?.throwIfAborted();
        const remaining = deadline - now();
        if (remaining <= 0) throw new ApertusError("apertus_timeout");
        attempts += 1;

        const response = await send(
          {
            model: deps.model,
            messages,
            tools: [toolSpec],
            tool_choice: { type: "function", function: { name: tool.name } },
            temperature: MODEL_SETTINGS.temperature,
            seed: MODEL_SETTINGS.seed,
            max_tokens: req.maxTokens ?? MODEL_SETTINGS.maxTokens,
          },
          Math.min(attemptMs, remaining),
        );
        usage.promptTokens += response.usage?.prompt_tokens ?? 0;
        usage.completionTokens += response.usage?.completion_tokens ?? 0;

        if (response.choices[0]?.finish_reason === "length") {
          // Cut off (e.g. the model pads its JSON with whitespace until
          // max_tokens): echoing that output would only make the repair
          // request too large. Ask again, briefly, without it.
          if (cutOffs === 0) {
            cutOffs = 1;
            messages = [...messages, { role: "user", content: CUT_OFF_REPAIR }];
            continue;
          }
          throw new ApertusError("model_output_invalid");
        }
        const read = readToolCall(response, req);
        extraToolCalls += read.extraToolCalls;
        if (read.ok) {
          const entry = finish("ok");
          return {
            value: read.value,
            meta: {
              tool: tool.name,
              servedModel: response.model,
              systemFingerprint: response.system_fingerprint ?? null,
              attempts,
              latencyMs: entry.latencyMs,
              usage: { ...usage },
            },
          };
        }
        messages = [...messages, ...read.repair];
      }
      throw new ApertusError("model_output_invalid");
    } catch (err) {
      finish(signal?.aborted ? "aborted" : "error", err);
      throw err;
    }
  }

  return { callTool };
}

/** The repair turn after an answer that hit max_tokens. */
export const CUT_OFF_REPAIR =
  "Your previous answer was cut off because it was too long. Call the tool " +
  "again with a short answer: keep any reasoning under 50 words, no " +
  "padding or repetition.";

function toToolSpec(tool: ToolDefinition<z.ZodType>) {
  const parameters: Record<string, unknown> = z.toJSONSchema(tool.schema, {
    io: "input",
  });
  // The "$schema" dialect URL is noise to the model; drop it.
  delete parameters.$schema;
  return {
    type: "function" as const,
    function: { name: tool.name, description: tool.description, parameters },
  };
}

type ToolCallResult = NonNullable<
  ChatResponse["choices"][number]["message"]["tool_calls"]
>[number];

type ReadResult<T> = { extraToolCalls: number } & (
  { ok: true; value: T } | { ok: false; repair: ChatMessage[] }
);

/** The assistant turn that made these tool calls, replayed in the repair. */
function assistantTurn(calls: ToolCallResult[]): ChatMessage {
  return {
    role: "assistant",
    content: null,
    tool_calls: calls.map((c) => ({
      id: c.id,
      type: "function",
      function: { name: c.function.name, arguments: c.function.arguments },
    })),
  };
}

/**
 * Validate the tool call; on failure, build the messages for the repair retry.
 * Repair messages are prompt content: they may echo values from the model's
 * output (Zod messages included), so they must never be logged (#58).
 */
function readToolCall<S extends z.ZodType>(
  response: ChatResponse,
  req: ToolCall<S>,
): ReadResult<z.output<S>> {
  const name = req.tool.name;
  const message = response.choices[0]?.message;
  const calls = message?.tool_calls ?? [];
  const matching = calls.filter((c) => c.function.name === name);
  const call = matching[0];

  if (!call && calls.length > 0) {
    // Every tool call needs a tool reply before the next user turn.
    return {
      ok: false,
      extraToolCalls: 0,
      repair: [
        assistantTurn(calls),
        ...calls.map((c): ChatMessage => ({
          role: "tool",
          tool_call_id: c.id,
          content: `You called ${c.function.name}, which is not available. Call ${name} instead.`,
        })),
      ],
    };
  }
  if (!call) {
    const content = message?.content;
    // The call written as text instead of a tool call (#159).
    const written = content ? readToolArguments(content, name) : undefined;
    if (content && written !== undefined) {
      const problem = checkArguments(written, req);
      if (problem.ok) return { ...problem, extraToolCalls: 0 };
      return {
        ok: false,
        extraToolCalls: 0,
        repair: [
          { role: "assistant", content },
          {
            role: "user",
            content: `The arguments for ${name} are invalid:\n${problem.text}\nCall ${name} again with corrected arguments.`,
          },
        ],
      };
    }
    return {
      ok: false,
      extraToolCalls: 0,
      repair: [
        // An empty assistant turn trips some chat templates; leave it out.
        ...(content
          ? [{ role: "assistant" as const, content } satisfies ChatMessage]
          : []),
        {
          role: "user",
          content: `You did not call the tool ${name}. Call ${name} with arguments that match its schema.`,
        },
      ],
    };
  }

  const extraToolCalls = matching.length - 1;
  const problem = findProblem(call.function.arguments, req);
  if (problem.ok) return { ...problem, extraToolCalls };
  return {
    ok: false,
    extraToolCalls,
    repair: [
      assistantTurn([call]),
      {
        role: "tool",
        tool_call_id: call.id,
        content: `The arguments for ${name} are invalid:\n${problem.text}\nCall ${name} again with corrected arguments.`,
      },
    ],
  };
}

function findProblem<S extends z.ZodType>(
  rawArguments: string,
  req: ToolCall<S>,
): { ok: true; value: z.output<S> } | { ok: false; text: string } {
  const json = readToolArguments(rawArguments, req.tool.name);
  if (json === undefined) {
    return { ok: false, text: "They are not a valid JSON object." };
  }
  return checkArguments(json, req);
}

function checkArguments<S extends z.ZodType>(
  json: unknown,
  req: ToolCall<S>,
): { ok: true; value: z.output<S> } | { ok: false; text: string } {
  const parsed = req.tool.schema.safeParse(json);
  if (!parsed.success) {
    return { ok: false, text: z.prettifyError(parsed.error) };
  }
  const extra = req.check?.(parsed.data);
  if (extra) return { ok: false, text: extra };
  return { ok: true, value: parsed.data };
}
