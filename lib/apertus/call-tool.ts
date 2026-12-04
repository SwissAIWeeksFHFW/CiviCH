// Co-authored-by: Claude Code <noreply@anthropic.com>
// callTool: one forced tool call to Apertus, its arguments parsed with the
// tool's Zod schema (ARCHITECTURE.md section 7). If they don't parse, or the
// caller's extra check rejects them, the model gets one repair retry with the
// problem; a second failure is `model_output_invalid`. Transport retries
// (network, 429, 5xx) happen below, in the transport.
//
// Logging: one line per call with the tool name, outcome, attempts, latency
// and token counts. Never prompts, facts, arguments or model output.
import "server-only";
import { z } from "zod";
import { ApertusError, type ApertusErrorCode } from "./errors";
import { MODEL_SETTINGS, TIMEOUTS_MS, type TimeoutClass } from "./settings";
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
   * Checks the schema can't express, e.g. "stepIds must be in the requested
   * set". Return a description of the problem (sent to the model in the
   * repair retry, never logged) or null when the value is fine.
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
  outcome: "ok" | "error";
  code?: ApertusErrorCode;
  upstreamStatus?: number;
  attempts: number;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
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
    const { tool } = req;
    const started = now();
    const usage = { promptTokens: 0, completionTokens: 0 };
    let attempts = 0;
    let messages = req.messages;

    const finish = (
      outcome: "ok" | "error",
      error?: ApertusError,
    ): ApertusLogEntry => {
      const entry: ApertusLogEntry = {
        event: "apertus.tool_call",
        tool: tool.name,
        outcome,
        ...(error && { code: error.code }),
        ...(error?.upstreamStatus !== undefined && {
          upstreamStatus: error.upstreamStatus,
        }),
        attempts,
        latencyMs: Math.round(now() - started),
        ...usage,
      };
      log(entry);
      return entry;
    };

    try {
      const toolSpec = toToolSpec(tool);
      while (attempts < MAX_ATTEMPTS) {
        attempts += 1;
        const request: ChatRequest = {
          model: deps.model,
          messages,
          tools: [toolSpec],
          tool_choice: { type: "function", function: { name: tool.name } },
          temperature: MODEL_SETTINGS.temperature,
          seed: MODEL_SETTINGS.seed,
          max_tokens: req.maxTokens ?? MODEL_SETTINGS.maxTokens,
        };
        const response = await deps.transport(request, {
          timeoutMs: TIMEOUTS_MS[req.timeout ?? "short"],
        });
        usage.promptTokens += response.usage?.prompt_tokens ?? 0;
        usage.completionTokens += response.usage?.completion_tokens ?? 0;

        const read = readToolCall(response, req);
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
      const error =
        err instanceof ApertusError ? err : new ApertusError("apertus_error");
      finish("error", error);
      throw error;
    }
  }

  return { callTool };
}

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

type ReadResult<T> =
  { ok: true; value: T } | { ok: false; repair: ChatMessage[] };

/** Validate the tool call; on failure, build the messages for the repair retry. */
function readToolCall<S extends z.ZodType>(
  response: ChatResponse,
  req: ToolCall<S>,
): ReadResult<z.output<S>> {
  const name = req.tool.name;
  const message = response.choices[0]?.message;
  const call = message?.tool_calls?.find((c) => c.function.name === name);
  if (!call) {
    return {
      ok: false,
      repair: [
        { role: "assistant", content: message?.content ?? "" },
        {
          role: "user",
          content: `You did not call the tool ${name}. Call ${name} with arguments that match its schema.`,
        },
      ],
    };
  }

  const problem = findProblem(call.function.arguments, req);
  if (problem.ok) return problem;
  return {
    ok: false,
    repair: [
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: call.id,
            type: "function",
            function: { name, arguments: call.function.arguments },
          },
        ],
      },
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
  let json: unknown;
  try {
    json = JSON.parse(rawArguments);
  } catch {
    return { ok: false, text: "They are not valid JSON." };
  }
  const parsed = req.tool.schema.safeParse(json);
  if (!parsed.success) {
    return { ok: false, text: z.prettifyError(parsed.error) };
  }
  const extra = req.check?.(parsed.data);
  if (extra) return { ok: false, text: extra };
  return { ok: true, value: parsed.data };
}
