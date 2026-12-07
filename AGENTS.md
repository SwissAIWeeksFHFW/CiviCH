<!-- Co-authored-by: Claude Code <noreply@anthropic.com> -->
# AGENTS.md: CiviCH

Read this before touching the repo. It is the single source of team conventions; the product plan (linked from the README / team chat, "CiviCH product & team plan v3") is the source of truth for *what* to build. When the two disagree, ask in the team chat instead of guessing.

**System design lives in [`ARCHITECTURE.md`](ARCHITECTURE.md)**: data model and schemas, pipeline stages and stream events, API routes, pack format, run record and replay. Read it before changing any of those; this file keeps only the summary and the team rules.

## 1. What CiviCH is

A web app for the Swiss AI Weeks hackathon (FHFW, 23 h, team of 4). A resident describes a civic procedure in their own words ("I'm moving from Morges to Lausanne on 1 March with my dog, a B permit and a car"); CiviCH asks only what it needs, optionally reads their documents, and builds a **plan board**: phased step cards with deadlines, fees, documents, dependencies, and for every card a justification trail back to a quoted official source.

**Scope: Canton Vaud only.** One pack, `vd-moving` (`packs/vd-moving/`), for moving within Vaud; demo persona Giulia moves Morges → Lausanne. Authorities: the communal Contrôle des habitants (Office de la population in Lausanne), SPOP (Service de la population) for permits, SAN (Service des automobiles et de la navigation) for licence and vehicle, the commune's dog registration + AMICUS, the health insurer, and ch.ch for the overview. Sources and UI facts are mostly French. Other cantons are out of scope; don't add packs, examples or copy for them.

**Hackathon question:** what can *public* AI do that private APIs can't? Our answer: CiviCH runs on **Apertus 1.5** (fully open Swiss model, hosted API, OpenAI-compatible). Every plan ships a **run record** (model + weights version, prompt hashes, pack + source snapshot hashes, settings, confirmed facts) that anyone can **replay** (`civich replay bundle.json`) and check.

**Core principle (the pipeline, in order):**

> **AI proposes → user confirms → rules decide → Apertus explains → sources prove.**

Apertus proposes facts and writes card text; the user confirms facts; a pure rules engine decides which steps apply and lays out the board; code verifies every quote against its source snapshot. Stage-by-stage detail is in [`ARCHITECTURE.md`](ARCHITECTURE.md).

**Tiers, always labelled:**
- **✓ Rule-checked**: procedure has a pack; structure comes from pack rules + confirmed facts.
- **✎ Generated from {commune}'s official pages · quotes verified**: commune-specific steps Apertus writes from the commune's official pages, fetched live for this plan (`lib/sources/`). They sit next to the rule-checked steps and never replace them; every claim carries a verbatim quote that code verifies. If the site can't be read, the board says so ("⚠ Couldn't read {commune}'s website, ask its population office").
- **✎ AI-drafted · not rule-checked**: no pack; Apertus drafts via `draft_plan` in the same card format, each card says "Confirm with: {office}". Steps the engine can't decide are **⚠ Unverified** ("ask {office}").

**Non-negotiables.** Each one is a design invariant; a change that weakens one is a bug, whatever the reason.
1. **No server-side storage of personal data.** Profile and progress live in the browser (IndexedDB). The server is stateless; uploaded images are processed in memory, never written to disk, never stored.
2. **No PII in logs**, anywhere (server, client console, telemetry, mock recordings, error messages). Log IDs, hashes, counts, durations.
3. **The user confirms every extracted fact.** Model output becomes a fact only after an explicit user tick/edit. Facts carry `source: "user" | "document"` and `confirmed: true`.
4. **Quotes must match the source snapshot verbatim** (character-exact after the agreed normalisation). Failing quotes are dropped and the card is flagged; never "fixed up".
5. **Apertus cannot add, remove or reorder the rules engine's steps.** It writes their text, and it may add commune-specific steps only from official pages fetched for this plan, each claim backed by a verbatim quote that code verifies (non-negotiable 4); a claim without one is dropped. The rule-checked structure comes from code.
6. **Trust claims come from config or the run record, never hard-coded.** Provider, location, retention, "🇨🇭 processed in Switzerland", model ID: read from config. The 🇨🇭 badge stays off until the provider's location and retention are verified (`docs/apertus-endpoint.md`).
7. **Ask only what's needed, and say why.** Every question comes from a pack `fact` with a `why`; the engine asks only facts that can still change the plan.
8. **Say "I don't know"** (⚠ Unverified / AI-drafted) instead of guessing.

## 2. Repo map and ownership

The app is **not scaffolded yet**; this is the intended layout. Each track owns its folders; the owner reviews every change in them.

| Track | Owns | Hand-offs |
|---|---|---|
| **A · Intake & trust UI** (left panel) | `app/(main)/`, `components/intake/`, `components/trust/`, `lib/profile-store.ts` | Calls `/api/intake`, `/api/extract`; renders D's `Question`; hands confirmed `Profile` to B |
| **B · Plan board UI** (right panel) | `components/plan/`, `components/audit/` | Renders `PlanResult` + `CardText` from the `/api/plan` event stream; shows `RunManifest` |
| **C · AI pipeline & reproducibility** | `lib/apertus/` (client, tools, prompts, recorder), `lib/sources/` (live commune pages), `app/api/`, `lib/run-record/`, `cli/`, `scripts/` | Wraps Apertus, calls D's engine, emits stream events, run record, replay |
| **D · Knowledge, rules & evaluation** | `packs/`, `lib/engine/`, `eval/`, `fixtures/` | Packs, engine (`nextQuestions`, `evaluate`, `layout`), `fixtures/giulia-plan.json` that UIs build against |
| **Shared** | `lib/schemas/` (Zod), `docs/`, root config | See rule below |

**`lib/schemas/` change rule:** a schema change is its own small PR (no feature code mixed in), announced in the team chat, and needs approval from **all four** tracks before merge. The types themselves are described in [`ARCHITECTURE.md`](ARCHITECTURE.md).

Need a change in another track's folder? Open an issue or ask the owner; if you make it yourself, the owner must review the PR.

## 3. Setup and commands

Intended commands (they will work once track C scaffolds the repo; check `package.json` scripts as the real source):

```bash
pnpm install          # Node 22.12+, pnpm
cp .env.example .env.local   # then fill in values from the team password manager
pnpm dev              # Next.js dev server
CIVICH_MOCK=1 pnpm dev   # offline: replays recorded Apertus responses, no API key needed
pnpm lint             # ESLint
pnpm typecheck        # tsc --noEmit
pnpm test             # Vitest (unit + schema + engine)
pnpm e2e              # Playwright (runs in mock mode)
pnpm format           # Prettier --write
pnpm eval             # persona evaluation → eval/results.md (track D)
npx civich replay plan-bundle.json   # re-run a plan bundle and compare
```

`.env.example` (committed, no values) / `.env.local` (never committed):

| Var | Purpose |
|---|---|
| `APERTUS_BASE_URL` | OpenAI-compatible endpoint of the hosted Apertus 1.5 API |
| `APERTUS_API_KEY` | Secret. Server-only. Locally in `.env.local`; in CI from the repo secret `APERTUS_KEY` |
| `APERTUS_MODEL` | Exact, pinned model ID: `swiss-ai/apertus-v1.5-70b` (see `docs/apertus-endpoint.md`) |
| `CIVICH_MOCK` | `1` = use recorded responses; the demo must always work in this mode |
| `CIVICH_CARD_KEY` | Secret HMAC key for cached cards (≥ 32 chars); generated at startup in mock mode |
| `CIVICH_RECORD` | Dev only: `1` = write each live Apertus answer to `fixtures/apertus/` for mock mode. Giulia persona only; refused with `CIVICH_MOCK=1` and in production |
| `CIVICH_PROVIDER_NAME`, `CIVICH_PROVIDER_LOCATION`, `CIVICH_PROVIDER_RETENTION`, `CIVICH_PROVIDER_LOCATION_VERIFIED` | Feed the trust line and consent sheet; only name and location reach the browser; the 🇨🇭 badge needs `..._LOCATION_VERIFIED=true` |

**API key in CI.** The GitHub Actions repository secret `APERTUS_KEY` holds the Apertus key; workflows map it to the app variable (`APERTUS_API_KEY: ${{ secrets.APERTUS_KEY }}`). Default CI jobs run with `CIVICH_MOCK=1` and no key; only explicitly gated jobs call live Apertus. Never echo, log or upload the key.

Before every push: `pnpm lint && pnpm typecheck && pnpm test`. UI changes also run `pnpm e2e`.

## 4. Workflow

**Issue → branch → PR → review → rebase → merge.** No work without an issue.

- **User story** (`type:user-story`): title `US-<n>: <short title>` (US-1..US-19 from the plan). Holds the story and acceptance criteria. Not implemented directly; it is closed when all its sub-tasks are done.
- **Sub-task** (`type:task`, or `type:bug` / `type:chore`): a GitHub **sub-issue** of its story, created from the *Sprint task* template. Title `<area short>: <imperative task>`, e.g. `engine: evaluate applies_if conditions with trace`. Technical tasks without a story write "None (technical task)" as parent.
- **Labels:** one `type:*` (`user-story`, `task`, `bug`, `chore`), one or more `area:*` (`intake-ui`, `plan-board`, `ai-pipeline`, `knowledge-rules`, `trust-audit`, `infra`, `docs`), one `priority:*` (`must` = US-1..10, `should` = US-11..15, `could` = US-16..19). GitHub's default labels remain available.
- **Branch** from up-to-date `main`, named per [Branches & commits](#branches--commits).
- **One PR per issue** by default, body contains `Closes #<n>` (the sub-task, not the story), or `Refs #<n>` if it only partly addresses the issue. A story is closed by several PRs via its sub-tasks. Labels per [PR labels](#pr-labels).
- **Small PRs, merged within the hour.** No long-lived branches. Split anything bigger than ~300 changed lines.
- **`main` always runs**, in both real and `CIVICH_MOCK=1` mode. A PR that breaks it gets reverted, not patched forward slowly.
- **Rebase, don't merge:** `git fetch && git rebase origin/main`; force-push only *your own* branch with `--force-with-lease`. **Never force-push `main`.** Squash-merge PRs.
- **Review:** at least one approval from another dev; the folder owner must approve changes in their folder; schema PRs need all four. Reviewers respond within ~30 min, check the non-negotiables (section 1) first, then tests, then style. Author resolves every comment (fix or reply) before merge.
- **Feature freeze at hour 16:** after that only bug fixes, polish, content, pitch. Checkpoints at h6, h12 (Giulia end to end, no mocks), freeze h16, rehearsal h20–22.

**Board statuses (GitHub Project):**

| Status | Move here when |
|---|---|
| Backlog | Issue created, not yet refined |
| Ready | Acceptance criteria / definition of done written, estimated, unblocked |
| In progress | You've self-assigned and created the branch (one or two items per person at a time) |
| In review | PR opened and CI green |
| Done | PR merged (automatic via `Closes #n`); story moves when its last sub-task does |

### Branches & commits

**Branches** ([Conventional Branch](https://conventional-branch.github.io) style; lowercase kebab-case, ASCII, no tool prefixes such as `ao/`):

| Branch | Use for | Example |
|---|---|---|
| `feature/<issue#>-<short-slug>` | New functionality or deliverable (incl. new docs) | `feature/42-answer-widgets` |
| `bugfix/<issue#>-<slug>` | Bug fix | `bugfix/57-quote-check-crash` |
| `hotfix/<slug>` | Urgent fix on `main` during demo prep | `hotfix/mock-mode-crash` |
| `chore/<issue#>-<slug>` | Tooling, deps, config, CI, refactors, docs maintenance | `chore/12-eslint-config` |
| `release/<version>` | Release / demo snapshot | `release/demo-v1` |

Issue number is optional only when no issue exists. One branch per issue; delete it after merge.

**Commits** ([Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/)):

```text
<type>(<optional scope>)!: <subject>

<body: what changed and WHY, wrapped at 72 cols>

<footer: Refs #<n> / Closes #<n>, BREAKING CHANGE: ...>
```

- **Subject:** imperative, lowercase start, no trailing period, ≤ 50 characters (hard max 72). `!` marks a breaking change.
- **Body:** required except for trivial commits.
- **Types:** `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.
- **Scopes** (area/module): `intake`, `plan`, `trust`, `audit`, `apertus`, `engine`, `packs`, `schemas`, `run-record`, `eval`, `cli`, `deps`, `ci`.
- Atomic commits. PRs are squash-merged, so the **PR title** (same Conventional Commit format) becomes the commit on `main`.

```text
feat(engine): evaluate applies_if conditions with trace

The rules engine now returns included/excluded/undecidable per step
with the facts and rule that decided it, so cards can render the
justification chain without asking the model.

Refs #23
```

### PR labels

Every PR carries the same labels as its issue: one `type:*` (PRs use `type:task`, `type:bug` or `type:chore`; `type:user-story` is for issues only), its `area:*` label(s) and its `priority:*` label. Docs PRs also get `documentation`. PR title = Conventional Commit subject; link with `Closes #<n>` (or `Refs #<n>`).

## 5. Templates

**User story issue** (template: `.github/ISSUE_TEMPLATE/user_story.yml`):

```markdown
## Story
As a <role>, I want <capability>, so that <benefit>.

## Acceptance criteria
- [ ] <observable, testable behaviour>
- [ ] <edge case / error state>
- [ ] Non-negotiables respected (no server storage, no PII in logs, …)

## Notes
Plan §<section>. Figma: <frame>. Depends on: #<n>.

## Sub-tasks
<!-- Added as GitHub sub-issues -->
```

**Sprint task** (template: `.github/ISSUE_TEMPLATE/sprint_task.yml`):

```markdown
### Parent user story
#<story issue>  (or "None (technical task)")

### Task description
<What, concretely: files/modules, inputs → outputs, fixtures to use.>

### Definition of done
- [ ] <behaviour works as described>
- [ ] Tests added: <unit / schema / e2e>
- [ ] `pnpm lint && pnpm typecheck && pnpm test` pass

### Estimated time
2h
```

**PR body** (matches `.github/PULL_REQUEST_TEMPLATE.md`; fill every section):

```markdown
<One or two sentences: what this PR does and which user story it belongs to.>

Closes #<n>   <!-- or Refs #<n> if it only partly addresses the issue -->

## Changes
- <main changes, grouped by module/component; why when not obvious>
- **<anything that differs from the issue, in bold; update the issue too>**

## For the team
- <new helpers/fixtures to reuse, schema impacts, conflicts with open PRs, follow-ups> (or "Nothing")

## Status of the definition of done
- [x] <copied from the issue>

## Testing
- <tests added and what they cover; screenshots/video for UI>

`pnpm lint && pnpm typecheck && pnpm test` passes locally.

## AI usage
Implemented with AI. Reviewed by me.
```

## 6. Coding standards

**TypeScript & structure**
- `strict: true` plus `noUncheckedIndexedAccess`; no `any`, no `@ts-ignore` (use `@ts-expect-error` with a reason if truly needed). Types are inferred from Zod (`z.infer`), not declared twice.
- Server Components by default; `"use client"` only where interaction needs it. Business logic lives in `lib/`, not in components or route handlers.
- The engine (`lib/engine/`) is pure: no I/O, no `Date.now()` (pass the reference date in), no randomness.
- Small modules with one job; name things after the plan's vocabulary (fact, pack, step, card, justification, run record).

**Zod at every boundary.** Parse (not cast) every value that crosses a boundary: API request/response bodies, stream events, Apertus tool-call arguments (one automatic repair retry, then a typed error), pack YAML at load, IndexedDB reads, replay bundles, env vars (`lib/env.ts`, fails fast at startup).

**Secrets.** `APERTUS_API_KEY` is read only in server code (`import "server-only"` in `lib/apertus/`). Never prefix secrets with `NEXT_PUBLIC_`. Never commit `.env*` files other than `.env.example`.

**Errors.** Route handlers return typed error responses (`{ error: { code, message } }`) with correct status codes and no stack traces or user data. The UI shows an empty, loading and error state for every async view; if Apertus is unreachable, say so and offer demo (mock) mode. Never swallow errors silently.

**Accessibility: WCAG 2.2 AA.** Semantic HTML first, shadcn/Radix primitives for interactive widgets, everything keyboard-operable with visible focus, labels on every input, contrast ≥ 4.5:1, status changes announced (`aria-live` for the build timeline and plan diff), meaning never conveyed by colour alone (badges carry text/icons), respects `prefers-reduced-motion`. The demo must be passable keyboard-only.

**i18n-ready.** No user-facing strings inlined in components; keep them in a message catalogue keyed by ID (EN first; DE/FR/IT are US-17). Format dates/money with `Intl` (`fr-CH` style dates, CHF). Quoted sources stay in their original language.

**Security (OWASP Top 10 mindset).**
- Validate and size-limit all input (upload type + size, text length); resize images ≤ 1024 px and strip EXIF in the browser before upload.
- Treat model output as untrusted: render as text, never `dangerouslySetInnerHTML`; links from model output only if they match a pack source URL.
- Treat user text and document content as untrusted prompt input: keep system prompts and tool schemas authoritative, never let user content change which tools run or which steps exist.
- Strict CSP and security headers (`next.config` headers): no inline scripts beyond Next's nonce, `connect-src` limited to our own API.
- Dependencies: pin via `pnpm-lock.yaml`, prefer well-maintained packages, run `pnpm audit` before freeze; each new dependency is justified in the PR ("For the team").

**Privacy by design (nDSG / GDPR minimisation).** Collect only facts a pack rule uses; documents are sent once, read, discarded; extracted fields not confirmed are dropped. The run record and replay bundle include confirmed facts but **never documents or images**. "Forget me" wipes IndexedDB completely. The upload consent sheet states where the data goes *before* sending (from config).

**Testing pyramid** (Vitest for unit/schema, Playwright for e2e, all runnable in `CIVICH_MOCK=1`):
- **Must be tested:** every engine function (`nextQuestions`, `evaluate` incl. included/excluded/undecidable + trace, `layout` incl. dates and parallel stacks); every schema (valid fixture parses, invalid one fails); the quote check; run-record hashing/canonical JSON; pack loading (every pack in `packs/` validates and every `sources` ref resolves to a snapshot whose sha256 matches).
- **Persona eval** (`eval/`): 6–10 personas with expected steps; results committed to `eval/results.md`. Giulia must stay green.
- **E2E happy path:** Giulia (text → questions → permit upload → board → drawer justification → audit panel) in mock mode.
- Components: test behaviour, not markup snapshots. Bug fixes start with a failing test.

**Determinism & reproducibility.**
- Temperature 0, seed if the host supports it, model ID pinned via `APERTUS_MODEL` and recorded in every run record.
- Prompts are files (e.g. `lib/apertus/prompts/explain.v6.md`), versioned in the filename; never edit a released version in place, add a new one. Their sha256 goes into the run record.
- Packs carry a semver `version`; any rule/step change bumps it. Source snapshots are text files with `fetched` date and `sha256` recorded in the pack.
- Run records use canonical JSON (sorted keys) before hashing. Replay must report "identical plan structure" for the same bundle.
- Mock recordings contain no real personal data (use personas).

**Procedure pack authoring** (`packs/<pack-id>/`, e.g. `packs/vd-moving/`: YAML pack + `sources/` snapshots; track D owns):
- Follow the pack format in [`ARCHITECTURE.md`](ARCHITECTURE.md); every `fact` carries a `why` (non-negotiable 7).
- Every step cites ≥ 1 source. Every source has `url`, `fetched`, `snapshot` path and `sha256` of the snapshot file. Snapshots are the plain text as fetched; never edit them (re-fetch and re-hash instead).
- Figures (fees, deadlines) come from a source, never from memory or the model. If it can't be sourced, the step is left undecidable (⚠ Unverified) or the field is omitted.
- A pack change gets reviewed by one other dev plus a green `pnpm test` and `pnpm eval`.

**AI-usage attribution.** Every PR states it in the PR body's **"AI usage"** section, naming the tool and confirming that the human author has reviewed every line they merge. That section is mandatory and a reviewer checks it next to the diff.

Per-file `Co-authored-by:` header comments (`// …` in TS/JS, `# …` in YAML, `<!-- … -->` in Markdown) and `Co-authored-by:` commit trailers are **optional, the author's choice**. They are not part of the Definition of Done and a reviewer does not ask for them. Reasons they are not required: the claim is already made per change set in the PR, where it is actually read; a header goes stale as soon as the file is edited by other hands; and it is a vendor address sitting on line 1 of our source for the life of the repo. **Never remove** an existing header or trailer, yours or anyone's — attribution already given stands (#201).

### Definition of Done (every PR)
- [ ] Issue's acceptance criteria / definition of done met and ticked in the PR
- [ ] `pnpm lint && pnpm typecheck && pnpm test` pass; `pnpm e2e` for UI changes; `pnpm eval` for pack/engine/prompt changes
- [ ] New logic has tests; boundaries parse with Zod
- [ ] Non-negotiables hold (section 1); no secrets, no PII in logs
- [ ] Works in `CIVICH_MOCK=1`; empty/loading/error states exist for new UI; keyboard and contrast checked
- [ ] Strings in the message catalogue; the PR body's "AI usage" section filled in
- [ ] PR body follows the template; reviewed and approved per section 4; rebased on `main`

## 7. Hard limits for agents

Each guardrail comes with what to do instead:
- **Secrets:** keep keys in `.env.local` / the password manager; commit only `.env.example` with empty values. If you see a secret in a diff, stop and tell the human.
- **Schemas:** change data shapes only through a dedicated `lib/schemas/` PR (section 2); parse with the existing schema rather than casting or widening types.
- **Ownership:** stay inside the folders your issue's track owns; for anything else, open an issue or ask the owner.
- **Dependencies:** use what's in `package.json`; propose a new package in the PR with the reason, size and maintenance status.
- **Knowledge:** every source, quote, fee, deadline, office and rule comes from a fetched, snapshotted official page: a pack snapshot, or a commune page fetched live by `lib/sources/` (URL, time and sha256 recorded in the run record). When you can't find one, mark it unverified and ask; inventing or paraphrasing-as-quote is the one failure that breaks the product's promise.
- **History:** rebase your own branch; leave `main` history untouched and merges to humans after review.
- **Scope:** do the issue's task; note unrelated problems as new issues instead of fixing them in the same PR.
