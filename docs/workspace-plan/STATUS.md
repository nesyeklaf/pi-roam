# Status

Updated: 2026-12-23. Branch: `feat/eysen-workspace`, local only.

**Now:** phase 00 is done. Stopped at the gate, waiting for the owner's approval.
**Next step:** record the owner's answers in DECISIONS.md, then start phase 01 with the package `apps/roam-workspace`.

| Phase | State |
| --- | --- |
| [00 Spike](phases/phase-00-spike.md) | done, approval open |
| [01 Foundation](phases/phase-01-foundation.md) | not started |
| [02 Context](phases/phase-02-context.md) | not started |
| [03 Editor](phases/phase-03-editor.md) | not started |
| [04 Terminal](phases/phase-04-terminal.md) | not started |
| [05 Browser](phases/phase-05-browser.md) | not started |
| [06 Knowledge](phases/phase-06-pkm.md) | not started |
| [07 Intelligence](phases/phase-07-intelligence.md) | not started |

## Resume in a fresh session

- Read this file, [ARCHITECTURE.md](ARCHITECTURE.md) and the active phase file. Then compare with `git status` and `git log`.
- Product code is unchanged. The spike is only in `spikes/integrated-spike.patch`.
- `node_modules`, the package builds and the debug daemon are in the checkout.
- Node 26.15.1 is in `%LOCALAPPDATA%\Pi\install\pi-roam\<build>\node\bin`; put it first on `PATH`.
- Test only in a Pi of its own (`--pi` or `--dir`), never in the owner's running one.

## Open

- Four decisions, listed at the end of [phase 00](phases/phase-00-spike.md).
- The existing test suite is red on Windows without our changes.
- C3 and C4 are not tried yet.
- Not measured: the browser stream over a slow or remote link.
