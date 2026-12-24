// The terminals plugin's contract (`@earendil-works/pi-roam/v1/terminals`): a terminal's id, a session's terminals and the
// message catalog. Terminals are kept by the machine, so a program outlives the page, an apply, a restart and a dropped
// connection; what the agents' tools and the attach socket reach them through is the plugin's own (`own.ts`).

import { int, obj, type Static } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { terminalsPlugin } from "./plugin.ts";
import { TerminalId } from "./terminal-id.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";
// A session's terminals: the list, opening and closing, a terminal's output and typing into it.
export { type TerminalRow, type TerminalScreen, Terminals } from "./own.ts";
// Output as plain text, line by line as a terminal would show it.
export { plainText } from "./plain-text.ts";
export { TerminalId } from "./terminal-id.ts";

/**
 * The terminal a call used, by its id and window number: what the open, send, read and capture tools keep as a script's
 * call's subject (and a call's details), so its card links to the terminal also after the script settled.
 */
export const TerminalSubject = obj({ terminal: TerminalId, window: int() });

/** The terminal a call used (see `TerminalSubject`). */
export type TerminalSubject = Static<typeof TerminalSubject>;

/** The terminal tools' switches, in the order Settings shows them: each the last part of its tool's name. */
export const TERMINAL_SWITCHES = ["open", "send", "read", "capture", "list", "close"] as const;

/**
 * The terminal tools (`pi.terminals.tools`): one switch per tool, seeded in Pi with every tool on; Use gives the agents
 * those switched on (`toolSwitches`).
 */
export const TerminalToolsKind = terminalsPlugin.thing("tools", toolSwitches(TERMINAL_SWITCHES, "Terminal tools"));
