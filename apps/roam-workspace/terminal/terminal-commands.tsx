// The workspace's terminal command: the output of the one in focus, searched. New terminal is Pi Roam's own command.

import type { TerminalId } from "@earendil-works/pi-roam/v1/terminals";
import { type Command, SearchIcon, useCommand } from "@earendil-works/pi-roam/v1/web";
import { messages } from "../messages.ts";
import { workspacePlugin } from "../plugin.ts";
import { terminalsNow } from "./terminals-now.ts";

/** Search the output of the terminal in focus. */
export const SearchOutput: Command = {
	id: workspacePlugin.id("search-output"),
	title: messages.message("searchTerminal"),
	icon: SearchIcon,
};

/** Draws nothing: the command while a workspace shows, terminal `focused` in focus. */
export function TerminalCommands({ focused }: { readonly focused: TerminalId | undefined }) {
	useCommand(SearchOutput, focused === undefined ? undefined : () => terminalsNow.reveal(focused, undefined));
	return null;
}
