// Co-authored-by: Claude Code <noreply@anthropic.com>
// Live check against the real Apertus endpoint, skipped unless APERTUS_LIVE=1
// (only the manual live-apertus CI job sets it). Synthetic prompt only: no
// persona data. Prints the outputs so the job log records that the same
// request gave the same answer twice, and that a real response, once
// recorded, replays in mock mode (#32).
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createApertus } from "./call-tool";
import { createReplayTransport, withRecorder } from "./recording";
import { createOpenAiTransport } from "./transport";

const live = process.env.APERTUS_LIVE === "1";

/** Fail with the variable's name, never its value, if the live job lacks one. */
const LiveEnvSchema = z.object({
  APERTUS_BASE_URL: z.url({ error: "APERTUS_BASE_URL missing or not a URL" }),
  APERTUS_API_KEY: z.string({ error: "APERTUS_API_KEY missing" }).min(1),
  APERTUS_MODEL: z.string({ error: "APERTUS_MODEL missing" }).min(1),
});

describe.skipIf(!live)("callTool against live Apertus", () => {
  it("gives the same tool output for the same request twice", async () => {
    const parsed = LiveEnvSchema.safeParse(process.env);
    if (!parsed.success) {
      throw new Error(parsed.error.issues.map((i) => i.message).join("; "));
    }
    const env = parsed.data;
    const dir = await mkdtemp(path.join(tmpdir(), "civich-live-"));
    const apertus = createApertus({
      transport: withRecorder(
        createOpenAiTransport({
          baseUrl: env.APERTUS_BASE_URL,
          apiKey: env.APERTUS_API_KEY,
        }),
        dir,
      ),
      model: env.APERTUS_MODEL,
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

    // On failure, print what the model answered (synthetic data only), so
    // a provider change shows up in the job log instead of a bare
    // model_output_invalid (#159).
    const callOrExplain = async () => {
      try {
        return await apertus.callTool(call);
      } catch (err) {
        for (const file of await readdir(dir)) {
          const { response } = JSON.parse(
            await readFile(path.join(dir, file), "utf8"),
          );
          console.log(JSON.stringify(response?.choices?.[0]?.message));
        }
        throw err;
      }
    };
    const first = await callOrExplain();
    const second = await callOrExplain();
    // Synthetic data only, so printing the outputs is safe. Meta holds the
    // served model, fingerprint, attempts, latency and tokens: no headers.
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

    // The recorded real response replays with no network, under any model id.
    const mock = createApertus({
      transport: createReplayTransport(dir),
      model: "mock",
    });
    const replayed = await mock.callTool(call);
    await rm(dir, { recursive: true, force: true });
    expect(replayed.value).toEqual(second.value);
    expect(replayed.meta.servedModel).toBe(second.meta.servedModel);
  }, 60_000);
});
