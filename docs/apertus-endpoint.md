<!-- Co-authored-by: Claude Code <noreply@anthropic.com> -->

# Apertus endpoint: capabilities, provider and trust claims

What the hosted Apertus 1.5 endpoint can do, measured with `scripts/probe-apertus.ts`, and what we may and may not claim about where data goes. Closes the open questions on provider and endpoint capabilities in [`ARCHITECTURE.md`](../ARCHITECTURE.md) §14.

**Measured:** 2026-12-04, 19:51 CET, 43 calls, CI run [47402032855](https://github.com/SwissAIWeeksFHFW/CiviCH/actions/runs/47402032855) (manual `live-apertus` job). **Provider pages fetched:** 2026-12-04.

## Summary

| | |
|---|---|
| Provider | [Public AI](https://platform.publicai.co/) Inference Utility (US-based nonprofit) |
| Base URL | `https://api.publicai.co/v1` (OpenAI-compatible) |
| Model ID | `swiss-ai/apertus-v1.5-70b` (pinned; listed by `GET /models`, context length 262144) |
| Served revision | not published; responses carry `system_fingerprint` (vLLM build + tensor-parallel config) |
| Text, images, tools, JSON | all work (details below) |
| Determinism at temperature 0 | 5/5 identical text and tool outputs |
| `seed` | accepted, no observable effect |
| Thinking mode | off by default; no separate thinking model listed |
| Latency | p95 ≈ 1.2 s text, 0.8 s tool call, TTFT ≈ 0.3 s |
| Location | **not stated** ("inference partners worldwide") |
| Retention | technical logs ≤ 90 days, backups 90 days, possible sharing with researchers, no DPA |
| 🇨🇭 badge | **OFF**; the provider disclaimer below is shown instead |

## Configuration

| Var | Value |
|---|---|
| `APERTUS_BASE_URL` | `https://api.publicai.co/v1` |
| `APERTUS_MODEL` | `swiss-ai/apertus-v1.5-70b` |
| `APERTUS_API_KEY` | from the password manager (locally) or the `APERTUS_KEY` repo secret (CI) |
| `CIVICH_PROVIDER_NAME` | `Public AI` |
| `CIVICH_PROVIDER_LOCATION` | `not-verified` |
| `CIVICH_PROVIDER_RETENTION` | `logs-90d` |
| `CIVICH_PROVIDER_LOCATION_VERIFIED` | `false` |

Every request must send a `User-Agent` header: "All API requests require: … User-Agent Header: Specify a User-Agent to prevent bot spamming" ([platform.publicai.co](https://platform.publicai.co/)). The client uses `CiviCH/<version>`.

## Capabilities

Each probe uses synthetic prompts only (a solid red generated image, a made-up move date); no persona or personal data. "Consequence" is what the client (#31) and pipeline do with the result.

### 1. Model list

`GET /models` returns 14 models, including `swiss-ai/apertus-v1.5-70b`, `swiss-ai/apertus-v1.5-8b` and the older `swiss-ai/apertus-70b-instruct` / `-8b-instruct`. Metadata: `context_length=262144`.
**Consequence:** pin `swiss-ai/apertus-v1.5-70b`; the 8B and v1 models are not used.

### 2. Text (French)

200, `finish_reason=stop`, 1190 ms, correct French answer. `response.model` echoes the pinned ID.
**Consequence:** none; French prompts and output work.

### 3. Image input

PNG 64 px, PNG 1024 px, JPEG and WebP data URLs all accepted; the model named the colour correctly each time. A 1024×1024 image costs **4243 prompt tokens** (355 at 64 px).
**Consequence:** keep the ≤ 1024 px resize; no format conversion needed. The extract call (#33) can send images directly.

### 4. Tool calling

`tool_choice` forced to one function, `"required"`, `"auto"` and forced with two tools defined: all returned `finish_reason=tool_calls` with arguments that parse as JSON and match the schema.
**Consequence:** force `tool_choice` to the one tool per call, as planned; still Zod-parse the arguments with one repair retry (non-negotiable boundary rule).

**Update 2026-12-05 (#159):** the provider no longer parses Apertus' tool calls. Forced to one function, the `arguments` string holds the model's native tool-call text, e.g. `<|tools_prefix|>[{"record_fact": {…}}]`, sometimes after a sentence of prose. `"required"` is ignored (no tool call). `"auto"` passed the probe but in `call-tool.live.test.ts` returned the call as plain text in `content` (`record_move(moveDate="2027-03-01", …)`).
Later runs the same day returned the same forced call as call syntax (`record_move(moveDate="2027-03-01", municipality="Lausanne")`) and as JSON in a Markdown code fence, in the tool call or in the message `content`.
**Consequence:** keep forcing the tool. `readToolArguments` (`lib/apertus/tool-arguments.ts`) unwraps plain JSON, the native form (exactly one call, to the requested tool), a fenced JSON object and call syntax with JSON values, from the arguments or from the message text. It never fixes values: the tool's Zod schema and the caller's check decide, and anything else gets the repair retry. If the provider fixes its parser, plain JSON arguments keep working unchanged.

### 5. JSON output

`response_format: json_object` and `json_schema` (strict) both returned valid JSON (2026-12-04; on 2026-12-05 `json_object` was rejected with HTTP 400 and `json_schema` returned invalid JSON, see #159). The *content* was wrong (it named a federal office for a Lausanne question), which is exactly why the engine and packs decide facts, not the model.
**Consequence:** tool calls stay the primary structured-output path; `json_schema` is a fallback.

### 6. Determinism

Temperature 0, 5 sequential runs: text 1/5 distinct hash, tool call 1/5 distinct hash.
**Consequence:** the run-record claim stays "**identical plan structure; card text may vary slightly**". Structure comes from code; one short window is not proof that text never drifts (batching, provider routing or a redeploy can change it).

### 7. `seed`

Accepted (no error); seed 42 ×5 and seed 7 all gave the same output as without a seed. At temperature 0 that is expected, so the effect of `seed` cannot be shown.
**Consequence:** send `seed` and record it in the run record; don't claim it adds reproducibility.

### 8. Thinking mode

No `reasoning_content` or reasoning prefix in normal responses; `chat_template_kwargs.enable_thinking=false` is accepted; no `-thinking` model in `/models`.
**Consequence:** matches ARCHITECTURE §7 "Not used: thinking mode". The optional audit-panel reasoning is not available on this host.

### 9. Latency

| Call | n | p50 | p95 |
|---|---|---|---|
| text | 13 | 301 ms | 1190 ms |
| tool call | 9 | 296 ms | 767 ms |
| image 64 px | 3 | 786 ms | 969 ms |
| image 1024 px | 1 | 320 ms | 320 ms |

Streaming time to first token: 301 ms (text), 290 ms (tool call). Budgets (text/tool p95 < 20 s, 1024 px image < 60 s) are met by a wide margin. Single run on a quiet evening; expect more under load.
**Consequence:** a 20 s client timeout per call with one retry is plenty; streaming card text is worth it for perceived speed.

### 10. Long context

A ~24k-token prompt (22527 prompt tokens) answered in 499 ms.
**Consequence:** a whole pack plus source excerpts fits in one explain call if needed.

### 11. Rate limits

10 concurrent calls: all 200, slowest 1277 ms. No `x-ratelimit-*` or `retry-after` headers are returned. Limits "depend on your plan tier" ([platform.publicai.co](https://platform.publicai.co/)).
**Consequence:** the client cannot read remaining quota; it backs off on 429 and caps concurrency (e.g. 4 explain calls in parallel).

## Provider, location and retention

All quotes from [publicai.co/tc](https://publicai.co/tc) unless marked; fetched 2026-12-04.

**Location.** Not stated for Apertus. "The Public AI Gateway is a unified API that routes requests to open-source models hosted by inference partners worldwide." ([inference-partners-faq](https://platform.publicai.co/inference-partners-faq)) The terms list cloud subprocessors AWS, Exoscale, Australian National Computational Infrastructure, Cudo Compute and Vercel, and say "Our Services may route Prompts and related data to external providers." Under "What we DON'T currently offer:" they list "Localized data storage outside the US". "We are a US-based nonprofit."

**Retention.** "These logs are stored for no longer than 90 days." "Backups are retained for 90 days for disaster recovery". For partners: "We do not control providers’ retention, training, or other uses once data is sent to them."

**Research sharing.** "we may share conversation data with vetted academic researchers under strict data use agreements." Opt-out by email to support. (The same section also says individual chat sharing needs an opt-in; the terms are inconsistent here.)

**Training.** "You grant us a limited, non‑exclusive license to use, reproduce, and process your Inputs and Outputs" … "(and, if you explicitly opt in, to contribute to the Data Flywheel)." Training on API traffic beyond the opt-in Data Flywheel is not stated.

**Contracts.** "Formal Data Processing Agreements (DPAs)" are listed as not offered; providers "act as independent controllers of your data."

**Sensitive data.** "This is a research service, not enterprise infrastructure. Please don't use it for sensitive data."

## 🇨🇭 badge rule

The badge may be shown only if **all** hold, each backed by a quoted, linked, dated provider statement:

1. inference for the pinned model runs in Switzerland;
2. prompts and responses are not stored (or deleted within a stated period) and not used for training, for API traffic;
3. `CIVICH_PROVIDER_LOCATION_VERIFIED=true` is set from those quotes and the run record carries the provider.

**Result: OFF.** Public AI fails 1 (location not stated, routed worldwide) and 2 (90-day logs, possible research sharing). Re-evaluate only on a host change.

## Provider disclaimer

Shown instead of the badge. Wiring is follow-up work for track A (trust bar, consent sheet) and #97 ("What AI is this?"); proposed message IDs in brackets, values from config.

> **Trust bar** [`trust.provider.short`, `trust.provider.locationNotVerified`]: Apertus 1.5 via Public AI · location not verified · What does this mean?

> **Consent sheet / #97** [`consent.provider.disclaimer`, `trust.provider.retentionLogs90d`, `consent.provider.noSensitiveData`]: CiviCH uses Apertus 1.5, an open Swiss AI model, through the Public AI Inference Utility. Public AI may route requests to inference partners outside Switzerland and keeps technical logs for up to 90 days. CiviCH itself stores nothing on its servers. Please don't enter or upload sensitive information; for the demo, use the sample persona.

Live demo rule: never upload a real permit or document; use the Giulia persona only.

## Reproducing

```bash
# locally, key in .env.local (never printed)
node --env-file=.env.local --experimental-strip-types \
  --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/probe-apertus.ts
# or in CI: Actions → CI → Run workflow → live = true
```

The report goes to the job summary and log. It prints status codes, error codes, truncated model text and rate-limit headers only; never the key. It skips when `CIVICH_MOCK=1` and is not part of `pnpm test`. Each request times out after 60 s; a failed or timed-out call never counts as a pass: its row reads `error`, `incomplete`, `invalid`, `rejected` or `partial` (row 9 reads `over budget` after any timeout in a budgeted category) and the run continues, so partial results still print.

## Open points

- Which partner serves `swiss-ai/apertus-v1.5-70b`, and where, is not published; ask Public AI if the badge question comes back.
- The served weights revision is not exposed; the run record stores the model ID plus `system_fingerprint`.
- Rate-limit numbers per plan were not measured beyond a 10-call burst.
