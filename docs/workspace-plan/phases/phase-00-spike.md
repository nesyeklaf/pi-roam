# Phase 00: audit and feasibility spike

Status: **done, waiting for the owner's approval.** Date: 2026-12-23. Base: `a8cc617345`.

## Checklist

- [x] Read the repository's rules, runtime model and plugin APIs
- [x] Install and build the checkout (`npm ci --ignore-scripts`, model data, `npm run build`, the pi-env daemon with cargo)
- [x] Spike 1: real browser, alone and inside a running Pi
- [x] Spike 2: two terminals at once in an app of our own
- [x] Spike 3: live state to the model, reference expansion, tool gate, approval
- [x] Baseline of the existing checks and tests
- [x] Spike code taken out of the source tree, kept as a patch
- [x] Owner approves the report (D-008 to D-012)

## Results

| Spike | Result |
| --- | --- |
| 1 Browser | Works through a plugin alone. Real Chrome 159, own profile, CDP over a pipe, streamed to a canvas at 86 to 98 frames/s on loopback. |
| 2 Terminals | Works with core change C1. Two PowerShell terminals live side by side, input and output separate. |
| 3 Context and agent | Works. Live state reaches the model's request; a Context Bar reference is expanded for the model and clickable after sending (needs C2); a `write` call was blocked and the file never appeared; approval passes its 7 upstream cases. |

One integrated test showed all of it in one session, then switched to the Coding app with the conversation intact.
Screenshot: `../spikes/integrated.png`.

The first green run was wrong: the test did not check the model's request, which still held an empty state. The cause
(a `remote` object per caller) is trap 1 in ARCHITECTURE.md. The test now asserts on the request itself.

## Evidence

Node is the installed Pi's 26.15.1. `CHROMIUM_BIN` and `WS_CHROME` name the installed Chrome.

| Command | Result |
| --- | --- |
| `npm run check` at the root, unchanged code | passed, 30 s |
| `node docs/workspace-plan/spikes/cdp-spike.mjs <chrome.exe> <shot.png>` | exit 0 |
| `git apply docs/workspace-plan/spikes/integrated-spike.patch`, then in `apps/roam`: `node scripts/test.ts test/ws-spike.test.ts` | 1 passed, 8.8 s |
| `node --conditions=source --test docs/recipes/rc-approvals/test/e2e.test.ts` | 7 passed |
| `pi-roam start --dir <temp>`, `plugin install <folder> --yes` | a real Pi on port 4871 loaded the external plugin; stopped after |

The patch is throwaway code: it writes the model's requests to a fixed temp path, and its own files do not pass the type check.

## Baseline of the existing tests on Windows

**The existing suite is not green on Windows, without any change of ours.**

- The runner stops before the first test (C0).
- With C0, 169 files of seven plugins (terminals, layout, coding, transcript, mentions, files, vcs) were started. The run was
  stopped after 22 minutes, so this is a partial result. Of 10 finished jobs 7 failed; all three component groups had failures.
- Causes seen: Unix paths and `/bin/sh` in tests, `git` failing on `\\.\nul`, and assertions of "no server errors", which the
  SSH plugin's Windows error always breaks. `pane-layout.test.ts` (32 cases) and the two slow files passed.
- After a passing run the runner still ends with `EPERM` while removing its temp folder.
- Upstream CI runs on Ubuntu only (`.github/workflows/pi-roam-tests.yml`).

WSL `Ubuntu-26.04` is there (16 cores, 15 GB, git, Node 22) but has no Node 26, cargo or Chromium. Nothing was installed.

## Decisions needed from the owner

1. **Shell commands (D-006).** `bash` can read `.env` whatever the read rules say. Recommended: in a workspace project every
   `bash` call and terminal input asks, except commands on an allow list you can edit. More prompts, but the protection is real.
2. **Where the policy holds (D-007).** Recommended: per project, opt-in, in every mode. Chat Mode then also asks in those
   projects; other projects stay as they are.
3. **Regression tests.** Recommended: run the existing suite in WSL, before and after, which means installing Node 26, cargo, Chromium and
   a second checkout there. New tests and the live checks run on Windows. The alternative is comparing the failure lists on Windows only.
4. **Core changes C0 to C3** as listed in ARCHITECTURE.md.
