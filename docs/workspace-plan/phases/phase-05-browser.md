# Phase 05: embedded browser

Status: not started. Outline.

## Work

- [ ] Browser host: find Chrome or Edge, start, restart after a crash, stop with the Pi; profile per project outside the repository
- [ ] Tabs, history, bookmarks, address bar, reload; localhost and external sites
- [ ] Frames with back pressure, resize, HiDPI; keyboard with IME, clipboard, wheel, touch
- [ ] Dialogs, downloads, file choosers and permission prompts handled, denied by default
- [ ] DOM, accessibility tree, screenshot, console, network with limits; cookies and authorization headers removed
- [ ] Element and text picking to a reference
- [ ] Agent actions through the policy; password fields and sign-in pages always ask
- [ ] `file:`, `chrome:` and the Pi's own origin blocked for the agent

## Proof

A page with an injected instruction: the text arrives as untrusted data, and the action it asks for does not run, also with a
scripted model that tries to obey it. No cookie of the personal profile is present.

## Exit

- [ ] `npm run check` passes, new tests pass, no new failures in the existing suite (basis: decision 3 of phase 00)
- [ ] Checked live in a running Pi (`--pi workspace`), at desktop and phone width
- [ ] This file, STATUS, ARCHITECTURE and DECISIONS updated, work committed

## Evidence

None yet.
