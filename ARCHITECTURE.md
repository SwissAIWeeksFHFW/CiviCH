# CiviCH architecture

How the system works: components, data, the planning pipeline, and its guarantees. How we work together (conventions, workflow) lives in [AGENTS.md](AGENTS.md). The product plan is the source of truth for *what* we build; this file explains *how*.

> **Status:** the stack follows the plan defaults and isn't formally confirmed yet (see [Open questions](#14-open-questions)). Items marked *(optional)* are could-haves or extras. Names marked *(provisional)* may change at the schema session.

## 1. Overview and principles

CiviCH turns a citizen's situation ("I'm moving from Lausanne to Zürich with my dog") into a personal, phased plan of official steps. Every step shows the fact, rule and quoted source behind it, and the whole plan can be re-run by anyone.

**AI proposes → user confirms → rules decide → Apertus explains → sources prove.**

| Concern | Decided by | Reproducibility |
|---|---|---|
| Which procedure; turning words and documents into facts | Apertus (`classify_request`, `record_fact`, `extract_fields`) | Not needed: the **user confirms** every fact |
| Which questions to ask | Rules engine (`nextQuestions`), code | Deterministic |
| Which steps apply, order, parallelism, deadlines | Rules engine (`evaluate`, `layout`) over the pack + confirmed facts | **Exactly reproducible**: same facts + same pack → same plan |
| Personal text on each card, follow-up answers | Apertus at temperature 0, whole pack + snapshots in context | **Nearly reproducible**: replay reports text similarity honestly |
| That quotes are real | Verbatim quote check, code | Deterministic |

**Two tiers.**
- **Rule-checked:** a procedure pack exists (demo: `zh-moving`, `marriage`). Structure comes from code.
- **AI-drafted:** no pack (demo: citizenship). Apertus drafts the plan with `draft_plan` using the same card format. Every card is badged *✎ AI-drafted · not rule-checked* and names the office to confirm with. Structure is *not* reproducible in this tier.

Apertus can never add, remove or reorder steps in the rule-checked tier. It only writes text.

## 2. System context

```mermaid
flowchart LR
  subgraph Browser["Browser (Next.js client)"]
    UI["Intake chat · Plan board · Audit panel"]
    IDB[("IndexedDB<br/>Profile + progress<br/>+ explanation cache")]
    UI <--> IDB
  end
  subgraph Server["Next.js route handlers (Node, stateless)"]
    API["/api/intake · /api/extract · /api/plan<br/>/api/ask · /api/replay"]
    ENG["lib/engine (pure)"]
    APC["lib/apertus client"]
    API --> ENG
    API --> APC
  end
  Repo[("Repo files<br/>packs/&lt;id&gt;/pack.yaml<br/>packs/&lt;id&gt;/sources/*.txt<br/>fixtures/")]
  Apertus["Hosted Apertus 1.5 API<br/>(OpenAI-compatible)<br/>swiss-ai/Apertus-v1.5-70B"]
  CLI["civich replay CLI<br/>(any machine)"]
  UI -- "JSON / NDJSON over HTTPS<br/>(facts, image once)" --> API
  ENG -- read --> Repo
  APC -- "HTTPS + API key<br/>(server only)" --> Apertus
  CLI -- read --> Repo
  CLI -- "re-run explain" --> Apertus
```

- The browser never talks to Apertus directly and never sees the API key.
- The server holds no state between requests: everything it needs arrives in the request (facts, cached cards, bundle) or is read from the repo (packs, snapshots).
- Packs and source snapshots are versioned files in the repo, bundled with the deployment.

## 3. Module map

| Module | Track | Responsibility | Public interface (TypeScript) |
|---|---|---|---|
| `app/(main)/` | A | App shell, split layout, routing | Pages and layouts only |
| `components/intake/` | A | Chat thread, restatement bubble, answer widgets, "What I know about you", upload consent + field confirmation | `<AnswerWidget question={Question} onAnswer />`, `<FactsCard />`, `<UploadSheet docType onConfirmed />` *(provisional)* |
| `components/trust/` | A | Trust bar, "What AI is this?" | `<TrustBar provider={ProviderInfo} />`, `<WhatAIModal />` |
| `components/plan/` | B | Board, card nodes, drawer, justification trail, build timeline, what-if diff | `<PlanBoard result={PlanResult} diff={PlanDiff?} />`, `<CardDrawer stepId />`, `diffPlans(prev: PlanResult, next: PlanResult): PlanDiff` |
| `components/audit/` | B | Run-record viewer, bundle download, re-run | `<AuditPanel manifest={RunManifest} />` |
| `lib/schemas/` | shared | Zod schemas, inferred types; the contract between all tracks | `FactSchema`, `PackSchema`, …, `PlanEventSchema` (section 4) |
| `lib/profile-store.ts` | A | Client-only profile in IndexedDB | `getProfile(): Promise<Profile>`, `upsertFact(f: Fact)`, `removeFact(id)`, `setStepDone(id, done)`, `forgetMe()`, `subscribe(cb): Unsubscribe` (emits `profile-changed`) |
| `lib/apertus/` | C | Model client, tool definitions, validation, mock/recorder, quote check | `callTool<T>(req: ToolCall<T>): Promise<ToolResult<T>>`, `verifyQuotes(claims: Claim[], snapshots: SnapshotMap): VerifiedClaims`, `providerInfo(): ProviderInfo` |
| `lib/engine/` | D | Pack loading and the deterministic rules engine | `loadPack(id: string): Promise<LoadedPack>`, `nextQuestions(pack: Pack, facts: Fact[]): Question[]`, `evaluate(pack: Pack, facts: Fact[]): Evaluation`, `layout(pack: Pack, evaluation: Evaluation, facts: Fact[]): PlanLayout` |
| `lib/run-record/` | C | Canonical JSON, hashes, manifest, bundle, replay | `canonicalJson(v: unknown): string`, `sha256(s: string): string`, `buildManifest(input: ManifestInput): RunManifest`, `toBundle(r: PlanResult): PlanBundle`, `replay(b: PlanBundle, deps: ReplayDeps): Promise<ReplayReport>` |
| `app/api/*` | C | Route handlers (section 6) | HTTP only |
| `packs/` | D | Procedure packs + source snapshots | Files (section 8) |
| `eval/` | D | Personas, scorer, committed results | `pnpm eval` → `eval/run.ts` → `eval/results.md` |
| `cli/` | C | `civich replay` | `npx civich replay <bundle.json>` |
| `fixtures/` | D (plans, questions), C (recorded Apertus responses) | Data everyone builds against; mock mode | `fixtures/giulia-plan.json`, fixture questions, `fixtures/apertus/<request-hash>.json` |

```mermaid
flowchart TD
  intake[components/intake] --> store[lib/profile-store]
  plan[components/plan] --> store
  intake & plan & audit[components/audit] & trust[components/trust] --> schemas[lib/schemas]
  api[app/api/*] --> engine[lib/engine] & apertus[lib/apertus] & rr[lib/run-record]
  cli[cli/] --> rr
  rr --> engine & apertus
  eval[eval/] --> engine
  engine & apertus & rr --> schemas
  engine --> packs[(packs/)]
```

`lib/engine` is pure apart from `loadPack` (file reads); it has no network access and no clock. UI components never import server modules.

## 4. Data model

All shapes are Zod schemas in `lib/schemas`; types are `z.infer`. Shown as TS for brevity.

```ts
type FactValue = string | number | boolean | string[] | null;
type Fact = { id: string; value: FactValue; source: "said" | "document"; confirmed: boolean };

type Profile = {
  facts: Fact[];
  procedure?: { packId: string | null; restatement: string }; // null → AI-drafted tier
  progress: Record<string, "todo" | "done">;                  // by step id
  updatedAt: string;                                          // ISO
};

type Question = {               // derived from a pack fact by nextQuestions()
  factId: string;
  type: "boolean" | "choice" | "date" | "canton" | "municipality" | "text";
  text: string;                 // pack wording; Apertus may rephrase it for the chat
  why: string;                  // "Why I need this"
  options?: { value: string; label: string }[];
};

type Rule = { id: string; expr: JsonLogic };          // e.g. "vehicle.applies_if"
type Source = { id: string; title: string; publisher: string; url: string;
                fetched: string; snapshot: string /* path */; sha256: string };
type Step = {
  id: string; title: string; phase: string;
  applies_if: JsonLogic; after: string[];
  deadline?: { relative_to: string; days: number };
  fee?: { chf: number; note?: string };
  office: string; how?: "in_person" | "online" | "either";
  documents: string[]; subtasks: string[]; sources: string[];
};
type Pack = {
  id: string; version: string; title: string; anchor: string;   // anchor fact id, e.g. move_date
  phases: { id: string; label: string }[];                      // column order
  facts: { id: string; type: Question["type"]; question: string; why: string; options?: string[] }[];
  steps: Step[]; offices: Record<string, Office>; sources: Source[];
};
type LoadedPack = { pack: Pack; packHash: string; snapshots: Record<string, string> /* source id → text */ };

type StepDecision = {
  stepId: string;
  status: "included" | "excluded" | "undecidable";
  trace: { rule: Rule; result: boolean | null; factsUsed: Fact[]; missing: string[] };
  verification: "rule_checked" | "unverified";   // unverified: undecidable, or no source snapshot
};
type Evaluation = { decisions: StepDecision[] };

type PlanLayout = {
  phases: { id: string; label: string; stepIds: string[] }[];
  nodes: { stepId: string; phase: string; lane: number; row: number;
           due: string | null /* ISO date */; dueRule?: string }[];
  edges: { from: string; to: string }[];
  notNeeded: { stepId: string; reason: string }[];
};

type Justification = {
  step_id: string;
  facts_used: Fact[];
  rule: { id: string; expr: string; result: boolean } | null;   // null in AI-drafted tier
  reasoning_summary?: string;                                     // AI-drafted tier only
  evidence: { source_id: string; quote: string; fetched: string; sha256: string }[];
  conclusion: string;
  conclusion_by: "apertus";
  quotes_verified: boolean;
};
type CardText = {
  stepId: string; cacheKey: string;
  summary: string; why: Justification;
  tips: { text: string; source_id: string; quote: string }[];
  flags: { droppedClaims: number };
};

type PlanResult = {
  tier: "rule_checked" | "ai_drafted";
  pack: { id: string; version: string; sha256: string } | null;
  evaluation: Evaluation | null; layout: PlanLayout;
  cards: Record<string, CardText>; manifest: RunManifest;
};

type PlanEvent =
  | { type: "facts_locked"; factsHash: string; count: number }
  | { type: "pack_loaded"; pack: PlanResult["pack"]; tier: PlanResult["tier"]; sourceCount: number }
  | { type: "rules_evaluated"; evaluation: Evaluation }               // rule-checked tier only
  | { type: "layout_ready"; layout: PlanLayout; titles: Record<string, string> }
  | { type: "card_explained"; card: CardText; cached: boolean }
  | { type: "run_record_ready"; manifest: RunManifest }
  | { type: "error"; code: ErrorCode; message: string; stepId?: string };
```

`RunManifest` is defined in [section 9](#9-reproducibility). Every route handler parses its input with these schemas, and every Apertus tool result is parsed with its tool's schema.

## 5. The pipeline

```mermaid
sequenceDiagram
  actor U as User
  participant C as Browser
  participant S as Route handlers
  participant E as lib/engine
  participant A as Apertus
  U->>C: "Moving Lausanne → Zürich with my dog"
  C->>S: POST /api/intake {text}
  S->>A: classify_request
  A-->>S: procedure, confidence, facts, restatement
  S->>E: nextQuestions(pack, confirmed facts)
  S-->>C: restatement + proposed facts + next question
  U->>C: Yes / confirms chips
  loop until nextQuestions() == []
    U->>C: answers via widget or text
    C->>S: POST /api/intake {answer, question, facts}
    S->>A: record_fact (typed text only)
    S->>E: nextQuestions
    S-->>C: proposed fact + next question
    U->>C: confirms / corrects chip
  end
  opt document upload
    C->>C: resize ≤1024 px, strip EXIF, consent sheet
    C->>S: POST /api/extract {docType, image}
    S->>A: extract_fields (vision)
    S-->>C: fields + confidence (image discarded)
    U->>C: tick / edit each field → facts (source: document)
  end
  C->>S: POST /api/plan {facts, packId, cachedCards}
  S-->>C: facts_locked
  S->>E: loadPack → pack_loaded
  S->>E: evaluate → rules_evaluated
  S->>E: layout → layout_ready
  loop each included step without a valid cached card
    S->>A: explain_steps (temp 0, full pack + snapshots)
    S->>S: verifyQuotes
    S-->>C: card_explained
  end
  S-->>C: run_record_ready
```

| # | Stage | Where | Input → output |
|---|---|---|---|
| 1 | Understand the request | `/api/intake`, `classify_request` | Free text → pack id (or none) + confidence, facts mentioned (unconfirmed), one-line restatement. Low confidence → one clarifying question. No pack → AI-drafted tier |
| 2 | Missing facts | `nextQuestions(pack, facts)` | Only **confirmed** facts count. Returns questions for facts that can still change some step's decision, in pack order. Empty list ⇒ every rule is decidable ⇒ intake ends |
| 3 | Fill in facts | `/api/intake`, `record_fact` | Widget answers become facts directly. Typed answers are mapped by Apertus to a typed fact, shown as a chip. Apertus only phrases questions; it never picks them |
| 4 | Read documents *(optional per user)* | `/api/extract`, `extract_fields` | Image → fields with confidence from a fixed per-document-type field schema. Only fields the user ticks become facts (`source: "document"`) |
| 5 | Decide steps | `evaluate(pack, facts)` | Each step's `applies_if` is evaluated with three-valued logic: true → included, false → excluded (reason in "Not needed for you"), missing fact that matters → undecidable (⚠ Unverified, "ask {office}"). The trace records the rule and the facts used |
| 6 | Arrange | `layout(pack, evaluation, facts)` | Topological sort of `after` edges among non-excluded steps (ties broken by pack order) → each step in its phase column → `lane` = depth among same-phase predecessors, steps at the same depth stack as parallel rows → `deadline` relative to the anchor fact becomes an ISO date (null if the anchor is unknown). Cycles or an edge into an earlier phase are pack validation errors |
| 7 | Write text | `/api/plan`, `explain_steps` | Included steps + confirmed facts + **entire pack and all snapshots** in context (no retrieval; fits in 262k tokens). Returns per step: summary, conclusion, tips, each with `source_id` + quote. The server merges the engine trace (facts, rule) with the model's evidence and conclusion into the `Justification` |
| 7b | Quote check | `verifyQuotes` | Each quote must appear verbatim in the cited source's snapshot (after Unicode NFC and whitespace collapsing only; no case folding). Failing claims are dropped, `quotes_verified=false`, `droppedClaims` counted, card flagged |

**Stream events** (in order): `facts_locked` → `pack_loaded` → `rules_evaluated` → `layout_ready` (card outlines with pack titles appear) → `card_explained` × n (cards fill in) → `run_record_ready`. `error` may appear at any point; layout events already sent stay valid if explanation fails.

**Explain granularity.** One `explain_steps` call per step with bounded concurrency (default 3), so cards fill independently and cache per step. Batching several steps per call is allowed if latency requires it.

**AI-drafted tier.** `/api/plan` with `packId: null` → `pack_loaded {tier: "ai_drafted"}` → one `draft_plan` call (facts + any official pages we have for the procedure) returning steps in the same card format → `layout()` runs on the drafted steps → `layout_ready` → `card_explained` × n (quote check still applies; `rule: null`, `reasoning_summary` set, "Confirm with: {office}") → `run_record_ready`. No `rules_evaluated`.

**Re-planning and what-ifs.** Editing a fact re-runs stages 5–6 (milliseconds) and stage 7 only for steps whose inputs changed. The explanation cache lives in the browser (IndexedDB, keyed by `CardText.cacheKey`). The client sends its cached cards with `/api/plan`; the server recomputes each step's key, re-verifies the quotes, and re-emits matching cards as `card_explained {cached: true}`, so the server stays stateless and every run record is complete.

`cacheKey = sha256(canonicalJson({ stepId, packHash, factsUsed, promptHash, model }))` — the plan's "hash of the step + the facts it used", extended with pack, prompt and model so a cache hit can't be stale.

The client compares the previous and new `PlanResult` with `diffPlans` → added / removed / changed steps (changed = different decision, phase, lane, due date or card text). The board highlights them and shows a "Plan updated" banner with undo (undo restores the previous facts).

## 6. API surface

All routes: `POST`, JSON body validated by Zod, Node runtime, no cookies, no sessions. Errors: `{ error: { code, message } }`.

| Route | Request | Response |
|---|---|---|
| `/api/intake` | `{ text: string; facts: Fact[]; packId?: string \| null; answering?: Question; locale?: string }` | `{ procedure?: { packId: string \| null; confidence: number; restatement: string }; clarify?: string; proposedFacts: Fact[] /* confirmed: false */; next: Question[]; phrasing?: string; done: boolean }` |
| `/api/extract` | `{ docType: "permit" \| "passport" \| "id_card"; image: { mime: "image/jpeg" \| "image/png" \| "image/webp"; base64: string } }` | `{ fields: { factId: string; label: string; value: FactValue; confidence: number }[]; processedBy: ProviderInfo }` |
| `/api/plan` | `{ packId: string \| null; procedure: string; facts: Fact[] /* all confirmed */; cachedCards?: CardText[]; locale?: string }` | `application/x-ndjson` stream of `PlanEvent`, one JSON object per line |
| `/api/ask` | `{ packId: string \| null; stepId?: string; question: string; facts: Fact[]; history?: { role: "user" \| "assistant"; text: string }[] }` | `{ answer: string; citations: { source_id: string; quote: string; verified: boolean }[]; unverifiable: boolean }` |
| `/api/replay` | `{ bundle: PlanBundle }` | `ReplayReport` (section 9) |

**Why NDJSON for `/api/plan`, not SSE.** The request carries a body (facts, cached cards), so it must be a `POST`; `EventSource` only does `GET`, which would mean putting facts in the URL or a second round-trip. `fetch` + `ReadableStream` + one `JSON.parse` per line is simpler on both ends, each line is validated with `PlanEventSchema`, and the same `.ndjson` files serve as mock fixtures and replay recordings.

**Error codes**

| HTTP | `code` | Meaning |
|---|---|---|
| 400 | `invalid_request` | Body fails the Zod schema |
| 404 | `unknown_pack` | Pack id or version not found |
| 413 | `image_too_large` | Image over the size limit (after client resize it should be well under ~2 MB) |
| 409 | `pack_mismatch` | Replay: bundle's pack hash differs from the repo's pack at that version |
| 422 | `model_output_invalid` | Tool result still invalid after the repair retry |
| 422 | `facts_unconfirmed` | `/api/plan` got a fact with `confirmed: false` |
| 502 | `apertus_error` | Upstream returned an error |
| 503 | `apertus_unavailable` | Upstream unreachable after retries; the UI offers demo mode |
| 504 | `apertus_timeout` | Upstream timed out |

Inside the `/api/plan` stream, errors arrive as an `error` event (the HTTP status is already 200).

## 7. Apertus integration

**Environment** (server only; never `NEXT_PUBLIC_*`):

| Variable | Example | Notes |
|---|---|---|
| `APERTUS_BASE_URL` | provider's OpenAI-compatible `/v1` URL | |
| `APERTUS_API_KEY` | — | `.env.local` / team password manager; never committed |
| `APERTUS_MODEL` | `swiss-ai/Apertus-v1.5-70B` | Recorded in every run record |
| `CIVICH_MOCK` | `1` | Serve recorded responses, no network |
| `CIVICH_PROVIDER_NAME`, `CIVICH_PROVIDER_LOCATION`, `CIVICH_PROVIDER_RETENTION` *(provisional)* | — | Trust-bar and consent-sheet text; location badge hidden until verified |

**Client.** OpenAI SDK with `baseURL` from env, `temperature: 0`, `seed` if the provider supports it, tool calls with `tool_choice` forced to the one tool. Endpoint capabilities (seed, thinking, latency, image limits) are recorded in `docs/apertus-endpoint.md`.

**Tools**

| Tool | Route | Output (validated by Zod) |
|---|---|---|
| `classify_request` | intake | `{ procedure: string \| null; confidence: number; facts: {id, value}[]; restatement: string; clarify?: string }` |
| `record_fact` | intake | `{ factId: string; value: FactValue }` (must be the asked fact and match its type) |
| `extract_fields` | extract | `{ fields: { factId, value, confidence }[] }` restricted to the doc type's field list |
| `explain_steps` | plan, replay | `{ steps: { stepId, summary, conclusion, evidence: {source_id, quote}[], tips: {text, source_id, quote}[] }[] }` (stepIds must be in the requested set) |
| `draft_plan` | plan (AI-drafted) | steps in the pack `Step` shape (minus `applies_if`) + `reasoning_summary` + evidence |
| `answer_question` *(provisional name)* | ask | `{ answer, citations: {source_id, quote}[], unverifiable: boolean }` |

**Validation and retries.** `callTool` parses the tool arguments with the tool's schema. On failure it sends **one repair retry** with the Zod error message; a second failure → `model_output_invalid`. Separately, transport errors (network, 429, 5xx) retry up to 2× with exponential backoff. Timeouts: ~20 s for intake/ask, ~60 s for extract and each explain call *(defaults, tuned at hour 0)*.

**Prompts** are versioned files in `lib/apertus/prompts/` (e.g. `intake v4`, `explain v6`); their sha256 goes into the run record. Untrusted content (user text, source snapshots, document images) is placed in clearly delimited blocks and never concatenated into instructions.

**Not used:** thinking mode, because it can't be combined with tool calls. *(Optional)* if the host supports it, a separate non-tool call may show reasoning in the audit panel only; it never affects the plan.

**Images.** One image per extract request, resized to ≤1024 px on the long side (≈4k tokens at ~1k tokens per 512×512 tile). The image is held in memory for the call only: never written to disk, logged, cached or recorded.

**Mock mode.** With `CIVICH_MOCK=1`, `callTool` looks up `fixtures/apertus/<sha256(canonical request)>.json` instead of calling the API; unknown requests fail with `apertus_unavailable`. A dev-only recorder *(flag name provisional: `CIVICH_RECORD=1`)* writes these fixtures from real calls and is only used with synthetic personas (Giulia), never real user data. Mock mode covers the scripted demo path, not arbitrary input.

**Logging.** Server logs contain request id, route, status, latency, token counts, pack id and tool name. Never facts, user text, images, model output or prompts filled with user data.

## 8. Procedure packs

```
packs/
  zh-moving/
    pack.yaml              # facts, steps, phases, offices, sources (schema: PackSchema)
    sources/
      zh-stva-wohnsitzwechsel.txt   # plain-text snapshot of the official page
      …
  marriage/ …
  citizenship/sources/ …   # AI-drafted tier: sources only, no rules
```

- **Schema:** `pack.yaml` is parsed and validated against `PackSchema` (section 4). Conditions are JSONLogic, evaluated with `json-logic-js`.
- **Sources:** each entry has `url`, `fetched` date, `snapshot` path and `sha256` of the snapshot file's bytes. Snapshots are what Apertus sees and what quotes are checked against; the URL is a link for the user.
- **Pack hash:** `packHash = sha256(canonicalJson({ pack, snapshotHashes }))`. It identifies the exact rules + evidence used by a run.
- **Versioning:** `version` is bumped on any change to steps, rules or sources (a re-fetched source gets a new `fetched`, `sha256` and pack version). Run records pin `id`, `version` and `packHash`; replay detects drift.
- **Validation at test time** (Vitest, runs in CI): every pack parses; every snapshot exists and its sha256 matches; every step's `sources`, `office` and `after` references exist; the `after` graph is acyclic and never points into a later phase; every `var` in `applies_if` is a declared fact; the anchor is a declared date fact. A step without a source snapshot is allowed but evaluates as `unverified`.

## 9. Reproducibility

**RunManifest**

```ts
type RunManifest = {
  runId: string; createdAt: string; app: { version: string; commit: string };
  tier: "rule_checked" | "ai_drafted";
  model: { id: string; provider: string; weights: { repo: string; revision?: string }; settings: { temperature: 0; seed?: number; maxTokens: number } };
  prompts: { id: string; version: string; sha256: string }[];
  pack: { id: string; version: string; sha256: string } | null;
  sources: { id: string; fetched: string; sha256: string }[];
  facts: Fact[];               // confirmed facts only; documents are never included
  factsHash: string;
  outputs: { structureHash: string; cardHashes: Record<string, string> };
};
```

- **Canonical JSON:** keys sorted, no insignificant whitespace, UTF-8, numbers in shortest form (RFC 8785 style). All hashes are sha256 hex of canonical JSON, except snapshots (raw file bytes).
- `structureHash` covers `evaluation` + `layout` (decisions, phases, lanes, edges, dates). `cardHashes` cover each `CardText`.
- **Bundle** (`plan-bundle.json`, downloaded from the audit panel): `{ manifest, evaluation, layout, cards }`. It references the pack by id/version/hash rather than embedding it; the pack comes from the public repo.

**Replay** (`/api/replay` and `npx civich replay plan-bundle.json`, same `replay()` function):

1. Validate the bundle; load the pack at `manifest.pack.version` and check `packHash` and every source hash → mismatch is reported (`pack_mismatch`).
2. Re-run `evaluate` + `layout` with `manifest.facts` → compare `structureHash` **exactly**; on mismatch, report the step-level diff.
3. Re-run `explain_steps` (or `draft_plan`) with the same prompts, settings and model → quote check → compare each card's text with the original by a text-similarity score (metric *(provisional)*: normalised token-level similarity, plus the share of byte-identical cards).
4. Output a `ReplayReport`: `{ packMatch, structure: { identical, diff? }, text: { identicalCards, total, meanSimilarity, perCard }, model: { requested, served } }`, shown as "✓ identical plan structure (9/9 steps) · explanations 97% identical".

| Reproducible | Not (fully) reproducible |
|---|---|
| Questions asked, step decisions, layout, dates (pure functions of pack + facts; no clock involved; "in 12 days" countdowns are computed in the UI only) | Explanation wording: temperature 0 on a hosted, batched GPU service is near-deterministic only |
| Quote-check results for given text | AI-drafted plan structure (model-generated) |
| Hashes of prompts, pack, snapshots, facts | Which weights the host actually served; we record the requested model id, not a provider-attested revision |
| | The original documents (never stored) and the extraction step (the user's confirmations are what's recorded) |

**Local weights** *(optional, US-18)*: Apertus 1.5 8B/70B weights are open. Pointing the CLI's `APERTUS_BASE_URL` at any OpenAI-compatible local server running them re-runs the explanations on one's own hardware; structure is checked without any model.

## 10. Privacy and security

| Data | Leaves the browser? | To | Retention |
|---|---|---|---|
| Profile facts, progress, explanation cache | Facts are sent with each intake/plan/ask request | Our route handlers → Apertus provider (in the prompt) | Ours: none (stateless, not logged). Provider: per its terms *(open question)* |
| Free-text messages | Yes, per request | Route handlers → Apertus | Same as above |
| Document image | Once, after the consent sheet | `/api/extract` → Apertus | Ours: memory for the call only. Provider: per its terms |
| Extracted fields | Returned to the browser | — | Only in IndexedDB once confirmed |
| Run record / bundle | Only if the user downloads it or presses Re-run | User's disk / `/api/replay` | Contains confirmed facts, never documents |
| Error report | Only if the user clicks Report an error | GitHub issue form / mailto, opened by the user | Pre-filled with pack, step, version, source; no facts |

- **Server:** stateless, no database, no cookies, no analytics, no personal data in logs. "Forget me" clears IndexedDB; there is nothing to delete server-side.
- **Secrets:** API key only in server env; the client bundle is checked to contain no `APERTUS_*` values.
- **CSP:** `default-src 'self'; connect-src 'self'; img-src 'self' blob: data:; frame-ancestors 'none'; object-src 'none'`. No third-party scripts. The browser can only reach our own origin.
- **Input validation:** every route parses with Zod; strict size limits on text, fact counts and images; only allowed MIME types; pack ids must match an existing directory (no path traversal).
- **Threats:**
  - *Prompt injection via documents or source pages:* untrusted content is delimited; tools are forced and schema-constrained; `extract_fields` can only return the doc type's fields, which the user confirms; `explain_steps` can only write text for the requested step ids; in the rule-checked tier the model can't change the plan's structure at all.
  - *Fake or altered quotes:* the verbatim check against hashed snapshots drops them and flags the card.
  - *Overclaiming trust:* every trust-bar and consent claim (provider, location, retention) comes from config or the run record, never hard-coded; the 🇨🇭 badge only shows once the provider's location is verified.

## 11. Client state and UI architecture

- **Profile store** (`lib/profile-store.ts`): the single source of truth for facts and progress, persisted in IndexedDB. Components subscribe; editing a fact emits `profile-changed`.
- **Plan state:** an in-memory `PlanResult` assembled from the stream, plus the previous one for diffing and undo. A reducer folds `PlanEvent`s: `layout_ready` creates outline cards with pack titles; each `card_explained` fills one card; `run_record_ready` enables the audit panel. The live build timeline renders the event sequence ("Facts confirmed (7) → Pack 'ZH moving v1.2' loaded (23 sources) → 9 steps apply, 4 don't → Explaining…").
- **Stream consumption:** `fetch('/api/plan')` → `body.getReader()` → split lines → `PlanEventSchema.parse` → dispatch. A new plan request aborts the previous one (`AbortController`).
- **What-ifs:** on `profile-changed` with all facts confirmed, the client re-requests the plan with its cached cards and shows `diffPlans` output: added (green), removed (struck-through lane), changed (amber).
- **Board:** React Flow (xyflow) with custom card nodes. Node positions come from `PlanLayout` (`phase` → column, `lane`/`row` → position); edges from `layout.edges`. React Flow only draws; it never decides placement. Fallback: CSS grid + SVG arrows using the same `PlanLayout`.
- **Card states** are derived, not stored: to do / done (profile progress), waiting (a predecessor not done), overdue (due < today), unverified, AI-drafted, changed / new / removed (diff).
- **Drawer:** reads the step from the pack data in `PlanResult`, `CardText` and `StepDecision`; draws the justification trail You → Rule → Source → So; links fact → edit, rule → pack file on GitHub, source → highlighted quote. "Ask about this step" calls `/api/ask` with `stepId`.
- **Exports** *(optional, US-19)*: PDF checklist and `.ics` deadlines generated client-side.

## 12. Testing and evaluation

| Layer | Tool | What |
|---|---|---|
| Engine unit tests | Vitest | JSONLogic three-valued evaluation; `nextQuestions` stops once all rules are decidable; Giulia's facts → exactly `fixtures/giulia-plan.json`; layout ordering, lanes, dates; determinism (same input twice → identical canonical JSON) |
| Schema tests | Vitest | All packs (section 8 checks), fixtures and recorded mock responses parse with `lib/schemas` |
| Pipeline units | Vitest | `verifyQuotes` (exact, whitespace, NFC, fake quotes), `callTool` repair retry against a stub, canonical JSON + hashes, `replay()` on a recorded bundle |
| Persona evaluation | `eval/run.ts` | 6–10 personas with expected steps → step accuracy (included/excluded), undecidable count, quote-check pass rate; writes `eval/results.md`, committed and linked in the app |
| End to end | Playwright, `CIVICH_MOCK=1` | Happy path: request → questions → permit upload → board → drawer justification → audit panel → re-run shows identical structure |

## 13. Deployment and failure modes

- **Hosting:** Vercel or a similar Node host. Route handlers use the Node runtime (filesystem pack reads, streaming); `packs/**` and `fixtures/**` are included in the server bundle (e.g. `outputFileTracingIncludes`). `/api/plan` needs a raised max duration for the streamed explain calls.
- **Env:** the variables in section 7, set per environment. A second deployment or laptop with `CIVICH_MOCK=1` is the demo fallback.

| Failure | Behaviour |
|---|---|
| Apertus unreachable / timeout | Error code → UI shows "Apertus is unreachable, switching to demo mode" and the demo continues in mock mode. Automatic runtime switching is *(optional)*; the baseline is the mock-mode deployment |
| Invalid tool output after repair | Intake: ask the question again with plain widgets. Plan: card stays as an outline with the pack title, marked unverified |
| Quote check fails | Claim dropped, card flagged; the step itself stays (structure is from rules) |
| Missing fact at plan time | Step is `undecidable` → ⚠ Unverified, "ask {office}" |
| No pack for the request | AI-drafted tier with its banner |
| Replay pack drift | `pack_mismatch` with the differing hashes |
| IndexedDB unavailable (private browsing) *(optional handling)* | Profile kept in memory for the session, with a notice |

## 14. Open questions

1. **Provider:** which provider issued our key, its server location and data-retention terms. This decides the 🇨🇭 badge and the retention text in the consent sheet and data-flow table. Record in `docs/apertus-endpoint.md`.
2. **Stack:** Next.js + TypeScript only, React Flow for the board: not formally confirmed. If it changes, sections 2, 3, 11 and 13 change; the data model and pipeline don't.
3. **Endpoint capabilities:** seed support, thinking mode availability, exact served model revision, image limits.
4. **Text-similarity metric** for replay and the explain call granularity (per step vs. batched) are to be fixed during implementation.
