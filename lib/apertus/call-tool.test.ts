// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  createApertus,
  CUT_OFF_REPAIR,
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

  it("asks again without the cut-off output when it hit max_tokens", async () => {
    const cutOff = toolResponse(
      `{"factId": "move_date", "value": "2027-03-01"${" ".repeat(50)}`,
    );
    cutOff.choices[0]!.finish_reason = "length";
    const { apertus, requests } = setup(cutOff, toolResponse(good));
    const result = await apertus.callTool(baseCall);
    expect(result.value).toEqual(good);
    expect(result.meta.attempts).toBe(2);
    const retry = requests[1]!.request.messages;
    expect(retry.at(-1)).toEqual({ role: "user", content: CUT_OFF_REPAIR });
    // The truncated answer is not sent back.
    expect(retry.some((m) => m.role === "assistant")).toBe(false);
  });

  it("still repairs an invalid answer after a cut-off one", async () => {
    const cutOff = toolResponse(`{"factId": "move_date"${" ".repeat(50)}`);
    cutOff.choices[0]!.finish_reason = "length";
    const { apertus, requests } = setup(
      cutOff,
      toolResponse({ factId: 3 }),
      toolResponse(good),
    );
    const result = await apertus.callTool(baseCall);
    expect(result.value).toEqual(good);
    expect(requests).toHaveLength(3);
  });

  it("gives up after a second cut-off answer", async () => {
    const cutOff = () => {
      const r = toolResponse(`{"factId"${" ".repeat(50)}`);
      r.choices[0]!.finish_reason = "length";
      return r;
    };
    const { apertus, requests } = setup(cutOff(), cutOff(), toolResponse(good));
    await expect(apertus.callTool(baseCall)).rejects.toMatchObject({
      code: "model_output_invalid",
    });
    expect(requests).toHaveLength(2);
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
      "not a valid JSON object",
    );
  });

  it("reads arguments in Apertus' native tool-call format (#159)", async () => {
    const native = `<|tools_prefix|>[{"record_fact": ${JSON.stringify(good)}}]`;
    const { apertus, requests } = setup(toolResponse(native));
    await expect(apertus.callTool(baseCall)).resolves.toMatchObject({
      value: good,
      meta: { attempts: 1 },
    });
    expect(requests).toHaveLength(1);
  });

  it("still checks native-format arguments with Zod", async () => {
    const { apertus, requests } = setup(
      toolResponse('<|tools_prefix|>[{"record_fact": {"factId": 1}}]'),
      toolResponse(good),
    );
    await expect(apertus.callTool(baseCall)).resolves.toMatchObject({
      value: good,
      meta: { attempts: 2 },
    });
    expect(String(requests[1]?.request.messages.at(-1)?.content)).not.toContain(
      "not a valid JSON object",
    );
  });

  it("accepts the call written in the message text (#159)", async () => {
    const { apertus, requests } = setup(
      textResponse('record_fact(factId="move_date", value="2027-03-01")'),
    );
    await expect(apertus.callTool(baseCall)).resolves.toMatchObject({
      value: good,
      meta: { attempts: 1 },
    });
    expect(requests).toHaveLength(1);
  });

  it("repairs a written call whose arguments fail the schema", async () => {
    const { apertus, requests } = setup(
      textResponse('record_fact(factId="move_date")'),
      toolResponse(good),
    );
    await expect(apertus.callTool(baseCall)).resolves.toMatchObject({
      value: good,
    });
    expect(requests[1]?.request.messages.slice(-2)).toEqual([
      { role: "assistant", content: 'record_fact(factId="move_date")' },
      {
        role: "user",
        content: expect.stringContaining(
          "arguments for record_fact are invalid",
        ),
      },
    ]);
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

/** A response with several tool calls, each `[id, name, args]`. */
function callsResponse(...calls: [string, string, unknown][]): ChatResponse {
  return {
    model: "swiss-ai/apertus-v1.5-70b",
    choices: [
      {
        finish_reason: "tool_calls",
        message: {
          content: null,
          tool_calls: calls.map(([id, name, args]) => ({
            id,
            type: "function",
            function: { name, arguments: JSON.stringify(args) },
          })),
        },
      },
    ],
  };
}

describe("callTool edge cases", () => {
  it("lets an exception from check propagate unchanged", async () => {
    const { apertus, logs } = setup(toolResponse(good));
    const bug = new RangeError("bug in check");
    const error = await apertus
      .callTool({
        ...baseCall,
        check: () => {
          throw bug;
        },
      })
      .catch((e: unknown) => e);

    expect(error).toBe(bug);
    expect(logs).toEqual([expect.objectContaining({ outcome: "error" })]);
    expect(logs[0]).not.toHaveProperty("code");
  });

  it("repairs a call to the wrong tool, answering every call it made", async () => {
    const { apertus, requests } = setup(
      callsResponse(
        ["call_a", "classify_request", {}],
        ["call_b", "other", {}],
      ),
      toolResponse(good),
    );
    await expect(apertus.callTool(baseCall)).resolves.toMatchObject({
      value: good,
    });

    const repair = requests[1]?.request.messages.slice(2) ?? [];
    expect(repair).toEqual([
      expect.objectContaining({
        role: "assistant",
        tool_calls: [
          expect.objectContaining({ id: "call_a" }),
          expect.objectContaining({ id: "call_b" }),
        ],
      }),
      {
        role: "tool",
        tool_call_id: "call_a",
        content: expect.stringContaining(
          "You called classify_request, which is not available. Call record_fact instead.",
        ),
      },
      expect.objectContaining({ role: "tool", tool_call_id: "call_b" }),
    ]);
  });

  it("takes the first of several matching calls and logs how many it ignored", async () => {
    const { apertus, logs } = setup(
      callsResponse(
        ["call_1", "record_fact", good],
        ["call_2", "record_fact", { factId: "dog", value: "yes" }],
        ["call_3", "record_fact", { factId: "car", value: "yes" }],
      ),
    );
    await expect(apertus.callTool(baseCall)).resolves.toMatchObject({
      value: good,
    });
    expect(logs[0]).toMatchObject({ outcome: "ok", extraToolCalls: 2 });
  });

  it("sends no empty assistant turn when the model said nothing", async () => {
    const { apertus, requests } = setup(
      {
        model: "m",
        choices: [{ finish_reason: "stop", message: { content: null } }],
      },
      toolResponse(good),
    );
    await apertus.callTool(baseCall);
    expect(requests[1]?.request.messages.slice(2)).toEqual([
      {
        role: "user",
        content: expect.stringContaining("did not call the tool record_fact"),
      },
    ]);
  });
});

describe("callTool deadline and cancellation", () => {
  /** A clock the stub transport moves forward by `costMs` per request. */
  function timed(costMs: number, ...responses: ChatResponse[]) {
    let clock = 0;
    const requests: { timeoutMs: number }[] = [];
    const logs: ApertusLogEntry[] = [];
    const apertus = createApertus({
      model: "m",
      now: () => clock,
      log: (entry) => logs.push(entry),
      transport: async (_request, { timeoutMs }) => {
        requests.push({ timeoutMs });
        clock += costMs;
        const next = responses.shift();
        if (!next) throw new Error("unexpected extra call");
        return next;
      },
    });
    return { apertus, requests, logs };
  }

  it("gives the repair attempt only what is left of the 30 s deadline", async () => {
    const { apertus, requests } = timed(
      18_000,
      toolResponse({ factId: 1 }),
      toolResponse(good),
    );
    await apertus.callTool(baseCall);
    expect(requests.map((r) => r.timeoutMs)).toEqual([20_000, 12_000]);
  });

  it("fails with apertus_timeout instead of repairing once the deadline has passed", async () => {
    const { apertus, requests, logs } = timed(
      31_000,
      toolResponse({ factId: 1 }),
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

  it("makes no request when the signal is already aborted", async () => {
    const { apertus, requests, logs } = setup(toolResponse(good));
    const controller = new AbortController();
    controller.abort();
    await expect(
      apertus.callTool({ ...baseCall, signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(requests).toHaveLength(0);
    expect(logs[0]).toMatchObject({ outcome: "aborted", attempts: 0 });
  });

  it("stops without a repair attempt when aborted during a request", async () => {
    const controller = new AbortController();
    const requests: unknown[] = [];
    const logs: ApertusLogEntry[] = [];
    const apertus = createApertus({
      model: "m",
      log: (entry) => logs.push(entry),
      transport: async (_request, { signal }) => {
        requests.push(signal);
        controller.abort();
        throw new Error("request aborted");
      },
    });
    await expect(
      apertus.callTool({ ...baseCall, signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(requests).toEqual([controller.signal]);
    expect(logs[0]).toMatchObject({ outcome: "aborted", attempts: 1 });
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
