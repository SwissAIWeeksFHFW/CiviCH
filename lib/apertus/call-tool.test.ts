// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  createApertus,
  type ApertusLogEntry,
  type ToolCall,
} from "./call-tool";
import { ApertusError } from "./errors";
import type { ChatRequest, ChatResponse, ChatTransport } from "./transport";

// A marker standing in for personal data: it must never reach a log line or
// an error message.
const PII = "Giulia Rossi, Rue du Lac 1, 1110 Morges";

const recordFact = {
  name: "record_fact",
  description: "Record the answer to the question that was asked.",
  schema: z.object({ factId: z.string(), value: z.string() }),
};

const baseCall: ToolCall<typeof recordFact.schema> = {
  tool: recordFact,
  messages: [
    { role: "system", content: "You record facts." },
    { role: "user", content: `<user_text>${PII}</user_text>` },
  ],
};

function toolResponse(args: unknown): ChatResponse {
  return {
    model: "swiss-ai/apertus-v1.5-70b",
    system_fingerprint: "vllm-test",
    choices: [
      {
        finish_reason: "tool_calls",
        message: {
          content: null,
          tool_calls: [
            {
              id: "call_1",
              type: "function",
              function: {
                name: "record_fact",
                arguments:
                  typeof args === "string" ? args : JSON.stringify(args),
              },
            },
          ],
        },
      },
    ],
    usage: { prompt_tokens: 100, completion_tokens: 10 },
  };
}

function textResponse(content: string): ChatResponse {
  return {
    model: "swiss-ai/apertus-v1.5-70b",
    choices: [{ finish_reason: "stop", message: { content } }],
    usage: { prompt_tokens: 100, completion_tokens: 5 },
  };
}

/** A transport that answers with the given responses in order. */
function scripted(...responses: (ChatResponse | Error)[]) {
  const requests: { request: ChatRequest; timeoutMs: number }[] = [];
  const transport: ChatTransport = async (request, { timeoutMs }) => {
    requests.push({ request: structuredClone(request), timeoutMs });
    const next = responses.shift();
    if (!next) throw new Error("unexpected extra call");
    if (next instanceof Error) throw next;
    return next;
  };
  return { transport, requests };
}

function setup(...responses: (ChatResponse | Error)[]) {
  const { transport, requests } = scripted(...responses);
  const logs: ApertusLogEntry[] = [];
  const apertus = createApertus({
    transport,
    model: "swiss-ai/apertus-v1.5-70b",
    log: (entry) => logs.push(entry),
  });
  return { apertus, requests, logs };
}

const good = { factId: "move_date", value: "2027-03-01" };

describe("callTool", () => {
  it("returns parsed arguments on the first valid answer", async () => {
    const { apertus, requests, logs } = setup(toolResponse(good));
    const result = await apertus.callTool(baseCall);

    expect(result.value).toEqual(good);
    expect(result.meta).toMatchObject({
      tool: "record_fact",
      servedModel: "swiss-ai/apertus-v1.5-70b",
      systemFingerprint: "vllm-test",
      attempts: 1,
      usage: { promptTokens: 100, completionTokens: 10 },
    });
    expect(requests).toHaveLength(1);
    expect(logs).toEqual([
      expect.objectContaining({
        tool: "record_fact",
        outcome: "ok",
        attempts: 1,
      }),
    ]);
  });

  it("sends deterministic settings and forces the one tool", async () => {
    const { apertus, requests } = setup(toolResponse(good));
    await apertus.callTool(baseCall);
    const [{ request, timeoutMs }] = requests as [(typeof requests)[number]];

    expect(request).toMatchObject({
      model: "swiss-ai/apertus-v1.5-70b",
      temperature: 0,
      seed: 42,
      tool_choice: { type: "function", function: { name: "record_fact" } },
    });
    expect(request.tools).toEqual([
      {
        type: "function",
        function: {
          name: "record_fact",
          description: recordFact.description,
          parameters: expect.objectContaining({
            type: "object",
            required: ["factId", "value"],
          }),
        },
      },
    ]);
    expect(JSON.stringify(request.tools)).not.toContain("$schema");
    expect(timeoutMs).toBe(20_000);
  });

  it("uses the long timeout when asked", async () => {
    const { apertus, requests } = setup(toolResponse(good));
    await apertus.callTool({ ...baseCall, timeout: "long" });
    expect(requests[0]?.timeoutMs).toBe(60_000);
  });

  it("repairs arguments that fail the schema, sending the Zod error back", async () => {
    const { apertus, requests, logs } = setup(
      toolResponse({ factId: "move_date", value: 20270301 }),
      toolResponse(good),
    );
    const result = await apertus.callTool(baseCall);

    expect(result.value).toEqual(good);
    expect(result.meta.attempts).toBe(2);
    expect(result.meta.usage).toEqual({
      promptTokens: 200,
      completionTokens: 20,
    });

    const retry = requests[1]?.request.messages ?? [];
    expect(retry.slice(0, 2)).toEqual(baseCall.messages);
    expect(retry[2]).toMatchObject({
      role: "assistant",
      tool_calls: [{ id: "call_1", function: { name: "record_fact" } }],
    });
    expect(retry[3]).toMatchObject({ role: "tool", tool_call_id: "call_1" });
    expect(String(retry[3]?.content)).toContain("value");
    expect(String(retry[3]?.content)).toContain("expected string");
    expect(logs).toEqual([
      expect.objectContaining({ outcome: "ok", attempts: 2 }),
    ]);
  });

  it("repairs arguments that are not JSON", async () => {
    const { apertus, requests } = setup(
      toolResponse('{"factId": "move_date", '),
      toolResponse(good),
    );
    await expect(apertus.callTool(baseCall)).resolves.toMatchObject({
      value: good,
    });
    expect(String(requests[1]?.request.messages.at(-1)?.content)).toContain(
      "not valid JSON",
    );
  });

  it("repairs an answer without a tool call", async () => {
    const { apertus, requests } = setup(
      textResponse("Le 1er mars."),
      toolResponse(good),
    );
    await expect(apertus.callTool(baseCall)).resolves.toMatchObject({
      value: good,
    });
    expect(requests[1]?.request.messages.slice(-2)).toEqual([
      { role: "assistant", content: "Le 1er mars." },
      {
        role: "user",
        content: expect.stringContaining("did not call the tool record_fact"),
      },
    ]);
  });

  it("repairs a value the caller's check rejects", async () => {
    const { apertus, requests } = setup(
      toolResponse({ factId: "dog", value: "yes" }),
      toolResponse(good),
    );
    const result = await apertus.callTool({
      ...baseCall,
      check: (v) =>
        v.factId === "move_date" ? null : "factId must be move_date.",
    });
    expect(result.value).toEqual(good);
    expect(String(requests[1]?.request.messages.at(-1)?.content)).toContain(
      "factId must be move_date.",
    );
  });

  it("fails with model_output_invalid after one repair retry", async () => {
    const { apertus, requests, logs } = setup(
      toolResponse({ factId: 1 }),
      toolResponse({ factId: 2 }),
    );
    const error = await apertus.callTool(baseCall).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApertusError);
    expect(error).toMatchObject({ code: "model_output_invalid", status: 422 });
    expect(requests).toHaveLength(2);
    expect(logs).toEqual([
      expect.objectContaining({
        outcome: "error",
        code: "model_output_invalid",
        attempts: 2,
      }),
    ]);
  });

  it("passes transport errors through without a repair retry", async () => {
    const { apertus, requests, logs } = setup(
      new ApertusError("apertus_timeout"),
    );
    await expect(apertus.callTool(baseCall)).rejects.toMatchObject({
      code: "apertus_timeout",
      status: 504,
    });
    expect(requests).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      outcome: "error",
      code: "apertus_timeout",
    });
  });

  it("turns unexpected errors into apertus_error", async () => {
    const { apertus } = setup(new TypeError(`boom ${PII}`));
    const error = await apertus.callTool(baseCall).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "apertus_error" });
    expect(String(error)).not.toContain(PII);
  });
});

describe("callTool logging", () => {
  it("logs no prompt content, arguments or model output", async () => {
    const { apertus, logs } = setup(
      toolResponse({ factId: "name", value: 1 }),
      toolResponse({ factId: "name", value: PII }),
    );
    await apertus.callTool(baseCall);
    const failing = setup(textResponse(PII), textResponse(PII));
    await failing.apertus.callTool(baseCall).catch(() => undefined);

    const lines = JSON.stringify([...logs, ...failing.logs]);
    expect(lines).not.toContain("Giulia");
    expect(lines).not.toContain("Morges");
    for (const entry of [...logs, ...failing.logs]) {
      expect(Object.keys(entry).sort()).toEqual(
        expect.arrayContaining([
          "attempts",
          "event",
          "latencyMs",
          "outcome",
          "tool",
        ]),
      );
    }
  });

  it("writes one JSON line per call to the console by default", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { transport } = scripted(
        toolResponse({ factId: "name", value: PII }),
        textResponse(PII),
        textResponse(PII),
      );
      const apertus = createApertus({ transport, model: "m" });
      await apertus.callTool(baseCall);
      await apertus.callTool(baseCall).catch(() => undefined);

      expect(info).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledTimes(1);
      const printed = JSON.stringify([...info.mock.calls, ...warn.mock.calls]);
      expect(printed).not.toContain("Giulia");
      expect(JSON.parse(String(info.mock.calls[0]?.[0]))).toMatchObject({
        event: "apertus.tool_call",
        outcome: "ok",
      });
    } finally {
      info.mockRestore();
      warn.mockRestore();
    }
  });
});
