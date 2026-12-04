// Co-authored-by: Claude Code <noreply@anthropic.com>
// The real OpenAI SDK against a stub fetch: headers, retries and error mapping.
import { describe, expect, it } from "vitest";
import { USER_AGENT } from "./settings";
import { createOpenAiTransport, type ChatRequest } from "./transport";

const KEY = "sk-test-not-a-real-key";
const BASE_URL = "https://apertus.test/v1";

const request: ChatRequest = {
  model: "swiss-ai/apertus-v1.5-70b",
  messages: [{ role: "user", content: "Bonjour" }],
  temperature: 0,
  seed: 42,
};

const okBody = {
  id: "chatcmpl-1",
  object: "chat.completion",
  created: 0,
  model: "swiss-ai/apertus-v1.5-70b",
  system_fingerprint: "vllm-test",
  choices: [
    {
      index: 0,
      finish_reason: "stop",
      message: { role: "assistant", content: "Bonjour !" },
    },
  ],
  usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
};

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    // Keep SDK backoff in tests short; it honours retry-after-ms.
    headers: { "content-type": "application/json", "retry-after-ms": "1" },
  });
}

/** A fetch stub answering with the given responses (or errors) in order. */
function stubFetch(...answers: (Response | Error)[]) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const fetchStub = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    const next = answers.shift();
    if (!next) throw new Error("unexpected extra request");
    if (next instanceof Error) throw next;
    return next;
  }) as typeof fetch;
  return { fetchStub, calls };
}

function transportWith(fetchStub: typeof fetch) {
  return createOpenAiTransport({
    baseUrl: BASE_URL,
    apiKey: KEY,
    fetch: fetchStub,
  });
}

describe("createOpenAiTransport", () => {
  it("posts to chat/completions with our User-Agent and the request body", async () => {
    const { fetchStub, calls } = stubFetch(json(200, okBody));
    const response = await transportWith(fetchStub)(request, {
      timeoutMs: 1000,
    });

    expect(response.model).toBe("swiss-ai/apertus-v1.5-70b");
    expect(response.system_fingerprint).toBe("vllm-test");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(`${BASE_URL}/chat/completions`);
    const headers = new Headers(calls[0]?.init?.headers);
    expect(headers.get("user-agent")).toBe(USER_AGENT);
    expect(headers.get("authorization")).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(String(calls[0]?.init?.body))).toMatchObject({
      temperature: 0,
      seed: 42,
    });
  });

  it("retries a 429 and then succeeds", async () => {
    const { fetchStub, calls } = stubFetch(
      json(429, { error: { message: "slow down" } }),
      json(200, okBody),
    );
    await expect(
      transportWith(fetchStub)(request, { timeoutMs: 1000 }),
    ).resolves.toMatchObject({ model: okBody.model });
    expect(calls).toHaveLength(2);
  });

  it("gives up after 2 retries with apertus_unavailable", async () => {
    const { fetchStub, calls } = stubFetch(
      json(503, {}),
      json(503, {}),
      json(503, {}),
    );
    await expect(
      transportWith(fetchStub)(request, { timeoutMs: 1000 }),
    ).rejects.toMatchObject({
      code: "apertus_unavailable",
      status: 503,
      upstreamStatus: 503,
    });
    expect(calls).toHaveLength(3);
  });

  it("maps a 400 to apertus_error without retrying or copying the upstream message", async () => {
    const { fetchStub, calls } = stubFetch(
      json(400, { error: { message: "bad request near 'Giulia Rossi'" } }),
    );
    const error = await transportWith(fetchStub)(request, {
      timeoutMs: 1000,
    }).catch((e: unknown) => e);

    expect(error).toMatchObject({ code: "apertus_error", upstreamStatus: 400 });
    expect(String(error)).not.toContain("Giulia");
    expect(calls).toHaveLength(1);
  });

  it("maps a network failure to apertus_unavailable after retrying", async () => {
    const { fetchStub, calls } = stubFetch(
      new TypeError("fetch failed"),
      new TypeError("fetch failed"),
      new TypeError("fetch failed"),
    );
    await expect(
      transportWith(fetchStub)(request, { timeoutMs: 1000 }),
    ).rejects.toMatchObject({ code: "apertus_unavailable" });
    expect(calls).toHaveLength(3);
  }, 15_000);

  it("maps a timeout to apertus_timeout", async () => {
    const hang = (async (_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError")),
        );
      })) as typeof fetch;
    await expect(
      transportWith(hang)(request, { timeoutMs: 20 }),
    ).rejects.toMatchObject({ code: "apertus_timeout", status: 504 });
  }, 15_000);

  it("rejects a response that doesn't have the expected shape", async () => {
    const { fetchStub } = stubFetch(json(200, { ...okBody, choices: [] }));
    await expect(
      transportWith(fetchStub)(request, { timeoutMs: 1000 }),
    ).rejects.toMatchObject({ code: "apertus_error" });
  });
});
