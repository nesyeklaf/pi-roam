# Phase 02: Universal Context Layer

Status: not started. Outline.

## Work

- [ ] `workspace://` parser and formatter as a tagged union; property tests for the round trip, hostile input refused
- [ ] Resolver, opener and snapshot per surface; unknown or gone targets say so
- [ ] Shared `local` state per session and person, with a server-side size limit
- [ ] Awareness section, at most 2 KB; no file, page or terminal text
- [ ] C2, Context Bar: shows exactly what is sent, add, remove, drop
- [ ] Mention types with sources for the `@` groups
- [ ] Policy engine, project settings, gate over Pi's own tools, approval request
- [ ] Path checks after links are resolved, case-insensitive on Windows, alternate data streams and 8.3 names refused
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

None yet.
