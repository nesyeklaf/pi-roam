// The terminals plugin's web contract (`@earendil-works/pi-roam/v1/web/terminals`): its side entry's token.
// Another page part (a tool card's "Open window N") opens a terminal beside the conversation through it. And one terminal
// alone (`SessionTerminal`), for a page placing several.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";
import type { TerminalId } from "./contract.ts";

/** The plugin's names on the page: its side entry's token. */
const terminalsWeb = plugin("pi.terminals");

/** The Terminals pane, a side entry of `SessionParts` showing one terminal (none: the session's newest running one). */
export const TerminalsPane = terminalsWeb.sidePart<TerminalId | undefined>("pane");

/** What `SessionTerminal` takes: the session and one of its terminals. */
export type SessionTerminalProps = { readonly session: SessionId; readonly terminal: TerminalId };

/**
 * One terminal, live, filling its place: typed into by a person with Use on its machine, watched with Read alone. The
 * pane's list, switcher and footer are not part of it.
 */
export const SessionTerminal = terminalsWeb.component<SessionTerminalProps>("session-terminal");
