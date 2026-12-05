// Co-authored-by: Claude Code <noreply@anthropic.com>
/**
 * Apertus endpoint capability probe (#29).
 *
 * Calls the configured OpenAI-compatible Apertus endpoint with synthetic
 * prompts only (no personal data) and prints a Markdown capability report
 * on stdout. Opt-in and never part of `pnpm test`:
 *
 *   node --env-file=.env.local --experimental-strip-types scripts/probe-apertus.ts
 *   pnpm probe:apertus >> "$GITHUB_STEP_SUMMARY"   # CI live job
 *
 * Safety: the API key is only placed in the Authorization header and never
 * printed. Error output is limited to HTTP status plus error.code/type.
 * Model text is truncated. Only rate-limit / request-id headers are printed.
 * Exit 0 = report printed (or skipped in mock mode); exit 1 = missing config,
 * unreachable endpoint or rejected key.
 */
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { crc32, deflateSync } from "node:zlib";
import { z } from "zod";

const USER_AGENT = "civich-probe/0.1";
const TEXT_LIMIT = 200;
const REPEATS = 5;
// Per request; matches the 1024 px image budget. A hung call becomes an
// error row instead of stalling the run, so partial results still print.
const REQUEST_TIMEOUT_MS = 60_000;
const SAFE_HEADER = /^(x-ratelimit|retry-after|x-request-id)/i;

// --- configuration --------------------------------------------------------

// Run only when executed directly, so tests can import the pure helpers.
const IS_ENTRY =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (IS_ENTRY && process.env.CIVICH_MOCK === "1") {
  console.log("probe skipped: mock mode (CIVICH_MOCK=1)");
  process.exit(0);
}

const missing = ["APERTUS_BASE_URL", "APERTUS_API_KEY", "APERTUS_MODEL"].filter(
  (name) => !process.env[name],
);
if (IS_ENTRY && missing.length > 0) {
  console.error(`probe aborted: missing ${missing.join(", ")}`);
  process.exit(1);
}
const BASE_URL = (process.env.APERTUS_BASE_URL ?? "").replace(/\/+$/, "");
const API_KEY = process.env.APERTUS_API_KEY ?? "";
const MODEL = process.env.APERTUS_MODEL ?? "";

// --- response schemas -----------------------------------------------------

const ToolCall = z.object({
  function: z.object({ name: z.string(), arguments: z.string() }),
});
const Message = z.object({
  content: z.string().nullish(),
  reasoning_content: z.string().nullish(),
  tool_calls: z.array(ToolCall).nullish(),
});
const ChatResponse = z.object({
  model: z.string().nullish(),
  system_fingerprint: z.string().nullish(),
  choices: z
    .array(z.object({ message: Message, finish_reason: z.string().nullish() }))
    .min(1),
  usage: z
    .object({ prompt_tokens: z.number(), completion_tokens: z.number() })
    .nullish(),
});
type ChatResponse = z.infer<typeof ChatResponse>;
const ModelList = z.object({
  data: z.array(z.looseObject({ id: z.string() })),
});
const ErrorBody = z.object({
  error: z.object({
    code: z.union([z.string(), z.number()]).nullish(),
    type: z.string().nullish(),
  }),
});
const StreamChunk = z.object({
  choices: z
    .array(
      z.object({
        delta: z
          .object({
            content: z.string().nullish(),
            tool_calls: z.array(z.unknown()).nullish(),
          })
          .nullish(),
      }),
    )
    .nullish(),
});

// --- HTTP helpers ---------------------------------------------------------

type Category = "text" | "tool" | "image-64" | "image-1024" | "other";
type CallResult = {
  status: number;
  ms: number;
  body: unknown;
  headers: Headers;
  chat: ChatResponse | null;
};

/** Per-category latency samples (successful calls) and failed-call counts. */
export type LatencyStats = {
  samples: number[];
  timeouts: number;
  errors: number;
};
const latencies = new Map<Category, LatencyStats>();

function latencyStats(category: Category): LatencyStats {
  let stats = latencies.get(category);
  if (!stats) {
    stats = { samples: [], timeouts: 0, errors: 0 };
    latencies.set(category, stats);
  }
  return stats;
}
let callCount = 0;

function headers(): Record<string, string> {
  return {
    Authorization: `Bearer ${API_KEY}`,
    "Content-Type": "application/json",
    "User-Agent": USER_AGENT,
  };
}

async function request(
  path: string,
  init: { method: "GET" | "POST"; body?: object },
  category: Category = "other",
): Promise<CallResult> {
  callCount += 1;
  const started = performance.now();
  let response: Response;
  let text: string;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method: init.method,
      headers: headers(),
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    text = await response.text();
  } catch (error) {
    // Status 0 = no HTTP response (timeout or network error).
    if (category !== "other") {
      const stats = latencyStats(category);
      if (failureType(error) === "timeout") stats.timeouts += 1;
      else stats.errors += 1;
    }
    return {
      status: 0,
      ms: Math.round(performance.now() - started),
      body: { error: { type: failureType(error) } },
      headers: new Headers(),
      chat: null,
    };
  }
  const ms = Math.round(performance.now() - started);
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  const parsed = ChatResponse.safeParse(body);
  if (category !== "other") {
    const stats = latencyStats(category);
    if (response.ok) stats.samples.push(ms);
    else stats.errors += 1;
  }
  return {
    status: response.status,
    ms,
    body,
    headers: response.headers,
    chat: response.ok && parsed.success ? parsed.data : null,
  };
}

function chat(body: object, category: Category = "other") {
  return request(
    "/chat/completions",
    { method: "POST", body: { model: MODEL, temperature: 0, ...body } },
    category,
  );
}

function failureType(error: unknown): string {
  return error instanceof Error && error.name === "TimeoutError"
    ? "timeout"
    : "network";
}

/** Time to first content/tool delta in a streamed response. */
async function timeToFirstToken(body: object): Promise<string> {
  try {
    return await streamTimeToFirstToken(body);
  } catch (error) {
    return `no response (${failureType(error)})`;
  }
}

async function streamTimeToFirstToken(body: object): Promise<string> {
  callCount += 1;
  const started = performance.now();
  const response = await fetch(`${BASE_URL}/chat/completions`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({
      model: MODEL,
      temperature: 0,
      stream: true,
      ...body,
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    return `HTTP ${response.status}`;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let ttft: number | null = null;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (ttft !== null || !line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") continue;
      try {
        const chunk = StreamChunk.safeParse(JSON.parse(data));
        const delta = chunk.success ? chunk.data.choices?.[0]?.delta : null;
        if (
          delta?.content ||
          (delta?.tool_calls && delta.tool_calls.length > 0)
        ) {
          ttft = Math.round(performance.now() - started);
        }
      } catch {
        // ignore keep-alive or partial lines
      }
    }
  }
  const total = Math.round(performance.now() - started);
  return ttft === null
    ? `no token (total ${total} ms)`
    : `${ttft} ms (total ${total} ms)`;
}

// --- formatting helpers ---------------------------------------------------

function short(text: string | null | undefined): string {
  if (!text) return "∅";
  const flat = text.replace(/\s+/g, " ").replace(/\|/g, "\\|").trim();
  return flat.length > TEXT_LIMIT ? `${flat.slice(0, TEXT_LIMIT)}…` : flat;
}

function errorSummary(result: CallResult): string {
  const parsed = ErrorBody.safeParse(result.body);
  if (result.status === 0)
    return `no response (${parsed.success ? parsed.data.error.type : "network"})`;
  const parts = [`HTTP ${result.status}`];
  if (parsed.success) {
    if (parsed.data.error.code != null)
      parts.push(`code=${parsed.data.error.code}`);
    if (parsed.data.error.type) parts.push(`type=${parsed.data.error.type}`);
  }
  return parts.join(" ");
}

function outcome(result: CallResult): string {
  if (!result.chat) return errorSummary(result);
  const choice = result.chat.choices[0];
  const calls = choice?.message.tool_calls ?? [];
  const toolText = calls
    .map((c) => `${c.function.name}(${c.function.arguments})`)
    .join("; ");
  const text = toolText || choice?.message.content;
  return `200, finish=${choice?.finish_reason ?? "∅"}, ${result.ms} ms: ${short(text)}`;
}

function fingerprint(result: CallResult): string {
  if (!result.chat) return `error:${result.status}`;
  const message = result.chat.choices[0]?.message;
  const payload = JSON.stringify({
    content: message?.content ?? null,
    tools: (message?.tool_calls ?? []).map((c) => c.function),
  });
  return createHash("sha256").update(payload).digest("hex").slice(0, 12);
}

export function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(
    sorted.length - 1,
    Math.ceil((p / 100) * sorted.length) - 1,
  );
  return sorted[Math.max(0, index)] ?? 0;
}

/**
 * Row 9 verdict. Failed calls never drop out silently: a timeout (60 s,
 * above every budget) means "over budget"; any other failed call, or a
 * category without samples, means "incomplete".
 */
export function latencyVerdict(
  budgets: readonly { stats: LatencyStats; limitMs: number }[],
): "within budget" | "over budget" | "incomplete" {
  if (budgets.some(({ stats }) => stats.timeouts > 0)) return "over budget";
  if (
    budgets.some(({ stats }) => stats.errors > 0 || stats.samples.length === 0)
  )
    return "incomplete";
  return budgets.every(
    ({ stats, limitMs }) => percentile(stats.samples, 95) < limitMs,
  )
    ? "within budget"
    : "over budget";
}

/** Notes cell, e.g. "text 11 ok / 1 timeout, p95 840 ms". */
export function latencyNote(category: string, stats: LatencyStats): string {
  const counts = [`${stats.samples.length} ok`];
  if (stats.timeouts > 0) counts.push(`${stats.timeouts} timeout`);
  if (stats.errors > 0) counts.push(`${stats.errors} error`);
  const p95 =
    stats.samples.length > 0
      ? `${percentile(stats.samples, 95)} ms`
      : "no data";
  return `${category} ${counts.join(" / ")}, p95 ${p95}`;
}

// --- synthetic test images ------------------------------------------------

function solidPng(size: number, rgb: [number, number, number]): string {
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const typed = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(typed));
    return Buffer.concat([length, typed, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // colour type RGB
  const row = Buffer.alloc(1 + size * 3);
  for (let x = 0; x < size; x += 1) row.set(rgb, 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString("base64")}`;
}

// 16×16 solid red, synthetic (generated with sips / cwebp).
const RED_JPEG =
  "data:image/jpeg;base64," +
  [
    "/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAA",
    "AAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAAEKADAAQAAAABAAAAEAAAAAD/wAARCAAQABAD",
    "ASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIE",
    "AwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRol",
    "JicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKT",
    "lJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx",
    "8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQD",
    "BAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcY",
    "GRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImK",
    "kpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq",
    "8vP09fb3+Pn6/9sAQwACAgICAgIDAgIDBQMDAwUGBQUFBQYIBgYGBgYICggICAgICAoKCgoK",
    "CgoKDAwMDAwMDg4ODg4PDw8PDw8PDw8P/9sAQwECAgIEBAQHBAQHEAsJCxAQEBAQEBAQEBAQ",
    "EBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQ/90ABAAB/9oADAMBAAIR",
    "AxEAPwD4vooor+Uz/fw//9k=",
  ].join("");
const RED_WEBP =
  "data:image/webp;base64,UklGRjgAAABXRUJQVlA4ICwAAACQAQCdASoQABAAAsBMJaACdLoAA5gA/u5DH+5sc4twV/9tD/9aH/60P+lAAA==";

// --- request bodies -------------------------------------------------------

const TEXT_BODY = {
  max_tokens: 64,
  messages: [
    { role: "system", content: "Answer in one short sentence." },
    {
      role: "user",
      content:
        "Je déménage de Morges à Lausanne. Quel office dois-je contacter ?",
    },
  ],
};

const RECORD_FACT = {
  type: "function",
  function: {
    name: "record_fact",
    description: "Record one fact stated by the user.",
    parameters: {
      type: "object",
      properties: {
        fact_id: { type: "string", enum: ["move_date", "has_dog"] },
        value: { type: "string" },
      },
      required: ["fact_id", "value"],
      additionalProperties: false,
    },
  },
};
const ASK_OFFICE = {
  type: "function",
  function: {
    name: "ask_office",
    description: "Ask which office handles a procedure.",
    parameters: {
      type: "object",
      properties: { procedure: { type: "string" } },
      required: ["procedure"],
      additionalProperties: false,
    },
  },
};
const FORCE_RECORD = { type: "function", function: { name: "record_fact" } };
const TOOL_MESSAGES = [
  { role: "user", content: "I move on 1 March 2027 with my dog." },
];
const TOOL_BODY = {
  max_tokens: 128,
  messages: TOOL_MESSAGES,
  tools: [RECORD_FACT],
  tool_choice: FORCE_RECORD,
};

function imageBody(url: string, maxTokens = 16) {
  return {
    max_tokens: maxTokens,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "text",
            text: "What single colour fills this image? Answer with one English word.",
          },
          { type: "image_url", image_url: { url } },
        ],
      },
    ],
  };
}

// --- report ---------------------------------------------------------------

type Row = { id: string; capability: string; result: string; notes: string };
const rows: Row[] = [];
const details: string[] = [];

function row(id: string, capability: string, result: string, notes: string) {
  rows.push({ id, capability, result, notes: notes.replace(/\|/g, "\\|") });
}
function detail(title: string, lines: string[]) {
  details.push(`### ${title}`, "", ...lines.map((l) => `- ${l}`), "");
}

function toolVerdict(result: CallResult): string {
  if (!result.chat) return `rejected (${errorSummary(result)})`;
  const calls = result.chat.choices[0]?.message.tool_calls ?? [];
  if (calls.length === 0) return "ignored (no tool call)";
  const call = calls[0];
  try {
    const args: unknown = JSON.parse(call?.function.arguments ?? "");
    const valid = z
      .object({ fact_id: z.enum(["move_date", "has_dog"]), value: z.string() })
      .strict()
      .safeParse(args).success;
    return valid ? "supported (valid args)" : "invalid (args fail schema)";
  } catch {
    return "invalid (args not JSON)";
  }
}

async function repeat(body: object, category: Category, extra: object = {}) {
  const hashes: string[] = [];
  const failures: number[] = [];
  for (let i = 0; i < REPEATS; i += 1) {
    const result = await chat({ ...body, ...extra }, category);
    if (!result.chat) failures.push(result.status);
    hashes.push(fingerprint(result));
  }
  const distinct = new Set(hashes).size;
  // Identical error responses must not count as determinism.
  const verdict =
    failures.length > 0
      ? "error"
      : distinct === 1
        ? "pass"
        : distinct < REPEATS
          ? "partial"
          : "fail";
  return { verdict, distinct, hashes, failures };
}

async function main() {
  // 1. /models
  let models: CallResult;
  try {
    models = await request("/models", { method: "GET" });
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    console.error(`probe aborted: endpoint unreachable (${name})`);
    process.exit(1);
  }
  if (models.status === 0) {
    console.error(`probe aborted: endpoint ${errorSummary(models)}`);
    process.exit(1);
  }
  if (models.status === 401 || models.status === 403) {
    console.error(`probe aborted: key rejected (${errorSummary(models)})`);
    process.exit(1);
  }
  const list = ModelList.safeParse(models.body);
  const ids = list.success ? list.data.data.map((m) => m.id) : [];
  const own = list.success
    ? list.data.data.find((m) => m.id === MODEL)
    : undefined;
  const thinkingId = ids.find(
    (id) => id.startsWith(MODEL) && /thinking/i.test(id),
  );
  const contextLength = own
    ? Object.entries(own)
        .filter(([k]) => /context|max_model_len|max_tokens/i.test(k))
        .map(([k, v]) => `${k}=${String(v)}`)
        .join(", ")
    : "";
  row(
    "1",
    "`GET /models`",
    models.status === 200
      ? own
        ? "listed"
        : "model not listed"
      : errorSummary(models),
    `${ids.length} models; ${contextLength || "no context field"}`,
  );
  detail("1. Models", [
    `Status ${models.status}, ${models.ms} ms`,
    `Apertus ids: ${ids.filter((id) => /apertus/i.test(id)).join(", ") || "none"}`,
    `Configured model listed: ${own ? "yes" : "no"}; thinking variant: ${thinkingId ?? "none"}`,
    `Model metadata: ${contextLength || "none"}`,
    `Rate-limit headers: ${
      [...models.headers.entries()]
        .filter(([k]) => SAFE_HEADER.test(k))
        .map(([k, v]) => `${k}=${v}`)
        .join(", ") || "none"
    }`,
  ]);

  // 2. Plain text
  const text = await chat(TEXT_BODY, "text");
  const textOk =
    !!text.chat?.choices[0]?.message.content &&
    text.chat.choices[0].finish_reason === "stop" &&
    !!text.chat.usage;
  row("2", "Text chat (FR)", textOk ? "pass" : "fail", outcome(text));
  detail("2. Text", [
    outcome(text),
    `response.model=${text.chat?.model ?? "∅"}, system_fingerprint=${text.chat?.system_fingerprint ?? "∅"}`,
    `usage=${JSON.stringify(text.chat?.usage ?? null)}`,
    `Rate-limit headers: ${
      [...text.headers.entries()]
        .filter(([k]) => SAFE_HEADER.test(k))
        .map(([k, v]) => `${k}=${v}`)
        .join(", ") || "none"
    }`,
  ]);

  // 3. Images
  const red = [255, 0, 0] as [number, number, number];
  const png64 = await chat(imageBody(solidPng(64, red)), "image-64");
  const png1024 = await chat(imageBody(solidPng(1024, red)), "image-1024");
  const jpeg = await chat(imageBody(RED_JPEG), "image-64");
  const webp = await chat(imageBody(RED_WEBP), "image-64");
  const sawRed = (r: CallResult) =>
    /red|rouge|rot/i.test(r.chat?.choices[0]?.message.content ?? "");
  const imageResults = { png64, png1024, jpeg, webp };
  const imageVerdict = Object.values(imageResults).every(sawRed)
    ? "pass"
    : Object.values(imageResults).some((r) => r.chat)
      ? "partial"
      : "fail";
  row(
    "3",
    "Image input",
    imageVerdict,
    `png64 ${sawRed(png64) ? "ok" : "✗"}, png1024 ${sawRed(png1024) ? "ok" : "✗"} (${png1024.chat?.usage?.prompt_tokens ?? "?"} prompt tokens), jpeg ${sawRed(jpeg) ? "ok" : "✗"}, webp ${sawRed(webp) ? "ok" : "✗"}`,
  );
  detail(
    "3. Image input",
    Object.entries(imageResults).map(
      ([name, r]) =>
        `${name}: ${outcome(r)}; prompt_tokens=${r.chat?.usage?.prompt_tokens ?? "?"}`,
    ),
  );

  // 4. Tools
  const forced = await chat(TOOL_BODY, "tool");
  const required = await chat(
    { ...TOOL_BODY, tool_choice: "required" },
    "tool",
  );
  const auto = await chat({ ...TOOL_BODY, tool_choice: "auto" }, "tool");
  const twoTools = await chat(
    { ...TOOL_BODY, tools: [RECORD_FACT, ASK_OFFICE] },
    "tool",
  );
  // "supported" only when the args parse and match the schema.
  const toolModes = [forced, required, auto, twoTools].map(toolVerdict);
  const forcedKind = toolModes[0]?.split(" ")[0] ?? "?";
  row(
    "4",
    "Tool calling",
    forcedKind !== "supported"
      ? forcedKind
      : toolModes.every((v) => v.startsWith("supported"))
        ? "supported"
        : "partial",
    `forced: ${toolModes[0]}; required: ${toolModes[1]}; auto: ${toolModes[2]}; 2 tools forced: ${toolModes[3]}`,
  );
  detail("4. Tool calling", [
    `forced: ${outcome(forced)}`,
    `"required": ${outcome(required)}`,
    `"auto": ${outcome(auto)}`,
    `two tools, forced: ${outcome(twoTools)}`,
  ]);

  // 5. JSON output
  const jsonPrompt = {
    max_tokens: 64,
    messages: [
      { role: "system", content: 'Reply with JSON {"office": string}.' },
      { role: "user", content: "Who registers a move to Lausanne?" },
    ],
  };
  const jsonObject = await chat({
    ...jsonPrompt,
    response_format: { type: "json_object" },
  });
  const jsonSchema = await chat({
    ...jsonPrompt,
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "office",
        strict: true,
        schema: {
          type: "object",
          properties: { office: { type: "string" } },
          required: ["office"],
          additionalProperties: false,
        },
      },
    },
  });
  const validJson = (r: CallResult) => {
    try {
      return z
        .object({ office: z.string() })
        .safeParse(JSON.parse(r.chat?.choices[0]?.message.content ?? ""))
        .success;
    } catch {
      return false;
    }
  };
  const jsonVerdict = (r: CallResult) =>
    r.chat
      ? validJson(r)
        ? "valid"
        : "invalid JSON"
      : `rejected (${errorSummary(r)})`;
  row(
    "5",
    "JSON output",
    validJson(jsonSchema) ? "pass" : validJson(jsonObject) ? "partial" : "fail",
    `json_object: ${jsonVerdict(jsonObject)}; json_schema: ${jsonVerdict(jsonSchema)}`,
  );
  detail("5. JSON output", [
    `json_object: ${outcome(jsonObject)}`,
    `json_schema (strict): ${outcome(jsonSchema)}`,
  ]);

  // 6. Determinism at temperature 0
  const textRuns = await repeat(TEXT_BODY, "text");
  const toolRuns = await repeat(TOOL_BODY, "tool");
  const runSummary = (name: string, runs: typeof textRuns) =>
    runs.verdict === "error"
      ? `${name}: ${runs.failures.length}/${REPEATS} failed (${runs.failures.join(", ")})`
      : `${name}: ${runs.distinct}/${REPEATS} distinct`;
  row(
    "6",
    "Temperature 0 determinism",
    textRuns.verdict === "error" || toolRuns.verdict === "error"
      ? "error"
      : textRuns.verdict === "pass" && toolRuns.verdict === "pass"
        ? "pass"
        : "partial",
    `${runSummary("text", textRuns)}; ${runSummary("tool", toolRuns)}`,
  );
  detail("6. Determinism (temperature 0, 5 sequential runs)", [
    `text hashes: ${textRuns.hashes.join(", ")}`,
    `tool hashes: ${toolRuns.hashes.join(", ")}`,
  ]);

  // 7. Seed
  const seedProbe = await chat({ ...TEXT_BODY, seed: 42 }, "text");
  let seedRow: string;
  let seedNotes: string;
  if (!seedProbe.chat) {
    seedRow = "rejected";
    seedNotes = errorSummary(seedProbe);
    detail("7. Seed", [`seed=42: ${outcome(seedProbe)}`]);
  } else {
    const seeded = await repeat(TEXT_BODY, "text", { seed: 42 });
    const other = await chat({ ...TEXT_BODY, seed: 7 }, "text");
    if (
      seeded.verdict === "error" ||
      textRuns.verdict === "error" ||
      !other.chat
    ) {
      // Without successful runs there is nothing to compare.
      seedRow = "accepted, comparison error";
      seedNotes = `${runSummary("seed 42", seeded)}; ${runSummary("unseeded", textRuns)}; seed 7: ${other.chat ? "ok" : errorSummary(other)}`;
    } else {
      const changes = fingerprint(other) !== seeded.hashes[0];
      seedRow =
        seeded.distinct < textRuns.distinct ? "accepted" : "accepted-no-effect";
      seedNotes = `seed 42: ${seeded.distinct}/${REPEATS} distinct; seed 7 ${changes ? "differs" : "same"}`;
    }
    detail("7. Seed", [
      `seed=42 hashes: ${seeded.hashes.join(", ")}`,
      `seed=7: ${fingerprint(other)} (${outcome(other)})`,
    ]);
  }
  row("7", "`seed`", seedRow, seedNotes);

  // 8. Thinking
  const reasoningMarker = (r: CallResult) => {
    const message = r.chat?.choices[0]?.message;
    if (message?.reasoning_content) return "reasoning_content";
    if (/<\|inner_prefix\|>/.test(message?.content ?? ""))
      return "inner_prefix in content";
    return "none";
  };
  const kwargs = await chat({
    ...TEXT_BODY,
    chat_template_kwargs: { enable_thinking: false },
  });
  const thinkingLines = [
    `base model reasoning: ${reasoningMarker(text)}`,
    `chat_template_kwargs.enable_thinking=false: ${outcome(kwargs)}`,
  ];
  let thinkingNotes = `base: ${reasoningMarker(text)}; kwargs: ${kwargs.chat ? "accepted" : errorSummary(kwargs)}`;
  if (thinkingId) {
    const thinkText = await request("/chat/completions", {
      method: "POST",
      body: {
        ...TEXT_BODY,
        model: thinkingId,
        temperature: 0,
        max_tokens: 512,
      },
    });
    const thinkTool = await request("/chat/completions", {
      method: "POST",
      body: { ...TOOL_BODY, model: thinkingId, temperature: 0 },
    });
    thinkingLines.push(
      `${thinkingId} text: ${outcome(thinkText)}; reasoning: ${reasoningMarker(thinkText)}`,
      `${thinkingId} forced tool: ${toolVerdict(thinkTool)}`,
    );
    thinkingNotes += `; ${thinkingId}: reasoning ${reasoningMarker(thinkText)}, tools ${toolVerdict(thinkTool)}`;
  } else {
    thinkingNotes += "; no thinking model listed";
  }
  row(
    "8",
    "Thinking mode",
    !text.chat
      ? "error"
      : reasoningMarker(text) === "none"
        ? "off by default"
        : "on",
    thinkingNotes,
  );
  detail("8. Thinking", thinkingLines);

  // 9. Latency + TTFT
  const ttftText = await timeToFirstToken(TEXT_BODY);
  const ttftTool = await timeToFirstToken(TOOL_BODY);
  const latencyLines = [...latencies.entries()].map(([category, stats]) => {
    const { samples } = stats;
    const spread =
      samples.length > 0
        ? `, p50=${percentile(samples, 50)} ms, max=${Math.max(...samples)} ms`
        : "";
    return `${latencyNote(category, stats)}${spread}`;
  });
  const budgets: [Category, number][] = [
    ["text", 20_000],
    ["tool", 20_000],
    ["image-1024", 60_000],
  ];
  const budgeted = budgets.map(([c, limitMs]) => ({
    category: c,
    stats: latencyStats(c),
    limitMs,
  }));
  row(
    "9",
    "Latency",
    latencyVerdict(budgeted),
    `${budgeted.map(({ category, stats }) => latencyNote(category, stats)).join("; ")}; TTFT text ${ttftText}`,
  );
  detail("9. Latency", [
    ...latencyLines,
    `TTFT (stream) text: ${ttftText}`,
    `TTFT (stream) forced tool: ${ttftTool}`,
  ]);

  // 10. Long context (~24k tokens)
  const lorem =
    "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor. ";
  const longContext = await chat({
    max_tokens: 16,
    messages: [
      { role: "system", content: "Reply with the single word OK." },
      { role: "user", content: lorem.repeat(1500) },
    ],
  });
  row(
    "10",
    "Long context (~24k)",
    longContext.chat ? "pass" : "fail",
    longContext.chat
      ? `${longContext.chat.usage?.prompt_tokens ?? "?"} prompt tokens, ${longContext.ms} ms`
      : errorSummary(longContext),
  );
  detail("10. Long context", [outcome(longContext)]);

  // 11. Rate limits: burst of 10 small concurrent calls
  const burst = await Promise.all(
    Array.from({ length: 10 }, () =>
      chat({ max_tokens: 8, messages: [{ role: "user", content: "Say OK." }] }),
    ),
  );
  const statuses = burst.reduce<Record<string, number>>((acc, r) => {
    acc[r.status] = (acc[r.status] ?? 0) + 1;
    return acc;
  }, {});
  const limitHeaders = [...(burst[0]?.headers.entries() ?? [])]
    .filter(([k]) => SAFE_HEADER.test(k))
    .map(([k, v]) => `${k}=${v}`);
  row(
    "11",
    "Rate limits",
    statuses["429"]
      ? "throttled in burst"
      : statuses["200"] === burst.length
        ? "burst ok"
        : "error",
    `10 concurrent: ${JSON.stringify(statuses)}; headers: ${limitHeaders.join(", ") || "none"}`,
  );
  detail("11. Rate limits", [
    `burst statuses: ${JSON.stringify(statuses)}`,
    `burst wall time max: ${Math.max(...burst.map((r) => r.ms))} ms`,
    `headers: ${limitHeaders.join(", ") || "none"}`,
  ]);

  // Report
  const host = new URL(BASE_URL).host;
  console.log(
    [
      "## Apertus endpoint probe",
      "",
      `Endpoint host \`${host}\`, model \`${MODEL}\`, ${new Date().toISOString()}, ${callCount} calls.`,
      "",
      "| # | Capability | Result | Notes |",
      "|---|---|---|---|",
      ...rows.map(
        (r) => `| ${r.id} | ${r.capability} | ${r.result} | ${r.notes} |`,
      ),
      "",
      ...details,
    ].join("\n"),
  );
}

if (IS_ENTRY) {
  main().catch((error: unknown) => {
    const name = error instanceof Error ? error.name : "Error";
    console.error(`probe failed: ${name}`);
    process.exit(1);
  });
}
