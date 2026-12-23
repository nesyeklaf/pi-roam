# Phase 01: shell and layouts

Status: not started. Outline.

## Work

- [ ] `apps/roam-workspace`: manifest, package, type check, test scripts; loads in a dev Pi
- [ ] C0 and C1 as separate commits
- [ ] App `eysen.workspace.app` with Workspace and Review modes; a switch to and from the Coding app that keeps the session
- [ ] Surface registry: id, title, icon, component, `piece` parse and format, `open(reference)`
- [ ] Grid on `PaneLayout`, stored per project and person; an unreadable stored layout falls back to the preset
- [ ] Presets Development, Research, Debugging, Knowledge; save, rename, reset
- [ ] Review Mode around the existing Changes pane from `SessionParts`
- [ ] Commands with changeable keys; surfaces not built yet are absent, never a placeholder

## Proof

Chat, Workspace, Review, Chat in one session while a run is going: same entries, same draft, run not interrupted.
Layout survives a reload and a server restart.

## Exit

- [ ] `npm run check` passes, new tests pass, no new failures in the existing suite (basis: decision 3 of phase 00)
- [ ] Checked live in a running Pi (`--pi workspace`), at desktop and phone width
- [ ] This file, STATUS, ARCHITECTURE and DECISIONS updated, work committed

## Evidence

None yet.
