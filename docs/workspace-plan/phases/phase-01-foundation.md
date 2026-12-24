# Phase 01: shell and layouts

Status: done.

## Work

- [x] `apps/roam-workspace`: manifest, package, type check, test scripts; loads in a dev Pi
- [x] C0 and C1 as separate commits
- [x] App `eysen.workspace.app` with Workspace and Review modes; a switch to and from the Coding app that keeps the session
- [x] Surface registry (`contract.web.ts`, `Surfaces`): id, title, icon, component, `piece`. Opening by reference comes with
      the references in phase 02
- [x] Grid on `PaneLayout`, stored per project; an unreadable stored layout falls back to the preset
- [x] Presets Development, Research, Debugging, Knowledge; save under a name, delete, reset. No rename: save under the new
      name and delete the old one
- [x] Review Mode around the existing Changes pane from `SessionParts`
- [x] Commands for the modes, the presets and "Maximize pane"
- [x] Surfaces not built yet are absent, never a placeholder. So Research and Knowledge hold only existing views until
      phases 05 and 06 add theirs

## Files

`core/layout.ts` (the arrangement and its changes), `core/presets.ts`, `core/project-layouts.ts` (stored form),
`core/use-arrangement.ts`, `core/workspace-app.tsx`, `core/layout-menu.tsx`, `core/mode-switch.tsx`, `core/surfaces.ts`,
`surfaces/chat.tsx`, `surfaces/thing.tsx`.

## Exit

- [x] `npm run check` at the root and in `apps/roam-workspace` pass (the root check does not cover the new package)
- [x] New tests pass
- [x] Checked live in a running Pi, at 1500x950 and 390x844
- [x] Existing suite compared by name with its baseline in WSL. Two failures were ours alone: `assert-operands` (our tests, fixed)
      and `place-picker`. `place-picker` measured on 2026-12-24: 40 runs with our changes and 40 without, side by side, none failed. The 3 failures seen before came while the machine ran other suites. In all 3 of 57 with, 0 of 53 without: no sign that our changes cause it, and no proof that they don't
- [x] This file, STATUS, ARCHITECTURE and DECISIONS updated, work committed

## Evidence

2026-12-23.

| Check | Result |
| --- | --- |
| `test/modes.test.ts`, Windows, real server and Chrome | 3 of 3. A `bash` call keeps running through Workspace, Review, Chat, Workspace; same messages, same unsent draft; its end arrives. Layout kept over a reload; save, restore, reset, maximize. Phone: one pane at a time, nothing overflows |
| `test/layout.test.tsx`, WSL | 17 of 17. Red on Windows: the component test stage fails every case on the SSH plugin's start error there |
| Live Pi on Windows (`--dir`, port 4871) with a scripted model | Chat, Workspace, Review, Workspace, Debugging preset, `restart`, phone: same conversation and draft each time, the layout is back after the restart, Review shows a real Git diff |

Baseline, unmodified `a8cc617345` in WSL: 12,900 tests, 12,845 passed, 14 failed, the rest skipped. The failures are in
`install-pieces`, `mcp/files-page`, `prompt/agents-files-session` and `coding/requests-cards`.

Not checked: keyboard moves of panes and dragging them (Pi Roam's own `PaneLayout` behaviour, not tested again here); the saved
layouts' menu at phone width; two people in one session.

## Known limits

- Layouts are in the browser's storage (D-013): another browser, device or address of the same Pi starts with the preset.
- Pi Roam's own Changes pane writes a page warning (`reads "comments" but never uses it`) while a repository loads. Our page
  tests leave out that one line.
