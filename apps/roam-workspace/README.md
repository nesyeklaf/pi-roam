# Workspace Mode

A session's chat beside its files, terminals, changes and other views, in one grid you arrange. Switch between Chat,
Workspace and Review in the window's title bar: it is the same session, so the conversation, a running answer and an
unsent message stay as they are.

## What it adds

- **Workspace** (app `eysen.workspace.app`): the pane grid with four layouts to start from, Development, Research, Debugging and
  Knowledge. Move, split, resize and maximize panes. A project keeps its arrangement on this device, and you can save your own.
- **Review**: the chat beside the changes the agent made.
- **Surfaces** (web registry `Surfaces`): what a pane can show. Every plugin's session views (`SessionParts`) are surfaces too.
- **Editor and explorer**: the session's files with Git's marks, open for editing beside the agent. An agent's change of a file you are
  editing is merged, or shown as a conflict you settle; your unsaved text is never replaced. "Follow the agent" shows the files it
  works on.
- **Terminals**: one per tab, split and arranged in the grid. The workspace knows each command, its output and its exit code, tells of a
  failure out of sight, and lets you search, attach or hand a command to Pi. PowerShell, bash and zsh.
- **Browser**: a real Chrome, Edge or Chromium of this device, one page per tab, with a profile of its own per project. Attach a page, an
  element you pick, its console, requests or a screenshot. Agents may look; before they act a person is asked. Nothing is
  downloaded or uploaded, and "Keep from Pi" hides a page from the agents.
- **Notes**: a folder of Markdown notes, an Obsidian vault for example, for one project or for all. Search, tags, links both ways, a graph,
  today's note, and web pages saved as notes. The files stay yours and work in Obsidian. The agents look things up and, once allowed, write
  decisions down. Folders you name as private stay out of what Pi's tools give them.
- **Context bar** above the message: exactly what goes along with it, live or as a snapshot.
- **Workspace permissions**: a thing you add to a project. The agents then ask before they change files or use other tools, and never
  read files that hold secrets. Commands are recognized by their text, best effort.
- **Mode switch** in the title bar of a session, and commands for each mode and layout.

## Rules

- Chat Mode is Pi Roam's own Coding app. This plugin changes nothing in it but the added switch.
- The chat's pane can't be closed.
- A layout names surfaces by their id. One whose plugin is missing is left out and comes back with it.

## Install

From a checkout: `npm ci --ignore-scripts` in this folder, then `pi-roam plugin install <this folder>`.
