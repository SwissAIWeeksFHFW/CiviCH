// Co-authored-by: Claude Code <noreply@anthropic.com>
// Recorded Apertus responses (ARCHITECTURE.md section 7, mock mode).
//
// - `createReplayTransport` serves fixtures/apertus/<requestHash>.json with no
//   network; an unknown request fails with `apertus_unavailable` naming its
//   hash. Used when CIVICH_MOCK=1.
// - `withRecorder` wraps the live transport and writes each answered request
//   to that folder. Dev only (CIVICH_RECORD=1, refused in production) and
//   only with synthetic personas such as Giulia: a recording holds the whole
//   text prompt, so it must never contain real personal data. Images and
//   other non-text parts are stored as their sha256 only, never their bytes.
//
// Both keep the ChatTransport contract, so callTool's deadline, abort signal
// and repair retry behave the same in mock mode.
import "server-only";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { ApertusError } from "./errors";
import { redactRequest, requestHash } from "./request-hash";
import {
  ChatResponseSchema,
  type ChatRequest,
  type ChatTransport,
} from "./transport";

/** Where recordings live, relative to the project root. */
export const RECORDINGS_DIR = path.join("fixtures", "apertus");

export const RecordingSchema = z.object({
  /** Equals the file name; checked by the fixture test. */
  requestHash: z.string().regex(/^[0-9a-f]{64}$/),
  /** Day of recording (YYYY-MM-DD), for humans. */
  recorded: z.iso.date(),
  /**
   * The chat request with images and other non-text parts replaced by their
   * sha256, so the hash can be re-checked and the fixture read.
   */
  request: z.looseObject({
    model: z.string(),
    messages: z.array(z.unknown()),
  }),
  /** The parsed response as callTool saw it (no headers). */
  response: ChatResponseSchema,
});
export type Recording = z.infer<typeof RecordingSchema>;

const recordingFile = (dir: string, hash: string) =>
  path.join(dir, `${hash}.json`);

/** Mock-mode transport: answers from recordings only, never the network. */
export function createReplayTransport(dir: string): ChatTransport {
  return async (request, { signal }) => {
    signal?.throwIfAborted();
    const hash = requestHash(request);
    let text: string;
    try {
      text = await readFile(recordingFile(dir, hash), "utf8");
    } catch {
      throw new ApertusError("apertus_unavailable", {
        detail: `No recording for request ${hash} (mock mode).`,
      });
    }
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
    const parsed = RecordingSchema.safeParse(json);
    if (!parsed.success || parsed.data.requestHash !== hash) {
      throw new ApertusError("apertus_error", {
        detail: `Recording ${hash} is invalid.`,
      });
    }
    signal?.throwIfAborted();
    return parsed.data.response;
  };
}

/** The recording written for one answered request; stable key order for diffs. */
export function toRecording(
  request: ChatRequest,
  response: Recording["response"],
  recorded: string,
): Recording {
  return {
    requestHash: requestHash(request),
    recorded,
    request: redactRequest(request),
    response,
  };
}

/**
 * Wrap a live transport so every answered request is written to `dir`.
 * Failed requests are not recorded. A write failure fails the call: a
 * recording session that silently misses fixtures is worse than an error.
 */
export function withRecorder(
  inner: ChatTransport,
  dir: string,
  today: () => string = () => new Date().toISOString().slice(0, 10),
): ChatTransport {
  return async (request, options) => {
    const response = await inner(request, options);
    const recording = toRecording(request, response, today());
    await mkdir(dir, { recursive: true });
    await writeFile(
      recordingFile(dir, recording.requestHash),
      JSON.stringify(recording, null, 2) + "\n",
      "utf8",
    );
    return response;
  };
}
