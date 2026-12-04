// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import { plainLabel } from "@/lib/i18n/plain-label";
import {
  formatDay,
  formatFee,
  formatLongDay,
  formatRange,
  formatWhen,
  localToday,
} from "./plan-format";

describe("plan labels", () => {
  it("formats dates like the Figma frames, whatever the time zone", () => {
    expect(plainLabel(formatDay("2027-03-15"))).toBe("15 Mar 2027");
    expect(plainLabel(formatLongDay("2027-03-01"))).toBe(
      "Monday, 1 March 2027",
    );
  });

  it("formats a phase range by month", () => {
    expect(
      plainLabel(formatRange({ from: "2026-12-10", to: "2027-02-23" })),
    ).toBe("Dec – Feb");
    expect(
      plainLabel(formatRange({ from: "2027-03-15", to: "2027-03-16" })),
    ).toBe("Mar");
  });

  it("says when a step is due relative to today", () => {
    expect(formatWhen(0)).toBe("today");
    expect(formatWhen(1)).toBe("tomorrow");
    expect(formatWhen(9)).toBe("in 9 days");
    expect(formatWhen(81)).toBe("in 12 weeks");
  });

  it("gives today's local calendar date as YYYY-MM-DD", () => {
    expect(localToday(new Date(2027, 2, 1, 23, 30))).toBe("2027-03-01");
    expect(localToday(new Date(2026, 11, 4, 0, 5))).toBe("2026-12-04");
  });

  it("formats fees in CHF", () => {
    expect(plainLabel(formatFee({ chf: 35 }))).toBe("CHF 35");
    expect(plainLabel(formatFee({ chf: 1250.5 }))).toBe("CHF 1'250.5");
  });
});
