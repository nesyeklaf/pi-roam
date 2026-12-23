# Phase 02: Universal Context Layer

Status: in progress. The policy and its gate are built and tested; C2 is applied. The rest is open.

## Work

- [ ] `workspace://` parser and formatter as a tagged union; property tests for the round trip, hostile input refused
- [ ] Resolver, opener and snapshot per surface; unknown or gone targets say so
- [ ] Shared `local` state per session and person, with a server-side size limit
- [ ] Awareness section, at most 2 KB; no file, page or terminal text
- [x] C2, the composer's `context` slot (core change, own commit, own test)
- [ ] Context Bar: shows exactly what is sent, add, remove, drop
- [ ] Mention types with sources for the `@` groups
- [x] Policy engine, gate over Pi's own tools, approval request (`context/policy.ts`, `context/gate.ts`)
- [ ] Policy settings page: written, not looked at in a running Pi yet
- [x] Path checks after links are resolved, case-insensitive, alternate data streams and 8.3 names refused
- [ ] Untrusted block with escaped delimiters; event bus; base search in Ctrl+K
- [ ] Clicking a reference focuses its surface; a `SessionSideProvider` in our app

## Proof

The recorded model request holds the map only, then the full item after an attachment or a tool call. `.env` is refused by
`read`, by `@` and by a `workspace://file` reference. A write waits for approval in Chat Mode too.

## Exit

- [ ] `npm run check` passes, new tests pass, no new failures in the existing suite (basis: decision 3 of phase 00)
- [ ] Checked live in a running Pi (`--pi workspace`), at desktop and phone width
- [ ] This file, STATUS, ARCHITECTURE and DECISIONS updated, work committed

## Evidence

| Check, 2026-12-23 | Result |
| --- | --- |
| `test/gate.test.ts`, Windows, real server, session workers and tools, scripted model that records its requests | 7 of 7. A write parks, then happens, is declined, or goes on once the rules allow it. `.env` refused by name, through a link and from a script. A destructive command asks. A mentioned `.env` is in none of the model's requests. Counter-check: without the policy the same mention reaches the model three times |
| `test/policy.test.ts` | 45 of 45, pure |
| `composer-context.test.tsx` (C2) with the existing composer tests, WSL | 104 passed, 0 failed, 10 skipped |

## Known limits of the gate

- Commands are judged by their text. A shell can read any file the person can, for example with a path built at run time.
- A link swapped between the check and the tool's own read is not caught.
- Pi Roam reads a mentioned file before any hook runs. So a mentioned secret stays in the session's own store on this machine,
  and a mention of a link to a secret is judged by the link's name only. See D-014.
