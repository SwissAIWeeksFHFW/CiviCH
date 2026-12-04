// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import { plainLabel } from "./plain-label";

describe("plainLabel", () => {
  it("treats every ICU grouping mark and space as its plain form", () => {
    expect(plainLabel("CHF 1’250.5")).toBe("CHF 1'250.5");
    expect(plainLabel("CHF 1'250.5")).toBe("CHF 1'250.5");
    expect(plainLabel("1 March 2027")).toBe("1 March 2027");
  });
});
