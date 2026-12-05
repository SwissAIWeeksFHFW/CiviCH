<!-- Co-authored-by: Claude Code <noreply@anthropic.com> -->

# CiviCH 🇨🇭

**Swiss paperwork, explained by an AI you can check.**

Tell CiviCH what you're doing in your own words:

> _"I'm moving from Morges to Lausanne on 1 March with my dog, a B permit and a car."_

It asks only what it still needs, then builds your plan: every office to visit, in order, with deadlines, fees and the documents to bring. Each step is backed by a quote from an official page, and code has checked that the quote is really on that page.

Built in 23 hours for the **Swiss AI Weeks hackathon** by a team of four, on **Apertus**, the fully open Swiss language model.

---

## Why it's different

Moving within Canton Vaud means dealing with your old commune, your new commune, the cantonal migration service (SPOP), the vehicle office (SAN), dog registration and your health insurer. The rules are spread over a dozen websites, mostly in French, and which ones apply depends on you.

Chatbots can summarise all that. They can also invent a deadline with total confidence. CiviCH is built so that it can't:

| Who | Does what |
| --- | --- |
| 🤖 **Apertus proposes** | Reads your sentence and suggests facts: "from Morges", "has a dog". |
| 🙋 **You confirm** | A suggestion only counts once you tick or edit it. |
| 📐 **Rules decide** | A rules engine (plain code, no AI) decides which steps apply and in what order. The AI can't add, drop or reorder them. |
| ✍️ **Apertus explains** | Writes plain-language text, in English. |
| 🔍 **Sources prove** | Every quote is compared word for word with the official page. A quote that isn't there is removed, never "fixed". |

## What you get

- **A plan board** that fills in while you talk: "Before you move", moving day and "After you arrive", with due dates worked out from your move date. Steps that don't apply are listed under "Not needed for you", with the reason.
- **Steps from your communes' own websites.** CiviCH reads the official pages of the commune you leave and the one you join, live, and adds what they ask of you (for example "Announce your departure from Morges"), with the exact sentence and a link.
- **Honest labels on every card:**
  - **✓ Checked against the official rules:** decided by the rule set from your confirmed facts.
  - **✎ Generated from {commune}'s official pages · quotes verified:** written by Apertus from pages read for your plan.
  - **✎ AI-drafted · not rule-checked:** for procedures we have no rules for yet (citizenship, an ID card…). Drafted from official sites, with "Confirm with: {office}".
  - **⚠ Unverified · ask {office}:** when CiviCH can't decide, it says who to ask instead of guessing.
- **Privacy by design.** Your profile lives in your browser. The server stores nothing and logs no personal data. **Start over** wipes everything.

## Why open AI matters here

The hackathon asks what _public_ AI can do that private APIs can't. Our answer is that you can check how a plan was made. Apertus has open weights and runs at temperature 0, so the same input gives the same plan. The prompts are versioned files and the rules are a readable YAML pack with snapshots of their sources.

Next on the roadmap is a run record for every plan and a `civich replay` command, so that anyone can rebuild a plan and compare it ([#82](https://github.com/SwissAIWeeksFHFW/CiviCH/issues/82)).

## How a plan is built

```mermaid
flowchart TD
    A["1 · Understand the request<br/><i>Apertus</i>"] --> B["2 · Confirm the facts<br/><i>you</i>"]
    B --> C["3 · Decide the steps<br/><i>rules engine</i>"]
    C --> D["4 · Lay out the plan<br/><i>code</i>"]
    D --> E["5 · Read the commune websites<br/><i>code, safe fetcher</i>"]
    E --> F["6 · Write the commune steps<br/><i>Apertus</i>"]
    F --> G["7 · Check every quote<br/><i>code</i>"]
    D -. board appears .-> H(["Plan board"])
    G -. commune sections fill in .-> H
```

The plan streams to the browser piece by piece, so you see your steps as soon as the rules have decided them. [`ARCHITECTURE.md`](ARCHITECTURE.md) has the full design.

**Scope:** Canton Vaud. One rule set so far, `vd-moving` (moving within the canton); other procedures get the AI-drafted tier.

---

## Run it

### What you need

- **Node.js 22.12+**: check with `node -v`.
- **pnpm**: `npm install -g pnpm` (the version is pinned in `package.json`).

### Quick start: demo mode (no API key, no network)

```bash
git clone git@github.com:SwissAIWeeksFHFW/CiviCH.git
cd CiviCH
pnpm install
CIVICH_MOCK=1 pnpm dev
```

Open <http://localhost:3000> and type Giulia's sentence:

```text
I'm moving from Morges to Lausanne on 1 March with my dog, a B permit and a car
```

Demo mode replays recorded answers: Apertus calls from `fixtures/apertus/` and commune pages from `fixtures/web/`. Giulia's whole journey is recorded: her sentence, the two questions, her plan and the steps from Morges and Lausanne. Any other sentence gets "I can't reach Apertus right now" and a **Try the demo** button, never an invented answer.

No install at all? A static preview (demo data, no live AI) is published at <https://swissaiweeksfhfw.github.io/CiviCH/>.

### Live mode (real Apertus)

```bash
cp .env.example .env.local    # git-ignored, never commit it
```

Fill in `.env.local` from the team password manager:

| Variable | What it is |
| --- | --- |
| `APERTUS_BASE_URL` | OpenAI-compatible endpoint of the hosted Apertus API |
| `APERTUS_API_KEY` | The secret key, used only on the server |
| `APERTUS_MODEL` | The pinned model id |
| `CIVICH_CARD_KEY` | A random secret of at least 32 characters: `openssl rand -hex 32` |
| `CIVICH_PROVIDER_*` | Provider name, location and retention, shown in the trust line |

Then:

```bash
pnpm dev
```

Every variable is documented in [`.env.example`](.env.example) and checked by `lib/env.ts`. If something is missing, the server refuses to start and names the variable, never its value. Try any move within Vaud, or another procedure such as "I want to apply for Swiss citizenship".

### Commands

| Command | What it does |
| --- | --- |
| `pnpm dev` | Dev server on <http://localhost:3000> |
| `pnpm build` / `pnpm start` | Production build and server |
| `pnpm test` | Unit, schema and engine tests (Vitest) |
| `pnpm e2e` | Browser tests in demo mode (Playwright); run `pnpm exec playwright install chromium` once first |
| `pnpm lint` / `pnpm typecheck` | ESLint, and TypeScript in strict mode |
| `pnpm format` | Prettier |
| `pnpm probe:apertus` | Checks the live endpoint: tool calls, latency, determinism |
| `pnpm intake:giulia [url]` | Walks Giulia's intake against a running server; with `CIVICH_RECORD=1` it re-records the demo |

Before every push: `pnpm lint && pnpm typecheck && pnpm test`.

### Where things live

```text
app/                 Next.js app and API routes (/api/intake, /api/plan)
components/intake/   The conversation and its answer widgets
components/plan/     The plan board, step cards, commune and drafted sections
lib/apertus/         Apertus client, tools, versioned prompts, quote check
lib/engine/          The rules engine: pure functions, no AI, no I/O
lib/intake/          Turning a sentence into confirmed facts
lib/plan/            The plan stream: rules, commune steps, AI-drafted plans
lib/sources/         Safe fetching of commune and official websites
lib/retrieval/       Search over our official page snapshots
lib/schemas/         Shared Zod schemas: the contract between all parts
packs/vd-moving/     The rule set for moving within Vaud, with source snapshots
fixtures/            Recorded answers and pages for demo mode
e2e/                 Playwright tests
```

## Contributing

Read [`AGENTS.md`](AGENTS.md) first: team conventions, the non-negotiables (no personal data stored or logged, every fact confirmed, quotes checked verbatim) and the issue → branch → PR workflow. The design is in [`ARCHITECTURE.md`](ARCHITECTURE.md).
