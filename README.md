<!-- Co-authored-by: Claude Code <noreply@anthropic.com> -->

# CiviCH 🇨🇭
<img width="1024" height="1024" alt="civich_logo" src="https://github.com/user-attachments/assets/d3eecc3a-c3bf-46fe-91e2-f00830a246ad" />


**Swiss paperwork, explained by an AI you can check.**

Describe your procedure in your own words, _"I just bought a car, how do I register it?"_, and CiviCH asks only what it still needs, then builds your plan: every office, in order, with deadlines, fees and documents. Each step is backed by a quote from an official page, checked word for word by code.

Built in 23 hours for the Swiss AI Weeks hackathon on **Apertus**, the fully open Swiss language model.

## How it works

**AI proposes → you confirm → rules decide → Apertus explains → sources prove.**

- Apertus reads your sentence and suggests facts; nothing counts until you confirm it.
- A rules engine (plain code, no AI) decides which steps apply and in what order.
- CiviCH reads your two communes' official websites live and adds the steps they ask of you.
- Every quote must appear verbatim on its page, or it is dropped. Procedures without rules get a clearly labelled **✎ AI-drafted** plan.
- Your data stays in your browser; the server stores and logs nothing personal.

Scope: Canton Vaud for now. Team conventions are in [`AGENTS.md`](AGENTS.md), the design in [`ARCHITECTURE.md`](ARCHITECTURE.md).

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

For live mode you only need to fill in 4 fields, from the team password manager:

| Variable | What it is |
| --- | --- |
| `APERTUS_BASE_URL` | Endpoint of the hosted Apertus API (https://api.publicai.co/v1)|
| `APERTUS_API_KEY` | The API secret key |
| `APERTUS_MODEL` | The pinned model id (swiss-ai/apertus-v1.5-70b)  |
| `CIVICH_CARD_KEY` | Any random secret of 32+ characters: `openssl rand -hex 32` |

Or run offline in mock mode, which replays recorded responses and needs no key:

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
