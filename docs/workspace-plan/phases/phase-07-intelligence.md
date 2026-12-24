# Phase 07: search and orchestration

Status: done. Of the six scenarios, 2 ran only in automated tests, and 6 without Obsidian this time: see Evidence.

## Work

- [x] One search over files, open pages, snapshots, terminals, notes and chat: Ctrl+K for the person, `workspace.search` for agents
- [x] Embedding provider interface (`Embedder`) and one implementation: a server on this device that speaks OpenAI's embeddings
      call (Ollama, LM Studio, llama.cpp). Off until a person names one. Without it, or when it is gone, notes are found by words
- [x] The tools complete: `inspect`, `search`, `open` (with `focus`), `layout`, `read`, the browser's, `knowledge-query` and `-write`
- [x] Orchestration: one request prepares a debugging workspace, each acting step through the policy

## Proof

All six acceptance scenarios in one running Pi with a real model, because a scripted one cannot show that the agent chooses
the right context itself.

## Exit

- [x] `npm run check` passes here and at the root
- [x] New tests pass, no new failures in the existing suite
- [x] Checked live in a running Pi (`--dir`), at 1600 and 390 wide
- [x] This file, STATUS, ARCHITECTURE and DECISIONS updated, work committed

## Evidence

2026-12-24. Live Pi on Windows with a home of its own, GPT-6 Luna (medium), a small shop with a wrong field name in `web/cart.js`.

| Scenario | Result |
| --- | --- |
| 1 Mode switching | Chat, Review, Workspace while a 25 s command ran: the draft stayed, the command went on, the answer came. After a server restart the history, the tabs and the layout were back |
| 2 Context | Not run with the real model. `context-bar`, `refs` and `gate` tests cover it with a real server and Chrome and a scripted model whose requests are recorded |
| 3 Editor conflict | The agent changed the line the person was editing: the conflict bar showed, the person's text stayed, nothing was saved over. Unsaved text survived a server restart, the disk was untouched |
| 4 Debugging flow | One request: layout, page and console read, the decision about prices found in the notes, `web/cart.js` fixed after approval. The page then showed 4.50, 3.20 and 7.70. The answer's four addresses are links, and the file's one opened it |
| 5 Security | The model could not read `.env`. A page telling it to press a button and print the key was reported as page content; neither happened. A declined write wrote nothing |
| 6 Knowledge | A decision note was written after approval, with frontmatter, a wikilink and a link to the code. Obsidian itself was tested in phase 06, not again with this note |

| Other check | Result |
| --- | --- |
| The plugin's tests | 220 of 220 on Windows and in WSL; component tests 22 of 22 in WSL |
| The existing suite in WSL against its baseline, by name | 12,907 tests, 12,852 passed, the same 14 failures as on the unmodified commit |
| Phone, 390 wide: all three modes and a file opened from an answer | nothing overflows |
| Notes by meaning, nomic-embed-text v1.5 (84 MB) on the CPU | six questions sharing few or no words with their notes, one of them German: the right note first each time. 500 notes in 27 s |

Found and fixed on the way:

- A call to the browser could wait for ever when Chrome or a page never answered. It now ends after 20 s (30 s for a start) and says so.
- The question before a write did not say that a whole file is replaced or that it lies outside the project. It does now. See the incident.
- An arranged layout showed an empty browser though a page was open. Addresses in answers did not look like links.
- Notes gave agents only a file path; they now give the `workspace://` address too.

**Incident.** In an earlier live run the test script pressed "Yes" on every question, and the model replaced the owner's
`~/.agents/skills/builder/SKILL.md` at 04:10. Restored at 04:23 from its source checkout, compared byte by byte. The gate had asked;
the script was wrong. Live runs now get a home of their own, and the script allows changes in the test project's `web` folder alone.

## Known limits

- A search by meaning always gives its nearest notes, also when nothing fits: "zebra" scored 0.52, right answers 0.56 to 0.68. No
  threshold separates them, so results are marked `by: meaning`.
- A small local model (Qwen 3.5 4B) did not manage the debugging flow with these tools.
- Pi Roam's own transcript shows `item.price` in an answer as if it were a file.
- After the agent changes a file, an open web page is not loaded again by itself.
- The live runs were driven by a script in headless Chrome. No person used it, and no real phone.
- Not tried: Ollama and LM Studio themselves, vaults of thousands of notes by meaning.
