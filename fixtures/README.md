<!-- Co-authored-by: Claude Code <noreply@anthropic.com> -->

# Fixtures

Hand-written data that the UI tracks build against until the API streams real plans. `fixtures.test.ts` checks both files against `@/lib/schemas`.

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

- **Real:** every quote is copied word for word from the official page it cites (ch.ch, post.ch, vd.ch, lausanne.ch), fetched on 2026-12-04. Each `sha256` is the hash of that page's plain text as we extracted it.
- **Placeholder:** `cacheKey`, `mac`, the prompt hash and the pack hash, plus `structureHash` and the card hashes, which aren't computed with the canonical JSON from `lib/run-record`. The model provider is `"fixture"`.
- The source snapshots themselves land with #62 (`packs/vd-moving/sources/`). When they do, re-check the quotes against them and update the `sha256` values.
- Step titles, fees and offices are not part of `PlanResult`; they come from the pack (#63) or the `layout_ready` event's `titles`.

## `questions.json`

One `Question` per answer widget: `boolean` (yes/no), `choice`, `date`, `municipality` (commune) and `text`.
