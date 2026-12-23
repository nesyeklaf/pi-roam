# Phase 02: Universal Context Layer

Status: built and checked live. Open: the existing suite's comparison (see Exit), and the items marked open below.

## Work

- [x] `workspace://` parser and formatter as a tagged union (`context/uri.ts`): file with lines, changes, snapshot. Each later
      surface adds its own kind (terminal in phase 04, page in 05, note in 06)
- [x] Resolver and snapshot (`context/read-ref.ts`, `context/ref-worker.ts`, `context/snapshots.ts`), opener (`context/ref-web.tsx`);
      unknown or gone targets say so
- [x] Awareness: the state's text goes with a message when it changed (D-015), at most 2,000 characters; no content
- [x] C2, the composer's `context` slot (core change, own commit, own test)
- [x] Context Bar: shows exactly what is sent, add, remove, live or snapshot. A file dragged from the tree lands in the message
      as a chip, by Pi Roam's own drop zone; the bar itself takes no drop
- [x] The workspace's group in the `@` list beside Pi Roam's own (files, terminals, things, people)
- [x] Policy engine, gate over Pi's own tools, approval request (`context/policy.ts`, `context/gate.ts`), settings page
- [x] Path checks after links are resolved, case-insensitive, alternate data streams and 8.3 names refused
- [x] A snapshot's text can't end its block; it is marked as data
- [x] Search workspace in Ctrl+K (`context/search.tsx`): views, and every `@` source seen from the session
- [x] An address in an answer opens its target; the app gives its views `SessionSideProvider`
- [ ] The agent's `workspace.read` exists. Server-side live state for `workspace.inspect` comes with that tool in phase 07 (D-015)
- [ ] Event bus: moved to phase 03, where its first user is (an agent's edit reaching the editor). Nothing here needs one

## Proof

The recorded model request holds the map only, then the full item after an attachment or a tool call. `.env` is refused by
`read`, by `@` and by a `workspace://file` reference. A write waits for approval in Chat Mode too. All shown, see Evidence.

## Exit

- [ ] `npm run check` passes, new tests pass, no new failures in the existing suite (basis: decision 3 of phase 00)
- [x] Checked live in a running Pi (`--pi workspace`), at desktop and phone width
- [x] This file, STATUS, ARCHITECTURE and DECISIONS updated, work committed

## Evidence

| Check, 2026-12-23 | Result |
| --- | --- |
| `test/gate.test.ts`, Windows, real server, session workers and tools, scripted model that records its requests | 7 of 7. A write parks, then happens, is declined, or goes on once the rules allow it. `.env` refused by name, through a link and from a script. A destructive command asks. A mentioned `.env` is in none of the model's requests. Counter-check: without the policy the same mention reaches the model three times |
| `test/policy.test.ts` | 45 of 45, pure |
| `composer-context.test.tsx` (C2) with the existing composer tests, WSL | 104 passed, 0 failed, 10 skipped |

| `test/refs.test.ts`, same setup | 6 of 6. Live gives address and size only; a snapshot reads the same after the file changed; the agent reads lines and the diff; a secret is refused by name, escaped, through a link and by its full path, with and without the policy; `</mention>` in a file stays text |
| `test/uri.test.ts` | round trip of fixed and 2,000 generated paths, 22 hostile addresses refused |
| `test/context-bar.test.ts`, Windows, Chrome | 4 of 4. What shows goes, once; kept over a mode switch and a reload; `@` and Ctrl+K leave out what does not match; a phone wraps without overflow |
| Live Pi on Windows, 2026-12-24 | In Chat Mode a write waits on a card with the file and its text; switching "Change files" on in the settings lets the parked write go; the rule is there after a restart; an address in the answer opens the file. Settings page at 1500 and 390 wide |

Found and fixed on the way: Ctrl+K and `@` listed entries that do not match; an address arriving word by word was never made a link;
the live or snapshot switch had no box, so no focus outline.

## Known limits of the gate

- A link in an answer works in the workspace's chat only: in Chat Mode it stays code, as Pi Roam draws it.
- Commands are judged by their text. A shell can read any file the person can, for example with a path built at run time.
- A link swapped between the check and the tool's own read is not caught.
- Pi Roam reads a mentioned file before any hook runs. So a mentioned secret stays in the session's own store on this machine,
  and a mention of a link to a secret is judged by the link's name only. See D-014.
