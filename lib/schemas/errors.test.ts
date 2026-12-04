// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import { ApiErrorSchema } from "./errors";

describe("ApiErrorSchema", () => {
  it("accepts every documented code, including internal_error", () => {
    expect(
      ApiErrorSchema.parse({
        error: { code: "internal_error", message: "Something went wrong." },
      }).error.code,
    ).toBe("internal_error");
  });

  it("rejects unknown codes", () => {
    expect(
      ApiErrorSchema.safeParse({ error: { code: "oops", message: "x" } })
        .success,
    ).toBe(false);
  });
});
