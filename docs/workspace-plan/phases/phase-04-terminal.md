# Phase 04: terminal multiplexer

Status: done.

## Work

- [x] C3: a session's `Terminals` is public, with two new calls: `output` (what a terminal printed since an offset) and `type`
- [x] C4 is not needed. The shell gets its marks from a line our plugin types into it once (`terminal/marks.ts`, D-019)
- [x] One terminal per tab, so the grid's splits, drags, maximize and stored layouts serve terminals too
      (`terminal/terminal-surface.tsx`). "New terminal to the right" and "below"; Ctrl+Shift+T is Pi Roam's own command
- [x] What a terminal does is on its tab and in its bar: ready, running which command, failed with which exit code, ended, machine
      not reachable. Terminals the agent opened are marked; both sides can use any terminal of the session
- [x] A notice when a command fails, or took over 10 s, in a terminal that isn't in sight (`terminal/watch-terminals.tsx`)
- [x] Commands with their output as text over the live screen, searched, attached, dragged, or handed to Pi to fix
      (`terminal/command-list.tsx`)
- [x] `workspace://terminal/<id>`, `/command/<n>`, `/failed`: for the message, the `@` list, Ctrl+K, the agent's read tool and
      links in its answers (`terminal/read-terminal.ts`)
- [x] Output reaches the model labelled as data. The output of a command that names a secret is left out. The state sent with a
      message says how a terminal stands, never a command's text

## Proof

Four terminals in a grid survive a reload and a server restart. A failing command gives a notice and a reference that opens it.
Both shown, see Evidence.

## Exit

- [x] `npm run check` passes here and at the root; new tests pass
- [x] The existing suite with C3 in it, in WSL: one new failure, `mutation-paths`. C3 had moved the line two mutation rules name.
      Rules corrected, one added for typing; all three catch their mutation, and the test passes. `place-picker` passed
- [x] Checked live in a running Pi (`--dir`), at 1500 and 390 wide
- [x] This file, STATUS, ARCHITECTURE and DECISIONS updated, work committed

## Evidence

2026-12-24.

| Check | Result |
| --- | --- |
| C3 in WSL: `terminals-object`, `tools-object`, `session-terminal`, `api-surface`, `entry-points` | pass |
| `test/terminal.test.ts`, real server, daemon, shell and Chrome | 4 of 4 on Windows (PowerShell 5.1), 4 of 4 in WSL (bash 5.3) |
| `test/marks.test.ts` | 8 of 8: output cut at any place, forged marks ignored, gaps, bounds |
| `test/refs.test.ts`, the terminal case, with the model's requests written down | pass on Windows |
| The setup line in a real zsh 5.9, by hand in WSL | commands and exit codes right; no test keeps it so |
| Live Pi on Windows | Four terminals; a command typed into one fails with 4; the server restarts; all four are back, the failure still marked. "Ask Pi to fix" attaches the command and it is sent as a snapshot. No page error |

Found and fixed on the way: PowerShell drops what is typed while it loads its line editor, so the setup line waits for the prompt and
is typed once more when no mark came; Pi Roam's own "New terminal" won the key over ours, so ours is gone and its terminals are set
up too.

## Known limits

- PowerShell, bash 4.4 or newer and zsh. Any other shell shows its output as one text; fish prints an error at the setup line.
- The setup line is seen for a moment, and may stay in the shell's history.
- A terminal opened by the agent, or in Chat Mode, has no marks until "Tell its commands apart" is pressed.
- The last 1 MiB of a terminal's output is kept, and 256 KiB of one command's.
- What a command prints is not searched for secrets: only a command that names one is left out. The agent's own terminal tools
  read any output, as before (D-009).
- Notices are on the page. There is no notification of the operating system.
- With many tabs open on a phone, Pi Roam's tab chips get too narrow to read.
- Deferred: sending input to several terminals at once.
