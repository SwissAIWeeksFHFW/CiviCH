<!-- Co-authored-by: Claude Code <noreply@anthropic.com> -->

# CiviCH

Describe a Swiss civic procedure in your own words ("I'm moving from Lausanne to Zürich on 1 March with my dog, a B permit and a car") and get a step-by-step plan, with every step traced to a quoted official source. Built on Apertus, the open Swiss model.

Team conventions are in [`AGENTS.md`](AGENTS.md); read it before contributing.

## Setup

Requirements:

- **Node.js 22.12 or newer** (current LTS recommended). Check with `node -v`.
- **pnpm** (version pinned in `package.json` → `packageManager`). Install with `npm install -g pnpm`, or `corepack enable` on Node versions that still ship corepack.

```bash
git clone git@github.com:SwissAIWeeksFHFW/CiviCH.git
cd CiviCH
pnpm install
pnpm dev                              # http://localhost:3000
```

### Environment

```bash
cp .env.example .env.local    # git-ignored; never commit it
```

Then either fill in the Apertus values from the team password manager (live mode), or run offline in mock mode, which replays recorded responses and needs no key:

```bash
CIVICH_MOCK=1 pnpm dev
```

Every variable is documented in [`.env.example`](.env.example) and validated by `lib/env.ts`. In live mode the server refuses to start and lists the missing variables (never their values). Only the provider name and location reach the browser.

**CI:** all default jobs run with `CIVICH_MOCK=1` and no key. The manual live job (Actions → CI → Run workflow, tick "live") reads the key from the repository secret `APERTUS_KEY`, mapped to `APERTUS_API_KEY`, and the base URL and model from the repository variables `APERTUS_BASE_URL` and `APERTUS_MODEL`.

**Preview:** every push to `main` publishes a static demo (mock mode, fixture data) to GitHub Pages at <https://swissaiweeksfhfw.github.io/CiviCH/> (workflow `.github/workflows/pages.yml`). Pages only serves static files, so `/api` routes are not part of it. To build the same thing locally:

```bash
CIVICH_MOCK=1 CIVICH_PAGES_BASE_PATH=/CiviCH pnpm build   # writes out/
```

For end-to-end tests, download the browser once:

```bash
pnpm exec playwright install chromium
```

## Commands

| Command             | What it does                                         |
| ------------------- | ---------------------------------------------------- |
| `pnpm dev`          | Next.js dev server                                   |
| `pnpm build`        | Production build                                     |
| `pnpm lint`         | ESLint                                               |
| `pnpm typecheck`    | Generate Next.js route types, then `tsc --noEmit`    |
| `pnpm test`         | Vitest (unit, schema, engine), `*.test.ts(x)` files  |
| `pnpm e2e`          | Playwright tests in `e2e/` (starts the dev server)   |
| `pnpm format`       | Prettier, writes changes                             |
| `pnpm format:check` | Prettier, check only                                 |

Before every push: `pnpm lint && pnpm typecheck && pnpm test`.

## Layout

```text
app/(main)/          App shell and pages (track A)
app/api/             Route handlers (track C)
components/intake/   Intake chat and answer widgets (track A)
components/trust/    Trust bar, "What AI is this?" (track A)
components/plan/     Plan board, cards, drawer (track B)
components/audit/    Run record viewer, bundle download (track B)
components/ui/       shadcn/ui primitives
lib/schemas/         Shared Zod schemas (all tracks approve changes)
lib/apertus/         Apertus client, tools, prompts (track C)
lib/engine/          Pure rules engine (track D)
lib/run-record/      Canonical JSON, hashes, replay (track C)
packs/               Procedure packs and source snapshots (track D)
eval/                Persona evaluation (track D)
cli/                 civich replay CLI (track C)
fixtures/            Plan fixtures and recorded Apertus responses
e2e/                 Playwright tests
```
