# Status

Updated: 2026-12-24. Branch: `feat/eysen-workspace` on `nesyeklaf/pi-roam`.

**Now:** the owner tried phases 01 to 07 in a second Pi (`--pi workspace`, port 8800, run from this checkout, over Tailscale Serve). It
works, but the shell is the wrong way round and poor on a phone (D-027). The parts stay, the shell is designed anew. Pushed to
`nesyeklaf/pi-roam`, no pull request. The main Pi (1.10.0) is unchanged.

**Design:** first draft in the owner's local Doop, canvas `YM6a8C3oIP` ("Pi Roam · Spaces"): ten phone and three desktop frames, clickable.
It assumes answers the owner has not given yet: worktrees as spaces, terminals that belong to a space and stay private until shown.

**Next step:** settle the design with the owner, then the evidence pipeline (D-028), then the new shell.

| Phase | State |
| --- | --- |
| [00 Spike](phases/phase-00-spike.md) | done, approved |
| [01 Foundation](phases/phase-01-foundation.md) | done |
| [02 Context](phases/phase-02-context.md) | done |
| [03 Editor](phases/phase-03-editor.md) | done |
| [04 Terminal](phases/phase-04-terminal.md) | done |
| [05 Browser](phases/phase-05-browser.md) | done |
| [06 Knowledge](phases/phase-06-pkm.md) | done |
| [07 Intelligence](phases/phase-07-intelligence.md) | done |

## Resume in a fresh session

- Read this file, [ARCHITECTURE.md](ARCHITECTURE.md) and the active phase file. Then compare with `git status` and `git log`.
- The plugin is `apps/roam-workspace`. C0 to C3 are applied, one commit each.
- Plugin checks: `npm run check` in `apps/roam-workspace`; `npm test` (page tests, need `PI_ROAM_BROWSER_TESTS=1` and
  `CHROMIUM_BIN`); `npm run test:page` (component tests, green only in WSL).
- The plugin has its own packages (D-016): `npm ci --ignore-scripts` in its folder.
- `node_modules`, the package builds and the debug daemon are in the checkout.
- Node 26.15.1 is in `%LOCALAPPDATA%\Pi\install\pi-roam\<build>\node\bin`; put it first on `PATH`.
- Test only in a Pi of its own (`--pi` or `--dir`), never in the owner's running one.

## Open

- The existing test suite is red on Windows without our changes; it runs in WSL (D-011).
- **Owner:** C5 (D-014), a small core change so a mentioned secret is never read at all. Proposed, not needed to go on.
- Not measured: the browser stream over a slow or remote link.
- Not run with a real model: the context budget (scenario 2). Not tried by a person, on a real phone, or with the owner's own vault.
- Live runs get a home of their own, and a script never says yes to everything (phase 07, incident).
