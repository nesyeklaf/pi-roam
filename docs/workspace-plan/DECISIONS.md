# Decisions

Append only. A changed decision gets a new entry that names the old one.

## D-001 Work on `feat/eysen-workspace`, no push
2026-12-23. Accepted (given in the task). Branched from `main` at `a8cc617345`.

## D-002 `eysen.workspace` is an external plugin in `apps/roam-workspace`
2026-12-23. Proposed. `apps/roam/plugins/` accepts only `pi.<folder>` names (`test/built-in-manifests.test.ts`).
Rejected: naming it `pi.workspace` (claims an upstream name); several plugins (each bundles its own copy of shared contracts).

## D-003 Browser: headless system Chrome over a CDP pipe, streamed to a canvas
2026-12-23. Proposed. It works in every Pi Roam client, a phone included, because Pi Roam is a web app.
Rejected:
- WebView2 in the Windows shell: only that shell would have it, and the C# host and its bridge would have to change.
- Playwright: a large dependency for what about ten CDP domains give.
- `--remote-debugging-port`: any local process could drive the browser.
- An iframe: forbidden by the task, and most sites refuse framing.

## D-004 Workspace Mode is an app of its own (`appView`), not a change to the Coding app
2026-12-23. Proposed. Chat Mode stays the unchanged Coding app. Both show the same session; transcript, run and draft are not
in the app. Review Mode is a second layout of the workspace app around the Changes pane.
Rejected: presets inside the Coding app's area, whose layout store (`Areas`) is private.

## D-005 Shared surface state is a server `local` object
2026-12-23. Proposed. See ARCHITECTURE, trap 1.

## D-006 `bash` and terminal input always count as Act
2026-12-23. **Needs the owner's decision** (question 1 in `phases/phase-00-spike.md`).

## D-007 The policy belongs to the project and holds in every mode
2026-12-23. **Needs the owner's decision** (question 2). If it held only in Workspace Mode, switching to Chat Mode would bypass it.

## D-008 Phase 00 approved, phases 01 to 07 may run
2026-12-23. Owner's answers to the four questions of phase 00: "1. no, 2. per project, 3. yes, 4. yes".

## D-009 Shell commands run without asking (settles D-006)
2026-12-23. Accepted by the owner, against the recommendation. In a workspace project `bash` and terminal input are allowed by
an explicit project rule, on by default. Kept from the task's fixed constraints: a command recognized as destructive, or one that
names an excluded secret path, still asks.
Consequence, to be said wherever the protection is described: recognizing commands by their text is best effort. The read rules
bind Pi's file tools, `@` and `workspace://` references. They do not stop a shell command from reading a secret file.

## D-010 The policy is set per project and holds in every mode (settles D-007)
2026-12-23. Accepted by the owner. Off until switched on for a project; other projects are unchanged.

## D-011 The existing suite runs in WSL
2026-12-23. Accepted by the owner. Node 26, cargo, Chromium and a second checkout go into the home folder of `Ubuntu-26.04`.
New tests and live checks run on Windows.

## D-012 Core changes C0 to C3 approved
2026-12-23. Accepted by the owner. Each is its own commit. C4 is not covered and is decided in phase 04.

## D-013 Layouts are stored in the browser, per project
2026-12-23. Accepted. A page slot, as Pi Roam's own Coding app keeps its area: a phone and a desktop want different layouts, and
no server write happens while a divider is dragged. Seen live: kept over a reload and a server restart on the same address.
Consequence: another browser, device, port or address starts with the preset. Saved layouts do not travel either.
Rejected for now: a server store per person. It can be added behind `core/project-layouts.ts` if the owner wants it.

## D-014 A secret a person mentions is withheld from the model, and such a conversation is not compacted
2026-12-23. Accepted for now. Pi Roam's own `@file` reads the file as the message is sent, before any hook. The gate takes the
text out of every request to the model. A compaction sends the stored entries to a model past that hook, and a hook there can
only decline or give a summary, so the gate declines while such a mention would be in it.
Consequence: that conversation can't be compacted ("Nothing to compact yet") and ends at the model's context limit. A new session
is the way out.
Better, not done: a small core change (C5, about 25 lines in the mentions plugin) letting a plugin refuse a mention before it is
read. Nothing would be stored, and compaction would stay. It is outside the core changes the owner approved (D-012).

## D-015 The workspace's state travels with the message
2026-12-23. Accepted. Changes how D-005 is used. What the workspace shows is a mention on the message, sent when it changed since the
last one. The person sees its exact text before it goes and can turn it off, the prompt cache stays valid (nothing in the system prompt
changes), and the conversation keeps what was true at that moment.
Consequence: in a long turn the state is as old as the last message. The shared server object of D-005 is built in phase 07 with
`workspace.inspect`, its first reader.

## D-016 The plugin has its own dependencies and lockfile
2026-12-24. Accepted. Pi refuses a plugin whose packages resolve outside its own `node_modules`, and npm puts a workspace's packages
in the root's. So `apps/roam-workspace` is left out of the root workspaces (one line in the root `package.json`) and installs for
itself: `npm ci --ignore-scripts` in its folder. The root lockfile stays as it was, which settles the open lockfile question.

## D-017 A save compares, then writes in place
2026-12-24. Accepted. The server hashes what the disk holds, compares it with what the editor started from, and writes only when
they match. Saves of one file go one after another. The write is in place, as the agents' tools write, so mode and links stay.
Consequence: a write by another program in the moment between is overwritten. No file system here offers a compare-and-write.

## D-018 Unsaved text is kept in the browser
2026-12-24. Accepted. Per file, on this device. Never for a file the policy calls a secret.

## D-019 Command marks come from a line typed into the shell
2026-12-24. Accepted. Replaces C4: no core or daemon change. When a person's new terminal appears in the workspace, the plugin types
one line into its shell. It makes the shell print the OSC 133 marks terminals share, and each command's text as OSC 633.
Every mark carries a key made from the terminal's id, and one without it is ignored. So a file or a web answer printed there can't
end a command or pretend it worked. The key is no secret: a program that reads the shell's setup could forge marks.
Rejected: marks by the daemon at the start of a shell (a core change, and one per shell), and guessing prompts from the text.

## D-020 Agents never act in the browser unasked, also without workspace permissions
2026-12-24. Accepted. Other tools are held back only in projects that opted in (D-010). The browser is new and this plugin's own, so
its actions always go through the gate. The tool runs only acts the gate let by, and the server compares what the act is with what
was allowed right before it does it. Looking is free, except for pages a person hid.

## D-021 A profile per project, kept outside the repository
2026-12-24. Accepted. Every session of a project shares sign-ins, history and bookmarks. The folder is in Pi's data directory. Anyone who
may use this device in the project can use what is signed in there, so "Delete browsing data" is in every page's menu.

## D-022 The files are the notes, the index is thrown away
2026-12-24. Accepted. Pi keeps of a vault only where its folder is and which folders in it are private. Links, tags and text are read
from the files into memory when somebody asks, followed by the machine's watcher, and dropped 10 minutes after the last use. So Obsidian
and Pi can work in one folder and nothing has to be brought back in line. What a link means is taken from Obsidian's own reading
(phase 06, Proof), not from its documentation.

## D-023 Private folders hold everywhere, against Pi's tools
2026-12-24. Accepted. Unlike the policy (D-010) they need no opt-in: naming the folder is the opt-in. The server leaves private notes out
of every answer to an agent, the worker refuses file tools and references on them by their real path, and mentions of them are taken
out of every request. As in D-014, a conversation with such a mention is not compacted.
Limit: a shell runs as the user. A command naming a private folder is refused, one reading the whole vault is not recognized. The
setting says so where it is made.

## D-024 A vault is added by a person
2026-12-24. Accepted. Whoever may read the vault reads its notes, so only a person who may use its machine adds it. Agents write notes through
the gate like any other file, and only where the machine is open to them.

## D-025 Meaning comes from a model server on this device
2026-12-24. Accepted. Pi ships no embedding model. A person names a server on this device; other addresses and redirects are refused, so no
note leaves the machine. Rejected for now: a model run inside Pi (a native package per platform), cloud embeddings (deferred by the
owner; another `Embedder` would add them). Without a server the search is by words and links.

## D-026 An agent never waits for a page without end
2026-12-24. Accepted. Reading or acting on a web page gives up after 20 s. An act that got no answer is reported as "may still have
happened", so the agent looks before it repeats it.

## D-027 The product is Herdr in Pi Roam: the owner's correction
2026-12-24. Accepted by the owner ("ja zu allem"). Phases 01 to 07 put the workspace inside one session. That was the wrong way round.

- A **space** (a project or worktree) is the top unit. It holds many sessions, terminals, web pages and files. Supersedes D-004's
  Chat/Workspace/Review switch in the title bar, which goes away.
- The **sidebar** shows the same things in two views: by project, and by type (sessions, terminals, browser, notes). Both show what needs
  the person, what works and what is done.
- **Agents** are Pi sessions first. Others (Claude Code, Codex) run in a terminal; recognising their state comes later.
- The **phone** gets a surface of its own, not a small desktop: what needs you first, then answer, approve, read a diff. One view at a
  time, no splits, a key bar for the terminal.
- Binding design sources: the review rulebook, taste book and Figma frame 07 of the owner's `agent-workspace` repository (private).
- Editor, terminal, browser, notes, context and policy stay; the shell around them is built anew. This branch reaches `main` only with it.

## D-028 A UI change is proven by pictures and video
2026-12-24. Accepted by the owner. Comes before the new shell. For each UI pull request: the implementer looks at every step at phone and
desktop size while building; a script plays the workflow and records it; an independent agent reviews the recording against the rulebook
and may block; pictures and video are in the pull request; the owner merges. The fork is public, so recordings hold made-up data only.
