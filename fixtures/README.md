<!-- Co-authored-by: Claude Code <noreply@anthropic.com> -->

# Fixtures

Hand-written data that the UI tracks build against until the API streams real plans. `fixtures.test.ts` checks both files against `@/lib/schemas`, and checks the plan's `details` against `packs/vd-moving`.

## `giulia-plan.json`

A `PlanResult` for the demo persona: Giulia (Italian, B permit) moves from **Morges to Lausanne on 1 March 2027** with a dog and a car and no children.

| Step | Status | Board |
|---|---|---|
| `forward_mail` | included | Before you move · due 23 Feb |
| `health_insurer` | included | Before you move, parallel |
| `deregister_morges` | included | Before you move, parallel → arrow to `register_lausanne` |
| `register_lausanne` | included | After you arrive · due 15 Mar |
| `renew_permit` | **undecidable** (permit expiry date unknown) | After you arrive, ⚠ Unverified |
| `update_vehicle` | included | After you arrive, parallel · due 15 Mar |
| `register_dog` | included | After you arrive, parallel · due 16 Mar |
| `enrol_school` | **excluded** (no children) | "Not needed for you" |

What is real and what is a placeholder:

- **Real:** every quote is copied word for word from a snapshot in `packs/vd-moving/sources/`, and each evidence `sha256` is that snapshot's hash. `fixtures.test.ts` checks both.
- **Placeholder:** `cacheKey`, `mac`, the prompt hash and the pack hash, plus `structureHash` and the card hashes, which aren't computed with the canonical JSON from `lib/run-record`. The model provider is `"fixture"`.
- When a snapshot is re-fetched, its hash changes: update the matching `sha256` values here (the test tells you which).
- **Step details** (title, fee, how, office, documents, subtasks and cited sources) are in `details`, copied from `packs/vd-moving` for every step the plan decides (#141). They replace the old `giulia-steps.json`. When the pack changes, update `details` (the test shows the diff).

## `questions.json`

One `Question` per answer widget: `boolean` (yes/no), `choice`, `date`, `municipality` (commune) and `text`.
