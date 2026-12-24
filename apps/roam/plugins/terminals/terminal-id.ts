// A terminal's id. A module of its own: the contract shares `own.ts`'s names, which are declared with it.

import { type Brand, str } from "@earendil-works/pi-roam/v1";

/** A terminal's id, the plugin's own (one per opened terminal, never reused). */
export type TerminalId = Brand<string, "pi.terminals.terminal">;

/** A terminal's id, checked at the wire. */
export const TerminalId = str<TerminalId>({ min: 1, max: 64, pattern: "^[A-Za-z0-9_-]+$" });
