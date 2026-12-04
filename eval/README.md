# Persona evaluation

Made-up residents we re-run the engine over, so a pack or rule change that
breaks a case shows up as a failing test rather than in the demo.

Each persona is one file, `eval/personas/<id>.json`, named after its `id`:

| Field | Meaning |
|---|---|
| `id` | kebab-case, same as the file name |
| `title` | the one line `eval/results.md` prints |
| `pack` | the pack to run (`vd-moving`, `vd-marriage`) |
| `covers` | why this persona is in the set: the case it exists to catch |
| `facts` | facts as the user would have them, including unconfirmed ones |
| `expected` | `included` / `excluded` / `undecidable`, listing **every** step of the pack |

`eval/persona.ts` holds the Zod schema and `loadPersonas()`. The schema lives
here rather than in `lib/schemas/` because it is not part of the contract
between tracks.

Rules for the set:

- **A persona lists every step of its pack.** A persona that forgets a step
  would score green while saying nothing, so the test refuses it.
- **Leave a fact out to expect `undecidable`.** That is how
  `elena-half-answered` checks that an unanswered fact leaves the step
  undecided instead of dropping it (non-negotiable 8).
- **An unconfirmed fact is not a fact.** `elena-half-answered` also carries a
  `confirmed: false` fact the engine must ignore (non-negotiable 3).
- **No real personal data**, ever: no e-mail, phone number or AVS number. The
  test asserts it, because personas get committed and printed.
- **Pair personas that differ on one fact.** `jonas-fiancee-abroad` and
  `lea-fiancee-ue` differ only on `fiance_abroad_non_eu`, so a rule that stops
  distinguishing third-country from EU/AELE fiancé-e-s fails one of them.

The set today, 10 personas over both packs:

| Persona | Pack | Case it covers |
|---|---|---|
| `giulia` | vd-moving | the demo: every conditional step on at once |
| `thomas-swiss-family` | vd-moving | Swiss, no permit step, school step applies |
| `aurelie-c-permit` | vd-moving | C permit is never renewed; departure is not Morges |
| `marc-two-other-communes` | vd-moving | neither commune is Morges or Lausanne: the generic cantonal path |
| `sofia-l-permit-dog` | vd-moving | an L permit also triggers the renewal |
| `karim-dog-outside-lausanne` | vd-moving | a dog moving somewhere other than Lausanne |
| `elena-half-answered` | vd-moving | unanswered and unconfirmed facts stay undecidable |
| `noemie-samir-vaud` | vd-marriage | the marriage pack's main path |
| `jonas-fiancee-abroad` | vd-marriage | prepared in Vaud, celebrated elsewhere, third-country fiancée |
| `lea-fiancee-ue` | vd-marriage | an EU/AELE fiancée, so no residence permit step |

`eval/personas.test.ts` runs the real engine (`evaluate`, `layout`,
`nextQuestions`) over every persona. `pnpm eval`, which turns these into
`eval/results.md`, is #93.
