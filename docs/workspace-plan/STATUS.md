# Status

Updated: 2026-12-24. Branch: `feat/eysen-workspace`, local only.

**Now:** phases 01 to 03 are built and checked live. One test of the existing suite, `place-picker`, is being measured against the
baseline before the three are closed.
**Next step:** read that measurement, then phase 04 (terminals), starting with C3.

| Phase | State |
| --- | --- |
| [00 Spike](phases/phase-00-spike.md) | done, approved |
| [01 Foundation](phases/phase-01-foundation.md) | built, suite comparison open |
| [02 Context](phases/phase-02-context.md) | built, suite comparison open |
| [03 Editor](phases/phase-03-editor.md) | built, suite comparison open |
| [04 Terminal](phases/phase-04-terminal.md) | not started |
| [05 Browser](phases/phase-05-browser.md) | not started |
| [06 Knowledge](phases/phase-06-pkm.md) | not started |
| [07 Intelligence](phases/phase-07-intelligence.md) | not started |

## Resume in a fresh session

- Read this file, [ARCHITECTURE.md](ARCHITECTURE.md) and the active phase file. Then compare with `git status` and `git log`.
- The plugin is `apps/roam-workspace`. C0, C1 and C2 are applied, one commit each.
- Plugin checks: `npm run check` in `apps/roam-workspace`; `npm test` (page tests, need `PI_ROAM_BROWSER_TESTS=1` and
  `CHROMIUM_BIN`); `npm run test:page` (component tests, green only in WSL).
- The plugin has its own packages (D-016): `npm ci --ignore-scripts` in its folder.
- `node_modules`, the package builds and the debug daemon are in the checkout.
- Node 26.15.1 is in `%LOCALAPPDATA%\Pi\install\pi-roam\<build>\node\bin`; put it first on `PATH`.
- Test only in a Pi of its own (`--pi` or `--dir`), never in the owner's running one.

## Open

- `place-picker` (existing test, start screen on a phone): the command menu once did not close. 3 of 17 runs failed with our
  changes, 0 of 13 without. Too few to tell. 40 more runs of each are under way in WSL (`~/pi-workspace/pp2.log`).
- The existing test suite is red on Windows without our changes; it runs in WSL (D-011).
- **Owner:** C5 (D-014), a small core change so a mentioned secret is never read at all. Proposed, not needed to go on.
- C3 and C4 are not tried yet.
- Not measured: the browser stream over a slow or remote link.
