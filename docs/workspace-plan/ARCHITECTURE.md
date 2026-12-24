# Workspace Mode: architecture

Verified against this checkout (Pi Roam 1.11.0, base commit `a8cc617345`). Every statement is marked by how it is known:
**[run]** seen running in a phase 0 spike, **[code]** read in source or docs of this checkout, **[plan]** a design decision
not built yet. Paths are relative to `apps/roam/` unless they start with `packages/` or `docs/`.

## 1. What Pi Roam is

| Fact | Evidence |
| --- | --- |
| A web app: a Node server per Pi, one worker process per session, a React page. Not Electron. | [code] `docs/README.md` |
| Native shells only show that page: WebView2 (`apps/roam-windows`), a Swift web view (`apps/roam-mac`). | [code] their READMEs |
| A plugin has up to three facets: `server.ts` (once per Pi), `worker.ts` (per session, as its agent), `web.tsx` (per tab, as the person). | [code] `docs/plugins.md` §1 |
| Node >= 26.15.1 is required. The machine's default Node is 24.14.1; the installed Pi ships 26.15.1. | [run] |
| Pi Roam on Windows is "in progress": no SSH hosts, no clean kill, the key vault's key is unencrypted beside the data. | [run] the server's own start notice |
| Folders in `plugins/` must be named `pi.<folder>`. | [code] `test/built-in-manifests.test.ts` |
| An external plugin folder loads with `pi-roam plugin install <folder> --yes`. | [run] |

## 2. APIs the workspace builds on

| Need | API | Known |
| --- | --- | --- |
| A mode of its own over the same session | `appView` (`/v1/web`), switched by `?app=<id>` | [run] |
| Pane grid: splits, tabs, drag, zoom, serializable tree | `PaneLayout`, `paneTree`, `splitPane`, `zoomPane`, `applyPaneEdit`, `parsePaneTree` (`/v1/web/layout`) | [run] |
| Chat inside our own app | `Transcript`, `TranscriptDock`, `SessionComposer` (`/v1/web/transcript`), `MainConversationOf` (`/v1/web/sessions`) | [run] |
| Side views of other plugins (Changes, Files) in our grid | registry `SessionParts`: each entry renders from `{ session, conversation, piece, onPiece }` | [run]: Files, Terminals and Changes in phase 01 |
| Shared state for person and agent | a `local` object with `members`, exposed through a `remote` | [run] |
| Text in every model request, sent again only when it changed | `section(key, render)` in a `HarnessPlugins` extension | [run] |
| Refuse or park a tool call, nested script calls included | `hook(ToolTask, { beforeTool })`; approval with `raiseAsAgents` and `RequestSettled` | block [run]; approval [run]: `docs/recipes/rc-approvals/test/e2e.test.ts` 7 of 7 on Windows, also across a server restart |
| `@` types, drag and drop, clickable chips | `defineMentionType`, `mentionType` (`source`, `open`), `mentionExpander` | expansion for the model and a click on the sent chip [run]; the `@` source and drag [code] |
| Commands and Ctrl+K entries | `command`, `useCommand`; destinations as mention types with `purpose: "open"` | [code] |
| Binary live stream to the page | `Http` `sockets` with a single-use `SignIns.urlToken` | [run] |
| Files on a machine, checked for the person | `placeAccess`, `reachablePath`, `reachMachine`; the machine's `env` has read, write and `watch` | [code] |
| Message search across sessions | `SessionSearch` (`/v1/search`) | [code] |

### Traps found

1. **A `remote` object exists once per caller.** State kept inside it is not shared between the person and the agent. The
   first integrated spike passed its assertions while the model still received `{}`. Shared state must be in a `local`. [run]
2. **File watching on Windows polls every 2 s**, at most 10,000 directories per watcher (`packages/durable/src/env/node-watch.ts`).
   So agent edits are reported by an `afterTool` hook at once; polling covers only everything else, on visible folders. [code]
3. **CodeMirror must live in a shadow root**: the page's CSP refuses its `<style>` (`docs/page.md`). [code]
4. **Terminals have no command boundaries** (no OSC 133 or shell integration in the plugin or the daemon). Our plugin adds them
   from outside (D-019). [run]
5. `Files` reads text up to 1 MiB and has no text write, so saving needs our own compare-and-set write. [code]

## 3. Browser

The server starts an installed Chrome or Edge, headless, with a profile folder of its own, and speaks CDP over
`--remote-debugging-pipe`. No TCP debugging port is opened, and no npm package is needed. Frames
(`Page.startScreencast`) go over a signed-in socket to a canvas; pointer and keyboard input go back.

| Capability | Result |
| --- | --- |
| Start | 407 ms, Chrome 159 [run] |
| Screenshot, accessibility tree, console, network, history, several tabs, external site | [run] `spikes/cdp-spike.mjs` |
| Element picking without triggering the page's click | [run]: title unchanged after the pick |
| Isolation | the fresh profile had 0 cookies [run] |
| Live in a real Pi page | 90 to 98 frames/s over loopback at 800x600; a click in the canvas reached the page [run] |

Not measured: remote use over a slow link, IME input, downloads, file choosers, dialogs, audio, HiDPI. Audio is not carried by
a screencast. WebView2 embedding was rejected (D-003).

## 4. Pi Roam core changes

C0 to C3 are applied, one commit each.
`composer.test.ts` passes in WSL with C2; on Windows 3 of its 25 cases fail with and without it.

| Id | Files | Why the plugin API is not enough | Size | State |
| --- | --- | --- | --- | --- |
| C0 | `scripts/test.ts` (`logOf`) | On Windows the test runner fails before any test: it replaces only `/` in log names, and the names contain `\\`. | 1 line | applied |
| C1 | `plugins/terminals/contract.web.ts`, `web.tsx`, new `session-terminal.tsx` | Only the whole pane is public; `TerminalView` and `Terminals` are private. Adds a component token `SessionTerminal { session, terminal }`. | about 45 lines, additive | applied, with a test |
| C2 | `plugins/transcript/contract.web.ts`, `composer.tsx` | No composer slot can add parts to a send, and a replaced `Composer` cannot wrap the built-in one. Adds a `context` slot. | about 120 lines with its own file, additive | applied, with a test |
| C3 | `plugins/terminals/` (`contract.ts`, `own.ts`, `terminals-object.ts`, new `terminal-id.ts`) | A multiplexer needs the terminal list, open and close; references and search need the output as text for people. Exposes the existing `Terminals` and adds `output` and `type`. | about 100 lines with tests, additive | applied, with tests |
| C4 | none | Command numbers need marks from the shell. | none | not needed (D-019) |

**Upstream merge risk.** All changes are additive and in few files. Each one is its own commit, so it can be rebased or
proposed upstream alone. Upstream rules (`docs/process.md`) want Mario's yes for `/v1*` changes, so a proposal needs that first.
Chord and Durable are not touched.

## 5. Structure

```text
apps/roam-workspace/            the plugin eysen.workspace, one plugin, installed as a folder source
  plugin.json  plugin.ts  contract.ts  own.ts  messages.ts
  server.ts  worker.ts  web.tsx     facets: they only register what the folders below give
  core/       shell, modes, presets, surface registry, commands, persistence
  context/    uris, awareness, context bar, snapshots, policy, search
  surfaces/   the chat, and things opened from it
  editor/     terminal/  browser/  knowledge/   one folder per surface, with its server part and agent tools
  desk/       the agent at the person's workspace: see, open, arrange
  search/     one search over all surfaces, for agents
  test/
```

It is no workspace of the root: Pi takes a plugin's packages only from the plugin's own `node_modules` (D-016).
Pi Roam's test runner only knows `apps/roam`, so its own tests run through `/v1/testing/register`.

**Layouts (built).** An arrangement is a pane tree, a view per pane (`surface`, `piece`) and the pane in focus. Each project has
one for Workspace, one for Review and the saved ones, in a page slot (browser storage, D-013). Only ids are stored; a surface
whose plugin is missing is left out and comes back with it. The tree's group ids are ours: `paneTree` gives every
one-group tree the same id, and a tree joined from several of those does not read back from storage.

**Editor (built).** One `FileBuffer` per open file holds the text, what it started from and that text's hash. Whatever comes to the
disk goes through it: taken over, merged, or a conflict. The server object `OpenFile` watches the file and saves only over what the
buffer started from. `AgentFiles` is the event path from the agents' file tools to the page.

**Terminals (built).** The core keeps every terminal. `WatchTerminals` reads the output of the open ones from where it stopped, and
`MarkReader` turns it into commands. `terminalsNow` holds the result for tabs, bar, notices and context. The session's worker reads
the marks anew for the agent, so no page has to be open.

**Browser (built).** `Browsers` holds one Chrome per project and each session's pages; a page is live only once somebody looks.
People hold `Browser` for state and calls, and a socket for pictures and input. Agents reach the same pages by `read`, `judge` and
`act`. The gate judges, the server judges again and acts (D-020).

**Knowledge (built).** A vault is a thing with a folder. `Vaults` holds one `VaultIndex` per vault in use; every question names who asks, and an
agent gets the notes outside the private folders alone. `vaultsNow` tells the page which open file is a note, whose, and whether it is
private. The editor and the index read a note with one grammar (`note-grammar.ts`).

**Desk (built).** The agent's `inspect`, `open` and `layout` are answered by the page the person used last, through an object on the session's worker
that passes the act on and waits for what the page did. No page open: the tool says nobody sees the workspace.

**Search (built).** `workspace.search` asks each place for itself, at most 20 s each: a place that fails is named and the others
answer. Notes are also found by meaning: `Meaning` cuts them into passages and asks an `Embedder` in the background, and vectors are kept
by a passage's hash. An embeddings server is only accepted on this device (D-025).

## 6. Contracts

**References (built).** `workspace://<surface>/<path>[#fragment]` parses to a tagged union and formats back to the same text
(`context/uri.ts`). It goes with a message `live` (address and size; the agent reads it with `workspace.read`) or as a `snapshot`
(text within the message's budget, kept whole with time and hash under `workspace://snapshot/<id>`, the last 100 per session). Both
are read on the session's worker through its tools' environment. Secrets are refused there, with or without a policy.

**Awareness (built).** The workspace's state, at most 2,000 characters, as a mention on the message when it changed (D-015). Metadata
only: names, places, addresses. Never file text, page text or terminal output.

**Policy (built).** A project takes it by adding the thing "Workspace permissions" (D-010). One function `decide(action, target) -> allow | ask | deny` used by every tool, by the gate over Pi's own tools
(`read`, `write`, `edit`, `bash`, terminals, MCP) and by reference expansion.

| Class | Default |
| --- | --- |
| Read in the project | allow |
| Read of `.env*`, key files, credential stores, private vault folders | deny |
| Shell commands and terminal input | allow (D-009); a rule may make them ask |
| Write, browser action, MCP and other plugins' tools | ask; a rule may allow it |
| Write to a secret, a command naming one | always ask |
| Destructive actions, sign-in forms, password fields | always ask, no rule can allow |

**Limit.** A shell command can read any file its user can read. No pattern check makes that safe. So `bash` and terminal input
are Act, never Read (D-006).

**Untrusted data.** Page text, clips and terminal output reach the model only inside an `<untrusted source="...">` block with
its delimiters escaped. The tag lowers the risk; the guarantee is the policy gate, which does not depend on what the model believes.

**Editor sync.** A buffer keeps `base` (text and hash last read from disk), `disk` and `mine`. A disk change with a clean buffer
updates it. With unsaved edits a three-way merge runs; overlapping changes open the conflict view. Saving compares the hash
first and refuses when the file changed.
