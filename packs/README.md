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

The script fails on a 404 or near-empty page. Each set has a `sources.test.ts` that checks that every entry has a snapshot with a matching hash and that no snapshot is left unlisted. After a refresh, re-run `pnpm test`: quotes in `fixtures/` and the pack must still match.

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

## `vd-citizenship` sources (fetched 2026-12-04, #77)

A **source-only set**: official pages for Swiss naturalisation in Vaud, with no
`pack.yaml` and no rules. It grounds the AI-drafted tier (ARCHITECTURE.md
section 8): `draft_plan` writes cards from these snapshots, every card says
"Confirm with: {office}", and the whole board is labelled **AI-drafted · not
rule-checked**. Nothing here decides a step.

| Topic | Sources |
|---|---|
| Overview | `chch-naturalisation` |
| Federal conditions (SEM) | `sem-comment-devenir-suisse`, `sem-acquerir-nationalite`, `sem-faq-nationalite` |
| Canton Vaud procedure | `vd-naturalisation-prestation` |
| Commune of Lausanne | `lausanne-bureau-naturalisations`, `lausanne-naturalisation` |

Loaded with `loadSourceSet("vd-citizenship")` (`lib/engine/load-source-set.ts`),
which parses `sources.json` with `SourceSchema`, verifies each snapshot's
sha256 the same way `loadPack` does, and returns a `setHash` built like a
pack's `packHash` so a run record can pin which evidence a drafted plan was
written from. Being un-ruled does not make it unverified: a drifted snapshot
fails to load here too.

The id is `vd-citizenship`, not ARCHITECTURE.md section 8's `citizenship/`: it
keeps the canton prefix of `vd-moving` and satisfies `PackIdSchema`.

**Not included: `vd.ch/.../demande-de-naturalisation-ordinaire`.** It looks like
the page to cite, but its conditions sit in accordions that the browser fills
in with JavaScript, so the HTML holds only the headings (no "dix ans", no "B1",
no "VOSTRA" — checked against the served HTML). A snapshot of headings is worse
than no snapshot: quotes about residence years or French level would fail the
quote check, and a model is tempted to stitch across the gaps.
`vd-naturalisation-prestation` carries the same conditions, the fees and the
document list in full. Re-add the other page only if the content ever lands in
the HTML.

## `vd-marriage` sources and pack (fetched 2026-12-04, #64)

The second rule-checked pack, deliberately smaller than `vd-moving`: 9 steps
around one appointment chain (open the preparatory procedure → close it →
celebrate), plus what follows the wedding. The état civil of Vaud is a single
cantonal office since late 2022, so there is no commune-by-commune branch.

**Scope: weddings celebrated in Switzerland.** `wedding_canton` offers `vaud`
and `other_canton` only. The sources describe a wedding abroad in outline —
"une procédure spéciale", a possible certificat de capacité matrimoniale, the
foreign office — with no sequence, no fees and no document list. Offering the
option would have put the whole Vaud chain on the board with a Vaud office
attached, which is a confident wrong answer; that case belongs to the
AI-drafted tier (non-negotiable 8).

| Topic | Sources |
|---|---|
| Overview | `chch-mariage`, `chch-regimes-matrimoniaux` |
| Preparatory procedure | `vd-mariage`, `vd-ppm-suisses`, `vd-ppm-etrangers` |
| Procedure in detail | `vd-mariage-informations-complementaires` |
| Office | `vd-etat-civil-adresse` |
| Fiancé living abroad (SPOP) | `vd-sejour-en-vue-de-mariage` |

Choices made where the sources say nothing or disagree:
- **Anchor `wedding_date`, and only one step carries a deadline.**
  `celebrate_wedding` is due on the day itself. Nothing else has one, because
  **every other date in these sources is an earliest date, not a due date**,
  and `DeadlineSchema` can only say "due by":
  - "la célébration du mariage peut avoir lieu au plus tard 3 mois **après** la
    clôture de la procédure préparatoire" bounds the *closure* from below: it
    must happen no earlier than 3 months before the wedding. Encoding it as
    `days: -90` (as v0.1.0 of this pack did) inverts it and tells the couple to
    close early — which expires the procedure before the ceremony. It is a
    subtask of `close_ppm` instead, and `pack.test.ts` asserts that the step has
    no deadline, so the inversion cannot come back.
  - "Prochaines disponibilités dans 2 mois" is appointment availability, not a
    legal limit, and "au plus tôt 1 an avant" is explicitly an earliest date.
    Both are subtasks.

  A "not before" date on the board needs `DeadlineSchema` to express it, which
  is a `lib/schemas/` change and so its own PR.
- **Fee.** `FeeSchema` holds one amount, so `open_ppm` carries `chf: 250` with
  the range "entre CHF 250.– et CHF 500.–" and the possible extra costs in the
  note. The wedding itself has no fee field: the amount is "indiqué dans la
  convocation" and no page gives it. The CHF 75 no-show charge is a subtask of
  `close_ppm`, not a fee.
- **No documents on `open_ppm`.** Both the cantonal and the ch.ch page say the
  office tells you which documents to produce without listing them; the lists
  live in PDF forms, which are not snapshotted. The field stays empty rather
  than guessed.
- **`pre_reserve_date` keys on `both_swiss`.** The source restricts
  pre-reservation to "personnes de nationalité suisse ou déjà enregistrées dans
  le registre informatisé de l'état civil"; the second half would need a fact
  nobody can answer about themselves, so the rule uses nationality and the
  register alternative is a subtask.
- **After the wedding the sources conflict.** ch.ch tells you to notify the
  commune; the cantonal page says the commune, the OFS and the AVS are informed
  automatically. `notify_after_marriage` lists the ones you must do yourself
  and states the automatic ones as a subtask, citing both pages.

Two rules are narrower than they look, both because a card must not state an
authority or a document list that its source does not cover:

- **The celebration is two steps, not one.** `celebrate_in_vaud` and
  `celebrate_other_canton` differ only in their office: a couple marrying in
  Geneva must not be sent to Avenue de Sévelin. The office for the second comes
  from the rule (`chosen_canton_etat_civil`, "Office de l'état civil du lieu
  choisi"), and that step also waits on `authorise_other_canton`, since the
  authorisation is handed over at the closure. Exactly one of the two is ever
  included, which `pack.test.ts` asserts.
- **`residence_permit_for_marriage` is for third-country nationals only.** Its
  one snapshot is filed under "types de séjour **Etats tiers**", so the fact is
  `fiance_abroad_non_eu` and both its question and its `why` say "hors
  UE/AELE". The wider question would have put a six-document list on an
  EU/AELE fiancé-e's board that no source supports.

One ordering constraint is not in the sources but follows from them: both
celebration steps come after `residence_permit_for_marriage`, because a
fiancé-e who needs a permit has to be allowed into the country before the
ceremony. `layout` drops the edge when the permit step is excluded, so it costs
nothing for couples already in Switzerland.

**Known limit:** `open_ppm` renders as "CHF 250" for a fee that is "entre
250 fr. et 500 fr.", because `FeeSchema` holds one amount. The range is in the
note, but the headline figure is the lower bound. A range needs a
`lib/schemas/` change, tracked in #151.

`packs/vd-marriage/pack.test.ts` runs the real engine (`evaluate`, `layout`,
`nextQuestions`) over the persona Noémie & Samir, checks the status of all 9
steps, the ceremony date, that `close_ppm` has no due date and states its window
as a subtask, the order of the appointment chain, that the permit comes before
the ceremony, that the celebration step names the chosen canton's office and
happens exactly once, that the permit is asked of a third-country fiancé-e only,
and that a set of facts with gaps leaves the dependent steps **undecidable**
instead of dropping them.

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
