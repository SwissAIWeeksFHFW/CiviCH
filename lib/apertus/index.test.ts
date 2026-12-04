// Co-authored-by: Claude Code <noreply@anthropic.com>
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("callTool in mock mode", () => {
  it("makes no network call and fails with apertus_unavailable until #32 adds recordings", async () => {
    vi.stubEnv("CIVICH_MOCK", "1");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { callTool } = await import("./index");

    await expect(
      callTool({
        tool: { name: "noop", description: "test", schema: z.object({}) },
        messages: [{ role: "user", content: "hi" }],
      }),
    ).rejects.toMatchObject({ code: "apertus_unavailable", status: 503 });
    warn.mockRestore();
  });
});
