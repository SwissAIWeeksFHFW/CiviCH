// Co-authored-by: Claude Code <noreply@anthropic.com>
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { createApertus } from "./call-tool";
import {
  createReplayTransport,
  RecordingSchema,
  withRecorder,
} from "./recording";
import { requestHash } from "./request-hash";
import type { ChatRequest, ChatResponse, ChatTransport } from "./transport";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "civich-recordings-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const request: ChatRequest = {
  model: "swiss-ai/apertus-v1.5-70b",
  messages: [{ role: "user", content: "Je déménage à Lausanne." }],
  temperature: 0,
  seed: 42,
};

const response: ChatResponse = {
  model: "swiss-ai/apertus-v1.5-70b",
  system_fingerprint: "vllm-test",
  choices: [{ finish_reason: "stop", message: { content: "D'accord." } }],
  usage: { prompt_tokens: 10, completion_tokens: 3 },
};

/** A live-transport stand-in that counts its calls. */
function liveStub(answer: ChatResponse | Error = response) {
  const calls: ChatRequest[] = [];
  const transport: ChatTransport = async (req) => {
    calls.push(req);
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { transport, calls };
}

const opts = { timeoutMs: 1000 };

describe("requestHash", () => {
  it("ignores the model id, so live recordings replay under any APERTUS_MODEL", () => {
    expect(requestHash({ ...request, model: "mock" })).toBe(
      requestHash(request),
    );
  });

  it("changes with anything else in the request", () => {
    expect(requestHash({ ...request, seed: 7 })).not.toBe(requestHash(request));
    expect(
      requestHash({
        ...request,
        messages: [{ role: "user", content: "Je déménage à Morges." }],
      }),
    ).not.toBe(requestHash(request));
  });
});

describe("withRecorder", () => {
  it("writes the request and response to <hash>.json and passes the response on", async () => {
    const { transport } = liveStub();
    const recorder = withRecorder(transport, dir, () => "2026-12-04");

    await expect(recorder(request, opts)).resolves.toEqual(response);

    const hash = requestHash(request);
    expect(await readdir(dir)).toEqual([`${hash}.json`]);
    const saved = RecordingSchema.parse(
      JSON.parse(await readFile(path.join(dir, `${hash}.json`), "utf8")),
    );
    expect(saved).toEqual({
      requestHash: hash,
      recorded: "2026-12-04",
      request,
      response,
    });
  });

  it("records nothing when the live call fails", async () => {
    const { transport } = liveStub(new Error("upstream down"));
    await expect(withRecorder(transport, dir)(request, opts)).rejects.toThrow();
    expect(await readdir(dir)).toEqual([]);
  });
});

describe("recording a request with an uploaded image", () => {
  // Stand-in document: the bytes must never reach the recording.
  const imageBase64 = Buffer.from("PERMIT-B Giulia Rossi 1990-05-12").toString(
    "base64",
  );
  const imageRequest: ChatRequest = {
    model: "swiss-ai/apertus-v1.5-70b",
    messages: [
      { role: "system", content: "Extract the permit fields." },
      {
        role: "user",
        content: [
          { type: "text", text: "Here is my permit." },
          {
            type: "image_url",
            image_url: { url: `data:image/jpeg;base64,${imageBase64}` },
          },
        ],
      },
    ],
    temperature: 0,
  };

  it("stores the image as its sha256 only, never its bytes", async () => {
    const { transport } = liveStub();
    await withRecorder(transport, dir)(imageRequest, opts);

    const [file] = await readdir(dir);
    const text = await readFile(path.join(dir, String(file)), "utf8");
    expect(text).not.toContain(imageBase64);
    expect(text).not.toContain("data:image");
    expect(text).not.toContain("Giulia");

    const saved = RecordingSchema.parse(JSON.parse(text));
    expect(saved.request.messages[1]).toEqual({
      role: "user",
      content: [
        { type: "text", text: "Here is my permit." },
        { type: "image_url", sha256: expect.stringMatching(/^[0-9a-f]{64}$/) },
      ],
    });
    // The stored, redacted request hashes like the real one.
    expect(requestHash(saved.request)).toBe(requestHash(imageRequest));
    expect(file).toBe(`${requestHash(imageRequest)}.json`);
  });

  it("replays for the same image and not for a different one", async () => {
    const { transport } = liveStub();
    await withRecorder(transport, dir)(imageRequest, opts);
    const replay = createReplayTransport(dir);

    await expect(replay(imageRequest, opts)).resolves.toEqual(response);

    const otherImage = structuredClone(imageRequest);
    const parts = otherImage.messages[1]?.content;
    if (!Array.isArray(parts)) throw new Error("fixture shape");
    parts[1] = {
      type: "image_url",
      image_url: { url: "data:image/jpeg;base64,b3RoZXI=" },
    };
    await expect(replay(otherImage, opts)).rejects.toMatchObject({
      code: "apertus_unavailable",
    });
  });
});

describe("createReplayTransport", () => {
  it("answers a recorded request without calling anything else", async () => {
    const { transport, calls } = liveStub();
    await withRecorder(transport, dir)(request, opts);

    const replay = createReplayTransport(dir);
    await expect(replay({ ...request, model: "mock" }, opts)).resolves.toEqual(
      response,
    );
    expect(calls).toHaveLength(1); // only the recording call
  });

  it("fails with apertus_unavailable naming the hash of an unknown request", async () => {
    const error = await createReplayTransport(dir)(request, opts).catch(
      (e: unknown) => e,
    );
    expect(error).toMatchObject({ code: "apertus_unavailable", status: 503 });
    expect(String(error)).toContain(
      `No recording for request ${requestHash(request)}`,
    );
    expect(String(error)).not.toContain("Lausanne");
  });

  it("rejects a recording that is corrupt or filed under the wrong hash", async () => {
    const hash = requestHash(request);
    const file = path.join(dir, `${hash}.json`);
    const replay = createReplayTransport(dir);

    await writeFile(file, "{ not json", "utf8");
    await expect(replay(request, opts)).rejects.toMatchObject({
      code: "apertus_error",
    });

    await writeFile(
      file,
      JSON.stringify({
        requestHash: "0".repeat(64),
        recorded: "2026-12-04",
        request,
        response,
      }),
      "utf8",
    );
    await expect(replay(request, opts)).rejects.toMatchObject({
      code: "apertus_error",
    });
  });

  it("honours an aborted signal", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      createReplayTransport(dir)(request, {
        ...opts,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("record, then replay through callTool", () => {
  it("gives the same tool result in mock mode as the recorded live call", async () => {
    const toolResponse: ChatResponse = {
      model: "swiss-ai/apertus-v1.5-70b",
      system_fingerprint: "vllm-test",
      choices: [
        {
          finish_reason: "tool_calls",
          message: {
            content: null,
            tool_calls: [
              {
                id: "call_1",
                type: "function",
                function: {
                  name: "record_move",
                  arguments: '{"moveDate":"2027-03-01"}',
                },
              },
            ],
          },
        },
      ],
      usage: { prompt_tokens: 50, completion_tokens: 8 },
    };
    const call = {
      tool: {
        name: "record_move",
        description: "Record the move date.",
        schema: z.object({ moveDate: z.iso.date() }),
      },
      messages: [
        { role: "user" as const, content: "Je déménage le 1er mars 2027." },
      ],
    };
    const quiet = () => {};

    const { transport, calls } = liveStub(toolResponse);
    const recording = createApertus({
      transport: withRecorder(transport, dir),
      model: "swiss-ai/apertus-v1.5-70b",
      log: quiet,
    });
    const live = await recording.callTool(call);

    const mock = createApertus({
      transport: createReplayTransport(dir),
      model: "mock",
      log: quiet,
    });
    const replayed = await mock.callTool(call);

    expect(replayed.value).toEqual({ moveDate: "2027-03-01" });
    expect(replayed.value).toEqual(live.value);
    expect(replayed.meta.servedModel).toBe("swiss-ai/apertus-v1.5-70b");
    expect(calls).toHaveLength(1);
  });
});
