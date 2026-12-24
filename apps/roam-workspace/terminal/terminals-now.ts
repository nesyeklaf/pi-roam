// What the page knows of the terminals open in a workspace: each one's row, its title and what its marks told, kept while
// the page lives, so the tabs, the context and the notices read it without a hold of their own. Written by
// `watch-terminals.tsx` alone, but for where to look (`reveal`) and the terminals still being set up.

import type { TerminalId, TerminalRow } from "@earendil-works/pi-roam/v1/terminals";
import type { View } from "../core/layout.ts";
import { SURFACE } from "../core/presets.ts";
import { type Command, failed } from "./marks.ts";

/** A terminal as the page knows it. */
export type TerminalNow = {
	readonly row: TerminalRow;
	/** The title its program set (`""`: none). */
	readonly title: string;
	readonly reachable: boolean;
	/** Whether its shell tells its commands apart. */
	readonly marked: boolean;
	readonly commands: readonly Command[];
	/** Everything it printed, for one without marks. */
	readonly all: string;
};

/** What a terminal does now. */
export type TerminalState =
	| { readonly kind: "ready" }
	/** `text` undefined: its shell can't tell what runs, or whether anything does. */
	| { readonly kind: "running"; readonly text: string | undefined }
	| { readonly kind: "failed"; readonly command: Command }
	| { readonly kind: "ended"; readonly exitCode: number | null }
	| { readonly kind: "unreachable" };

/** The terminal view of `terminal`, or the one offering terminals. */
export function terminalView(terminal?: TerminalId): View {
	return { surface: SURFACE.terminals, tabs: "each", piece: terminal === undefined ? [] : [terminal] };
}

/** The terminal `view` shows, if it shows one. */
export function terminalOf(view: View): TerminalId | undefined {
	// Checked where it is used: the server refuses an id that is no terminal of the session.
	return view.surface === SURFACE.terminals ? (view.piece[0] as TerminalId | undefined) : undefined;
}

/** What terminal `now` does. */
export function stateOf({ row, reachable, marked, commands }: TerminalNow): TerminalState {
	if (row.run.kind === "ended") return { kind: "ended", exitCode: row.run.exitCode };
	if (!reachable) return { kind: "unreachable" };
	const last = commands.at(-1);
	if (!marked) return { kind: "running", text: undefined };
	if (last?.run.kind === "running") return { kind: "running", text: last.text };
	return last !== undefined && failed(last) ? { kind: "failed", command: last } : { kind: "ready" };
}

class TerminalsNow {
	#now: ReadonlyMap<TerminalId, TerminalNow> = new Map();
	#starting: ReadonlySet<TerminalId> = new Set();
	#wanted: ReadonlyMap<TerminalId, number | undefined> = new Map();
	readonly #listeners = new Set<() => void>();

	/** Calls `listener` at each change, until the answer is called. */
	readonly subscribe = (listener: () => void): (() => void) => {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	};

	/** Every terminal known; another map at each change. */
	readonly all = (): ReadonlyMap<TerminalId, TerminalNow> => this.#now;

	/** The terminals whose shell is being set up. */
	readonly starting = (): ReadonlySet<TerminalId> => this.#starting;

	/** Where a terminal's commands are to be shown, by a press on a reference: the command, or none in particular. */
	readonly wanted = (): ReadonlyMap<TerminalId, number | undefined> => this.#wanted;

	set(terminal: TerminalId, now: TerminalNow): void {
		this.#now = new Map(this.#now).set(terminal, now);
		this.#tell();
	}

	start(terminal: TerminalId, starting: boolean): void {
		const next = new Set(this.#starting);
		if (starting) next.add(terminal);
		else next.delete(terminal);
		this.#starting = next;
		this.#tell();
	}

	/** Asks for `terminal`'s commands to be shown, at command `n`. */
	reveal(terminal: TerminalId, n: number | undefined): void {
		this.#wanted = new Map(this.#wanted).set(terminal, n);
		this.#tell();
	}

	/** The reveal of `terminal` is done. */
	revealed(terminal: TerminalId): void {
		if (!this.#wanted.has(terminal)) return;
		const next = new Map(this.#wanted);
		next.delete(terminal);
		this.#wanted = next;
		this.#tell();
	}

	#tell(): void {
		for (const listener of this.#listeners) listener();
	}
}

/** The page's terminals. */
export const terminalsNow = new TerminalsNow();
