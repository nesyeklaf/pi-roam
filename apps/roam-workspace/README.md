# Workspace Mode

A session's chat beside its files, terminals, changes and other views, in one grid you arrange. Switch between Chat,
Workspace and Review in the window's title bar: it is the same session, so the conversation, a running answer and an
unsent message stay as they are.

## What it adds

- **Workspace** (app `eysen.workspace.app`): the pane grid with four layouts to start from, Development, Research, Debugging and
  Knowledge. Move, split, resize and maximize panes. A project keeps its arrangement on this device, and you can save your own.
- **Review**: the chat beside the changes the agent made.
- **Surfaces** (web registry `Surfaces`): what a pane can show. Every plugin's session views (`SessionParts`) are surfaces too.
- **Mode switch** in the title bar of a session, and commands for each mode and layout.

## Rules

- Chat Mode is Pi Roam's own Coding app. This plugin changes nothing in it but the added switch.
- The chat's pane can't be closed.
- A layout names surfaces by their id. One whose plugin is missing is left out and comes back with it.
