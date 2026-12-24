// Words in what a terminal printed, as far as it is kept: by the command that printed them where its shell tells commands
// apart, else in the whole output. Pure.

import type { TerminalId } from "@earendil-works/pi-roam/v1/terminals";
import { formatRef } from "../context/uri.ts";
import { commandText, MarkReader, terminalText } from "../terminal/marks.ts";
import { wordsIn } from "./file-text.ts";

/** A command (or a whole terminal) holding the words, by its address, with the line they are on. */
export type OutputHit = { readonly uri: string; readonly name: string; readonly quote: string };

/** What a terminal printed, as its marks tell it apart. */
type Printed = Pick<MarkReader, "marked" | "commands" | "all">;

/** What of what `terminal` `printed` holds every word of `query` on one line; the newest command first. */
export function searchPrinted(terminal: TerminalId, printed: Printed, query: string): readonly OutputHit[] {
	const words = wordsIn(query).map((word) => word.toLowerCase());
	if (words.length === 0) return [];
	const lineOf = (text: string) =>
		text
			.split("\n")
			.find((line) => {
				const own = line.toLowerCase();
				return words.every((word) => own.includes(word));
			})
			?.trim()
			.slice(0, 240);
	if (!printed.marked) {
		const quote = lineOf(terminalText(printed));
		const uri = formatRef({ kind: "terminal", terminal, part: { kind: "all" } });
		return quote === undefined ? [] : [{ uri, name: "", quote }];
	}
	return [...printed.commands].reverse().flatMap((command) => {
		const quote = lineOf(commandText(command));
		if (quote === undefined) return [];
		const uri = formatRef({ kind: "terminal", terminal, part: { kind: "command", n: command.n } });
		return [{ uri, name: command.text.split("\n")[0]?.slice(0, 120) ?? "", quote }];
	});
}

/** The same for a terminal's whole `output`, its marks still in it. */
export function searchOutput(terminal: TerminalId, output: string, query: string): readonly OutputHit[] {
	const reader = new MarkReader(terminal);
	reader.add(output);
	return searchPrinted(terminal, reader, query);
}
