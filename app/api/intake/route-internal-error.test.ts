// Co-authored-by: Claude Code <noreply@anthropic.com>
import { expect, it, vi } from "vitest";

vi.stubEnv("CIVICH_MOCK", "1");
vi.mock("@/lib/intake/handle-intake", async (original) => ({
  ...(await original<typeof import("@/lib/intake/handle-intake")>()),
  handleIntake: () => {
    throw new Error("details about Giulia that must not leak");
  },
}));

it("answers unexpected failures with a typed 500 and logs no details", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const { POST } = await import("./route");
  const res = await POST(
    new Request("http://localhost/api/intake", {
      method: "POST",
      body: JSON.stringify({ text: "hi", facts: [] }),
    }),
  );
  expect(res.status).toBe(500);
  const body = await res.text();
  expect(JSON.parse(body).error.code).toBe("internal_error");
  expect(body).not.toContain("Giulia");
  expect(JSON.stringify(log.mock.calls)).not.toContain("Giulia");
});
