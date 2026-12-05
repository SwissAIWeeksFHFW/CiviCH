// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import {
  latencyNote,
  latencyVerdict,
  type LatencyStats,
} from "./probe-apertus";

const stats = (samples: number[], timeouts = 0, errors = 0): LatencyStats => ({
  samples,
  timeouts,
  errors,
});

const fast = Array.from({ length: 11 }, () => 800);

describe("latencyVerdict (probe row 9)", () => {
  it("is within budget when every category has samples under its limit", () => {
    expect(
      latencyVerdict([
        { stats: stats(fast), limitMs: 20_000 },
        { stats: stats([30_000]), limitMs: 60_000 },
      ]),
    ).toBe("within budget");
  });

  it("is over budget when a p95 reaches the limit", () => {
    expect(
      latencyVerdict([{ stats: stats([...fast, 25_000]), limitMs: 20_000 }]),
    ).toBe("over budget");
  });

  it("is over budget when a call timed out, even if the others were fast", () => {
    expect(
      latencyVerdict([
        { stats: stats(fast, 1), limitMs: 20_000 },
        { stats: stats([1_000]), limitMs: 60_000 },
      ]),
    ).toBe("over budget");
  });

  it("is incomplete when a call failed without timing out", () => {
    expect(
      latencyVerdict([{ stats: stats(fast, 0, 1), limitMs: 20_000 }]),
    ).toBe("incomplete");
  });

  it("is incomplete when a category has no samples", () => {
    expect(
      latencyVerdict([
        { stats: stats(fast), limitMs: 20_000 },
        { stats: stats([]), limitMs: 60_000 },
      ]),
    ).toBe("incomplete");
  });

  it("lets a timeout win over another category's missing data", () => {
    expect(
      latencyVerdict([
        { stats: stats(fast, 1), limitMs: 20_000 },
        { stats: stats([]), limitMs: 60_000 },
      ]),
    ).toBe("over budget");
  });
});

describe("latencyNote", () => {
  it("shows ok and failure counts with the p95", () => {
    expect(latencyNote("text", stats(fast, 1))).toBe(
      "text 11 ok / 1 timeout, p95 800 ms",
    );
    expect(latencyNote("tool", stats([500], 0, 2))).toBe(
      "tool 1 ok / 2 error, p95 500 ms",
    );
  });

  it("says no data when nothing succeeded", () => {
    expect(latencyNote("image-1024", stats([], 1))).toBe(
      "image-1024 0 ok / 1 timeout, p95 no data",
    );
  });
});
