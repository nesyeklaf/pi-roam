# Phase 03: editor and explorer

Status: not started. Outline.

## Work

- [ ] New exact dependencies `@codemirror/search`, `@codemirror/merge` and language packages; lockfile reviewed
- [ ] CodeMirror in a shadow root; buffers, tabs, splits, cursor and scroll kept
- [ ] Server object for read and compare-and-set save, checked with `placeAccess` and `reachablePath`; encoding and line ends kept
- [ ] Unsaved buffers survive a reload
- [ ] Explorer: tree, Git status, updates from the `afterTool` hook at once and from polling
- [ ] Three-way merge, conflict view, added lines marked, deletions in the diff
- [ ] Follow Agent, off by default; no focus change while off
- [ ] Ask Pi, Refactor, Explain, Fix with the live selection
- [ ] Extension hook for language servers

## Proof

Unsaved edit, then an agent edit of the same file: once in another place (merged), once in the same line (conflict view), once
with a delete by the agent. The typed text is there in each case, and saving never overwrites the newer file.

## Exit

- [ ] `npm run check` passes, new tests pass, no new failures in the existing suite (basis: decision 3 of phase 00)
- [ ] Checked live in a running Pi (`--pi workspace`), at desktop and phone width
- [ ] This file, STATUS, ARCHITECTURE and DECISIONS updated, work committed

## Evidence

None yet.
