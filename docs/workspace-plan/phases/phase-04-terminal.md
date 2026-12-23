# Phase 04: terminal multiplexer

Status: not started. Outline.

## Work

- [ ] C3: list, open, close and output read for our plugin
- [ ] Settle C4: prompt marks for PowerShell and bash; other shells offer the whole output only
- [ ] Splits, groups, drag, zoom, keyboard, stored layout
- [ ] Agent and shared terminals told apart; state, exit code, notice at the end or failure
- [ ] Search in the output; `workspace://terminal/<id>`, `/command/<n>`, last error
- [ ] Terminal output reaches the model as untrusted data

## Proof

Four terminals in a grid survive a reload and a server restart. A failing command gives a notice and a reference that opens it.

## Exit

- [ ] `npm run check` passes, new tests pass, no new failures in the existing suite (basis: decision 3 of phase 00)
- [ ] Checked live in a running Pi (`--pi workspace`), at desktop and phone width
- [ ] This file, STATUS, ARCHITECTURE and DECISIONS updated, work committed

## Evidence

None yet.
