# Status

Updated: 2026-12-23. Branch: `feat/eysen-workspace`, local only.

**Now:** phase 01 is built and checked live. The full existing suite is still to be compared with its baseline.
**Next step:** read the WSL baseline, run the same suite with our changes, close phase 01, start phase 02 with C2.

| Phase | State |
| --- | --- |
| [00 Spike](phases/phase-00-spike.md) | done, approved |
| [01 Foundation](phases/phase-01-foundation.md) | built, suite comparison open |
| [02 Context](phases/phase-02-context.md) | not started |
| [03 Editor](phases/phase-03-editor.md) | not started |
| [04 Terminal](phases/phase-04-terminal.md) | not started |
| [05 Browser](phases/phase-05-browser.md) | not started |
| [06 Knowledge](phases/phase-06-pkm.md) | not started |
| [07 Intelligence](phases/phase-07-intelligence.md) | not started |

## Resume in a fresh session

- Read this file, [ARCHITECTURE.md](ARCHITECTURE.md) and the active phase file. Then compare with `git status` and `git log`.
- The plugin is `apps/roam-workspace`. C0 and C1 are applied; C2 is only in `spikes/integrated-spike.patch`.
- Plugin checks: `npm run check` in `apps/roam-workspace`; `npm test` (page tests, need `PI_ROAM_BROWSER_TESTS=1` and
  `CHROMIUM_BIN`); `npm run test:page` (component tests, green only in WSL).
- `node_modules`, the package builds and the debug daemon are in the checkout.
- Node 26.15.1 is in `%LOCALAPPDATA%\Pi\install\pi-roam\<build>\node\bin`; put it first on `PATH`.
- Test only in a Pi of its own (`--pi` or `--dir`), never in the owner's running one.

## Open

- Phase 01: suite comparison in WSL.
- **Owner:** `package-lock.json` has the new workspace package (19 lines, no new dependency) and is not committed: the
  repository commits lockfile changes only when the owner wants it. Until then `npm ci` fails on this branch's commits.
- The existing test suite is red on Windows without our changes; it runs in WSL (D-011).
- C3 and C4 are not tried yet.
- Not measured: the browser stream over a slow or remote link.
