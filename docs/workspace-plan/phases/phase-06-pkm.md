# Phase 06: knowledge

Status: done.

## Work

- [x] A vault is a thing: a folder of Markdown notes at Global (every project) or in one project, added in the notes view or on the
      workspace's page (`knowledge/contract.ts`, `knowledge/vault-server.ts`)
- [x] Private folders: the agents get nothing of them from search, links, tags, file tools, mentions, references or the workspace's
      state, in every session, with or without workspace permissions (`knowledge/private-notes.ts`)
- [x] Parser for wikilinks, embeds, Markdown links, aliases, headings, blocks, tags and properties (`knowledge/note-grammar.ts`,
      `knowledge/note-facts.ts`, `knowledge/note-links.ts`). Pi never rewrites a note's properties: a note is edited as text
- [x] Index for links, tags and full text, in memory, rebuilt from the files and kept in step with them (`knowledge/vault-index.ts`)
- [x] In the editor: live preview, `[[` and `#` completed, a link pressed opens the note or makes it (`knowledge/live-preview.ts`)
- [x] Notes view: search, tags, links from and to a note, graph; today's note by the vault's own Obsidian settings and template
- [x] Web clipper: a page's article or the selection as Markdown with source, day and SHA-256 (`browser/clip.ts`). A page's text can
      make no link, tag or property in the vault
- [x] Notes link to code, terminal output, pages and snapshots with `workspace://` addresses in ordinary Markdown links
- [x] Agent tools `knowledge-query` and `knowledge-write` (through the policy), with a decision record

## Proof

Obsidian 1.12.7 itself was asked what it reads (`app.metadataCache`), in a profile of its own, for two vaults: one written by hand, one
generated with odd cases. The answers are in `test/fixtures/obsidian.json` and our parser is tested against them.

## Exit

- [x] `npm run check` passes here and at the root; new tests pass
- [x] The existing suite: as in phase 04; this phase changed no core file
- [x] Checked live in a running Pi (`--dir`), at 1500 and 390 wide
- [x] This file, STATUS, ARCHITECTURE and DECISIONS updated, work committed

## Evidence

2026-12-24.

| Check | Result |
| --- | --- |
| `test/note-facts.test.ts` against Obsidian's own reading | every link leads where Obsidian's does; headings, blocks and tags the same but for the two notes named in the test |
| `test/knowledge.test.ts`, real server, the model's requests written down | 9 of 9 on Windows and in WSL |
| `test/notes.test.ts`, the whole page with real files, Chrome and web site | 6 of 6 on Windows and in WSL |
| Obsidian and a live Pi on Windows on the same vault | A note made in Obsidian shows in Pi after 2 s. The agent's decision record waits for approval, then Obsidian opens it with its properties and both links resolved. Vault, layout and open note are back after a server restart. No page error |
| Index of 10,000 made-up notes, 23 MB of text | 3 s to read (parsing alone, not the disk), 12 ms for a search, 45 ms for the graph |

Found and fixed on the way: "For every project" asked for Global by an id that is only good for reading; an agent without a role above
Viewer could write no note even when a person allowed it.

## Known limits

- A shell command that searches the whole vault can read private notes. Only a command that names a private folder is refused (D-023).
- What an agent read before a folder became private stays in that conversation.
- A clip read with the ordinary `read` tool comes without an "untrusted" block. The knowledge tool names its source; the gate is
  what stops an action a clip asks for.
- Obsidian opens `workspace://` links as addresses it doesn't know. They work in Pi only.
- Renaming a note changes no links to it. Obsidian does that when the note is renamed there.
- Aliases are completed and found. A bare `[[alias]]` leads nowhere, as in Obsidian.
- Live preview shows no pictures, tables or embedded notes, only their text.
- Daily notes know the number formats of a date (`YYYY-MM-DD` and such). Another format is refused with its name.
- On Windows a change made by another program shows after up to 2 s. At most 50,000 files and 64 MB of text are searched; the view
  says when something is left out.
- Which part of the notes view is open is not remembered over a reload.
- Not tested: refusing to compact a conversation that mentions a private note, a vault on another machine, a synced folder (OneDrive, iCloud), and a real vault of the owner's.
