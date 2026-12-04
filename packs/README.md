<!-- Co-authored-by: Claude Code <noreply@anthropic.com> -->

# Procedure packs

Each pack lives in `packs/<pack-id>/`: the pack itself (`pack.yaml`, from #63), its official sources (`sources.json`) and their text snapshots (`sources/<id>.txt`). Track D owns this folder.

## Sources and snapshots

`sources.json` lists every official page a pack may cite, in the pack `Source` shape (`id`, `title`, `publisher`, `url`, `fetched`, `snapshot`, `sha256`), so the entries can go straight into `pack.yaml`. A snapshot is the main text of the page (the `<main>` element, one line per block, HTML entities decoded, Unicode NFC). `sha256` is the hash of the snapshot file's bytes.

Snapshots are never edited by hand. To add a source, add its `id`, `title`, `publisher` and `url` to `sources.json` and fetch it. To refresh one, fetch it again:

```bash
node packs/snapshot-sources.mjs vd-moving            # all sources
node packs/snapshot-sources.mjs vd-moving <id> ...   # only these
```

The script fails on a 404 or near-empty page. `packs/vd-moving/sources.test.ts` checks that every entry has a snapshot with a matching hash and that no snapshot is left unlisted. After a refresh, re-run `pnpm test`: quotes in `fixtures/` and the pack must still match.

## `vd-moving` sources (fetched 2026-12-04)

| Topic | Sources |
|---|---|
| Overview | `chch-checklist-demenagement`, `chch-annonce-depart-arrivee`, `chch-etrangers-demenager` |
| Contrôle des habitants (canton) | `vd-obligation-de-se-declarer`, `vd-changement-adresse`, `vd-edemenagement` |
| Leaving Morges | `morges-depart-etrangers`, `morges-depart-suisses`, `morges-renouvellement-permis` |
| Arriving in Lausanne | `lausanne-arrivee-ue-aele`, `lausanne-arrivee-etats-tiers`, `lausanne-arrivee-suisses` |
| Permits (SPOP) | `vd-spop-arrivee-autre-canton-ue-aele` |
| Car (SAN) | `vd-san-changement-adresse`, `vd-san-permis-circulation` |
| Dog | `lausanne-enregistrement-chiens`, `lausanne-impot-chiens-faq`, `amicus` (German) |
| Mail | `post-reexpedition` |

Health insurance is covered only by the ch.ch checklist ("Informez de votre changement d'adresse : … votre caisse-maladie …"). No official page states a deadline for it.

## `vd-moving` pack (`pack.yaml`, #63)

12 steps for a move within Vaud, written for the Morges → Lausanne demo. `packs/vd-moving/pack.test.ts` loads it with `loadPack`, checks that every step cites a source, and checks the rule results for Giulia against `fixtures/giulia-plan.json`. `versions.json` maps each pack version to its `packHash`. Bump `version` and add an entry whenever steps, rules or sources change.

Choices made where the sources disagree or say nothing:
- **Arrival deadline:** for Lausanne, the commune's 14 days (`lausanne-arrivee-*`). For other communes, the canton's 8 days in person (`vd-changement-adresse`).
- **Leaving Morges:** no deadline, because LCH art. 6 says "sans délai". The step offers the counter, a letter or eDéménagement, since the canton lists Morges among eDéménagement communes.
- **No fee** for registering in Lausanne or renewing a permit: Lausanne's pages give none, and Morges's fee table applies to Morges. **No deadline** for the health insurer or the school. **No deadline** for mail forwarding either: the Post asks for "quatre jours ouvrables", which a calendar-day deadline cannot express. It is listed as a subtask instead.
- **Permit renewal** applies to B and L permits that expire within 3 months (`permit_expires_soon`), from `vd-edemenagement`.
- **AMICUS:** the page carries a dated maintenance notice. Refresh it before the demo if its hash causes churn.

## Reporting a content error

A wrong fee, deadline, document, office or quote is reported with the
**Content error report** form
(`.github/ISSUE_TEMPLATE/content_error.yml`), which lands labelled
`type:bug` + `area:knowledge-rules`. The board's "Report an error" button on a
card (#91) opens that form pre-filled from the query string; the field ids
double as the parameter names:

| Parameter | Value |
|---|---|
| `pack` | pack id, e.g. `vd-moving` |
| `pack-version` | the pack `version` the plan ran on |
| `step` | step id, e.g. `register_lausanne` |
| `field` | which part is wrong: deadline, fee, document, office, subtask, quote |
| `source` | the source id quoted under "How we know" |
| `problem`, `suggestion`, `context` | free text, optional for the last two |

Only `input` and `textarea` fields can be pre-filled this way, which is why
the form has no dropdowns or checkboxes. Fixing a report means re-fetching the
source and re-hashing it, never editing a snapshot by hand.
