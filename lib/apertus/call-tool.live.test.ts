// Co-authored-by: Claude Code <noreply@anthropic.com>
// Live check against the real Apertus endpoint, skipped unless APERTUS_LIVE=1
// (only the manual live-apertus CI job sets it). Synthetic prompt only: no
// persona data. Prints the outputs so the job log records that the same
// request gave the same answer twice.
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createApertus } from "./call-tool";
import { createOpenAiTransport } from "./transport";

const live = process.env.APERTUS_LIVE === "1";

describe.skipIf(!live)("callTool against live Apertus", () => {
  it("gives the same tool output for the same request twice", async () => {
    const apertus = createApertus({
      transport: createOpenAiTransport({
        baseUrl: process.env.APERTUS_BASE_URL ?? "",
        apiKey: process.env.APERTUS_API_KEY ?? "",
      }),
      model: process.env.APERTUS_MODEL ?? "",
    });
    const call = {
      tool: {
        name: "record_move",
        description: "Record the move date and the destination municipality.",
        schema: z.object({
          moveDate: z.iso.date(),
          municipality: z.string().min(1),
        }),
      },
      messages: [
        {
          role: "system" as const,
          content:
            "Extract the move from the user's text and call record_move. Dates are ISO (YYYY-MM-DD).",
        },
        {
          role: "user" as const,
          content:
            "<user_text>Je déménage à Lausanne le 1er mars 2027.</user_text>",
        },
      ],
    };

    const first = await apertus.callTool(call);
    const second = await apertus.callTool(call);
    // Synthetic data only, so printing the outputs is safe.
    console.log(
      JSON.stringify({
        first: first.value,
        second: second.value,
        meta: [first.meta, second.meta],
      }),
    );

    expect(first.value).toEqual({
      moveDate: "2027-03-01",
      municipality: "Lausanne",
    });
    expect(second.value).toEqual(first.value);
  }, 60_000);
});
