<!-- Co-authored-by: Claude Code <noreply@anthropic.com> -->

# Recorded Apertus responses

With `CIVICH_MOCK=1`, the Apertus client answers from these files instead of the network (ARCHITECTURE.md §7). Each file is `<hash>.json`, where the hash is `requestHash(request)`: the sha256 of the canonical JSON of the chat request, without the model id. A request with no recording fails with `apertus_unavailable` and names its hash.

Each file holds `requestHash`, the day it was `recorded`, the `request` and the `response` as the client parsed it (no headers). In the stored request, every image (or other non-text part) is replaced by `{ type, sha256 }`: document bytes never reach this folder, and the hash is computed on that redacted form, so a request with the same image still replays. `fixtures/apertus.test.ts` checks that every file parses and is filed under its request's hash.

## Recording

1. In `.env.local`, set the live Apertus variables and `CIVICH_RECORD=1` (refused with `CIVICH_MOCK=1` and in production).
2. Run `pnpm dev` and go through the scripted demo with the **Giulia persona only**: a recording holds the whole text prompt, including facts, so it must never contain real personal data (AGENTS.md §6). Uploads are stored as a hash only, but use the sample permit anyway.
3. Commit the new files. Unset `CIVICH_RECORD` afterwards.

A changed prompt, tool schema, fact or setting changes the hash, so the old recording is no longer used: record the step again and delete the stale file.

### Giulia's intake

`pnpm intake:giulia [url]` (default `http://localhost:3000`) posts the scripted intake turns to `/api/intake`: her opening sentence (`classify_request`), two answers typed into the chat (`record_fact`: children, nationality) and widget answers for the rest, until the intake is done. It prints fact ids only.

- Against a server started with `CIVICH_RECORD=1`, it records those three calls.
- Against a server started with `CIVICH_MOCK=1`, it checks they still replay. `app/api/intake/route-giulia.test.ts` checks the same in `pnpm test`.

The classification prompt lists the facts of **every** pack in `packs/`, so changing any pack's facts or title (not only `vd-moving`) makes the `classify_request` recording stale. Re-record it in the same PR:

1. Start the server with `CIVICH_RECORD=1`, run `pnpm intake:giulia`, and stop the server.
2. Delete the recording each new file replaces: the one for the same tool call with an older `recorded` date. Tests don't catch a stale file, because it still matches its own hash.
