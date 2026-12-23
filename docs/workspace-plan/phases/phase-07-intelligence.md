# Phase 07: search and orchestration

Status: not started. Outline.

## Work

- [ ] One search over files, tabs, snapshots, terminals, notes and chats, for Ctrl+K and `workspace.search`
- [ ] Embedding provider interface; try a local model, else document the full-text and graph fallback
- [ ] Complete the tools: inspect, search, open, focus, layout, browser, editor, terminal, knowledge
- [ ] Orchestration: one request prepares a debugging workspace, each acting step through the policy

## Proof

All six acceptance scenarios again, in one running Pi. The cross-surface debugging flow also with a real model, because a scripted
one cannot show that the agent chooses the right context itself. That needs a signed-in provider in the test Pi.

## Exit

- [ ] `npm run check` passes, new tests pass, no new failures in the existing suite (basis: decision 3 of phase 00)
- [ ] Checked live in a running Pi (`--pi workspace`), at desktop and phone width
- [ ] This file, STATUS, ARCHITECTURE and DECISIONS updated, work committed

## Evidence

None yet.
