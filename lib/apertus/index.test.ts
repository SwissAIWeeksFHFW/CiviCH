// Co-authored-by: Claude Code <noreply@anthropic.com>
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("callTool in mock mode", () => {
  it("makes no network call and names the missing recording's request hash", async () => {
    vi.stubEnv("CIVICH_MOCK", "1");
    // Blank → unset, so the mock model id is "mock" whatever the shell has.
    vi.stubEnv("APERTUS_MODEL", "");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { callTool, MODEL_SETTINGS, requestHash } = await import("./index");
    const tool = { name: "noop", description: "test", schema: z.object({}) };
    const messages = [{ role: "user" as const, content: "hi" }];

    const error = await callTool({ tool, messages }).catch((e: unknown) => e);
    warn.mockRestore();

    expect(error).toMatchObject({ code: "apertus_unavailable", status: 503 });
    // The request callTool sends: "$schema" stripped from the parameters.
    const parameters: Record<string, unknown> = z.toJSONSchema(tool.schema, {
      io: "input",
    });
    delete parameters.$schema;
    const hash = requestHash({
      model: "mock",
      messages,
      tools: [
        {
          type: "function",
          function: { name: "noop", description: "test", parameters },
        },
      ],
      tool_choice: { type: "function", function: { name: "noop" } },
      temperature: MODEL_SETTINGS.temperature,
      seed: MODEL_SETTINGS.seed,
      max_tokens: MODEL_SETTINGS.maxTokens,
    });
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(String(error)).toContain(`No recording for request ${hash}`);
  });
});
