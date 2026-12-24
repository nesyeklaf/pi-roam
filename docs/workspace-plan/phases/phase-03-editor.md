# Phase 03: editor and explorer

Status: built and checked live. Open: the suite point shared with phases 01 and 02 (see Exit).

## Work

- [x] New exact dependencies `@codemirror/search`, `@codemirror/merge` and language packages, in the plugin's own lockfile (D-016)
- [x] CodeMirror in a shadow root; buffers, tabs, cursor, scroll and undo steps kept while the page lives, cursor, scroll and
      unsaved text over a reload (`editor/buffer.ts`, `editor/open-files.ts`, `editor/code-mirror.tsx`)
- [x] Server object for read and compare-and-set save, checked with `placeAccess` and `reachablePath`; bytes and line ends kept
      (`editor/files-server.ts`, D-017)
- [x] Explorer: tree, Git status, unsaved marks, new file and folder, drag to the message; told by the `afterTool` hook at once and
      by the watcher (`editor/explorer.tsx`, `editor/agent-files.ts`)
- [x] Three-way merge, conflict view, comparison with the last commit, each change taken back alone (`editor/merge.ts`)
- [x] Follow Agent, off by default; it never takes the focus
- [x] Ask Pi, Explain, Refactor, Fix with the selection. Unsaved text goes along as text, as the agent can't read it from the disk
- [x] The selected lines and "unsaved edits" are in the workspace's state and the `@` list
- [x] Extension hook for language servers: `languageService` in `contract.web.ts`. No language server is included
- [x] Find and replace, completion from the text's words and the language, folding: CodeMirror's own

## Proof

Unsaved edit, then an agent edit of the same file: once in another place (merged), once in the same line (conflict view), once
with a delete. The typed text is there in each case, and saving never overwrites the newer file. All shown, see Evidence.

## Exit

- [x] `npm run check` passes here and at the root; new tests pass
- [ ] No new failures in the existing suite: `place-picker` is still being measured, see phase 01
- [x] Checked live in a running Pi (`--dir`), at 1500 and 390 wide
- [x] This file, STATUS, ARCHITECTURE and DECISIONS updated, work committed

## Evidence

2026-12-24.

| Check | Result |
| --- | --- |
| `test/editor.test.ts`, Windows, real server, disk, agent and Chrome | 6 of 6: save, merge, conflict, deletion with unsaved text, reload, a secret's text never in the browser's storage, Follow Agent, Git marks, comparison, Ask Pi, find, new file, phone |
| `test/open-file.test.ts`, same without a page | 8 of 8: a stale save is refused, three saves at once let one win, byte order mark and line ends stay, a repository's `core.fsmonitor` program is not run |
| `test/buffer.test.ts`, `test/merge.test.ts` | pass; the merge also for 500 generated edits |
| `test/language-service.test.tsx`, WSL | 2 of 2 |
| Live Pi on Windows, scripted model | Typed text unsaved; the agent's edit of the same line waits for approval, is allowed, the server restarts: the editor comes back with the typed text and the conflict. "Keep mine" and a save write it. No page error |

Found and fixed on the way: the editor was only as high as its text, so a press below it did not reach it; showing a place looped;
Ask Pi lost its words while the chat still loaded; a language service's completion never finished.

## Known limits

- Another program writing between a save's comparison and its write is not seen (D-017).
- A file changed by a shell command shows after the watcher's round, about 2 s on Windows. An agent's file tools show at once.
- A file is open once: it can't be in two panes side by side.
- Files up to 1 MiB, UTF-8. Colours for TypeScript, JavaScript, JSON, CSS, HTML, Markdown and Python.
- Unsaved text over 500,000 characters, or of a secret, is not kept over a reload; leaving the page asks first.
