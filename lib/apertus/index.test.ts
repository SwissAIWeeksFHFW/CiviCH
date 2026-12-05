// Co-authored-by: Claude Code <noreply@anthropic.com>
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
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

  it("answers from a recording in fixtures/apertus/ with no network", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "civich-root-"));
    try {
      vi.stubEnv("CIVICH_MOCK", "1");
      vi.stubEnv("APERTUS_MODEL", "");
      vi.spyOn(process, "cwd").mockReturnValue(root);
      vi.spyOn(console, "info").mockImplementation(() => {});
      const fetchSpy = vi.spyOn(globalThis, "fetch");
      const { callTool, RECORDINGS_DIR } = await import("./index");
      const { withRecorder } = await import("./recording");
      const dir = path.join(root, RECORDINGS_DIR);
      await mkdir(dir, { recursive: true });

      const tool = {
        name: "record_move",
        description: "Record the move date.",
        schema: z.object({ moveDate: z.iso.date() }),
      };
      const messages = [
        { role: "user" as const, content: "Le 1er mars 2027." },
      ];
      // Record what callTool would send, as a live session with
      // CIVICH_RECORD=1 would, then replay it through the real entry point.
      const record = withRecorder(async (request) => {
        expect(request.model).toBe("mock");
        return {
          model: "swiss-ai/apertus-v1.5-70b",
          choices: [
            {
              message: {
                tool_calls: [
                  {
                    id: "c1",
                    function: {
                      name: "record_move",
                      arguments: '{"moveDate":"2027-03-01"}',
                    },
                  },
                ],
              },
            },
          ],
        };
      }, dir);
      const { createApertus } = await import("./call-tool");
      await createApertus({
        transport: record,
        model: "mock",
        log: () => {},
      }).callTool({ tool, messages });

      const result = await callTool({ tool, messages });
      expect(result.value).toEqual({ moveDate: "2027-03-01" });
      expect(result.meta.servedModel).toBe("swiss-ai/apertus-v1.5-70b");
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
