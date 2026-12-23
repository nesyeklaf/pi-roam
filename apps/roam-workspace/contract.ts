// The plugin's contract for every host: the app's id and its modes. Data only.

import { workspacePlugin } from "./plugin.ts";

/** The app showing a session in Workspace and Review Mode. */
export const WorkspaceApp = workspacePlugin.app("app");

/** The app's modes: the free grid, and the agent's changes beside the chat. */
export const MODES = ["workspace", "review"] as const;

/** One of the app's modes (see `MODES`). Chat Mode is the coding app, none of this app's. */
export type Mode = (typeof MODES)[number];
