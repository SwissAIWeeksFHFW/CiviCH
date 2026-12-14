<!-- Title = Conventional Commit subject: <type>(<scope>)!: <subject>, imperative, lowercase,
     no trailing period, ≤ 50 characters (e.g. "feat(intake): add canton picker widget").
     It becomes the squash commit on main. Labels: same type:*, area:*, priority:* as the issue
     (docs PRs also "documentation"). See AGENTS.md "Branches & commits". -->

<!-- One or two sentences: what this PR does and which user story it belongs to. -->

Closes #   <!-- or Refs # if it only partly addresses the issue -->

## Changes
<!-- The main changes, grouped by class or screen. Say why when it isn't obvious.
     If something differs from the issue, say so in bold and update the issue. -->
-

## For the team
<!-- What others need to know: new fakes or helpers to reuse, conventions, known conflicts
     with other open PRs, what is left for a later PR. Write "Nothing" if there's nothing. -->
-

## Status of the definition of done
<!-- Copy the issue's checklist and tick what this PR does. -->
- [ ]

## Testing
<!-- Which tests were added (Vitest unit, Playwright e2e) and what they cover.
     Screenshots or a short video for UI changes. -->
-

`pnpm lint && pnpm typecheck && pnpm test` passes locally.

## AI usage
<!-- Name the AI tools you used, and confirm you have reviewed every line. Per-file headers and commit trailers are optional (see AGENTS.md section 6). -->
Implemented with AI. Reviewed by me.