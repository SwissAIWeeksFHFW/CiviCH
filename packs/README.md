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

**Points for the pack author (#63):**
- **Arrival deadline:** `vd-changement-adresse` (canton) says 8 days and in person. `lausanne-arrivee-*` says 14 days and online. Take the commune's page for Lausanne, or leave the step undecidable.
- **Departure from Morges:** `morges-depart-*` asks for the counter or a letter, but `vd-changement-adresse` lists Morges and Lausanne among the eDéménagement communes.
- **Permit renewal fees** are on `morges-renouvellement-permis`. The Lausanne arrival pages give no fee.
- **AMICUS:** the page carries a dated maintenance notice. Refresh it before the demo if its hash causes churn.
