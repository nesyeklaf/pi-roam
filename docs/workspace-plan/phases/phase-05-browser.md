# Phase 05: embedded browser

Status: done.

## Work

- [x] Browser host: finds Chrome, Edge or Chromium, starts it with the first page looked at, starts it again after a crash, stops
      it with the server. One profile per project, in Pi's data folder (`browser/chrome.ts`, `browser/browsers.ts`)
- [x] One page per tab of the grid, history, bookmarks, address field with search, reload; this device's own servers and the web
- [x] Pictures sent only as fast as they are drawn; pane size, a sharp still picture for HiDPI screens; keyboard with composed
      text, clipboard, wheel, touch (`browser/page.ts`, `browser/page-screen.ts`)
- [x] A page's own questions are shown; downloads, uploads and permissions (camera, location, notifications) are refused
- [x] What is on a page as an outline, one element, console, requests, selection, screenshot, all with limits
      (`browser/read-page.ts`). No header, cookie or password field's value; values named as secrets are cut from addresses
- [x] Picking an element; it, the selection and the rest become references (`workspace://browser/...`)
- [x] Two agent tools: `browser-inspect` looks, `browser-act` acts, through the policy. Passwords, sign-in pages, the page's own
      questions and weighty buttons ("Delete", "Pay") always ask. The rule also holds in projects without workspace permissions
- [x] Only web pages open, for people and agents: no `file:`, no `chrome:`, never Pi Roam's own page, also not by a redirect
- [x] Pages the agents open get a tab at once. A person can keep a page from the agents

## Proof

A page with an injected instruction: the text arrives as data, and the action it asks for does not run, also with a scripted model
that obeys it. Shown by `test/browser.test.ts`, "doesn't act on what a page tells the agent to do". The browser starts from an empty
profile folder, so no cookie of the personal one is in it.

## Exit

- [x] `npm run check` passes here and at the root; new tests pass
- [x] The existing suite: as in phase 04; this phase changed no core file
- [x] Checked live in a running Pi (`--dir`), at 1500 and 390 wide
- [x] This file, STATUS, ARCHITECTURE and DECISIONS updated, work committed

## Evidence

2026-12-24.

| Check | Result |
| --- | --- |
| `test/browser.test.ts`, real server, Chrome and web site, the model's requests written down | 10 of 10 on Windows and in WSL |
| `test/browser-page.test.ts`, the whole page | 5 of 5 on Windows; in WSL 4 of 4, run before the crash case was added |
| `test/address.test.ts` | pass: spellings of this device's address, secrets in addresses, keys |
| Live Pi on Windows with example.com | Pi's own page refused. The agent's click on "Learn more" waits for approval, then opens iana.org. After a server restart the page loads again. One browser process, none left after the stop. No page error |

Found and fixed on the way: a page could swap a button between the approval and the press, so the server judges the act again right
before it does it; a page opened by another page sometimes sent no picture on Linux; a crashed browser left its last picture standing.

## Known limits

- The browser runs on the device Pi Roam runs on, not on a remote machine of the session.
- "Weighty" buttons are known by their words, English and German. Best effort.
- A page the agent opened can reach other servers on this device and in its network. That is meant for local development.
- What a page shows is not searched for secrets. "Keep from Pi" is the way to keep a page private.
- No sound. No file goes in or out. A site may refuse a browser without a window.
- A started browser runs until the server stops.
- Not tested: touch on a real phone, and the picture over a slow or remote link.
