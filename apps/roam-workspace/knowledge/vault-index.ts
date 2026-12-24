// A vault's notes in memory: what each says of itself, who links to whom, and the search over their whole text. Built from
// the files and never written anywhere: Obsidian and Pi read the same folder. Every answer is for somebody who sees `all`
// notes, a person, or the `public` ones, the agents: a private note is then in no answer, not even as a link's end. Pure.

import { type NoteFacts, noteFacts } from "./note-facts.ts";
import { VaultPaths } from "./note-links.ts";
import { folded, noteQuery, scoreOf } from "./note-query.ts";

/** Which notes an answer may tell of (see the file's head). */
export type Sees = "all" | "public";

/** How much text is kept to search, in characters: notes past it are found by name, tag and link alone. */
export const TEXT_MAX = 64 * 1024 * 1024;

type Note = {
	readonly path: string;
	readonly facts: NoteFacts;
	/** The whole text, folded; `undefined` when there was no room for it. */
	readonly text: string | undefined;
	/** The text's lines as written, for what an answer quotes. */
	readonly written: string | undefined;
	readonly changed: number;
};

/** A note in a list of them. */
export type NoteRow = {
	readonly path: string;
	readonly name: string;
	readonly private: boolean;
	readonly tags: readonly string[];
	readonly changed: number;
	/** Where its text was taken from; `null` for one's own. */
	readonly source: string | null;
};

/** A note a search found: where in it, and that line. */
export type NoteHit = NoteRow & { readonly line: number | null; readonly quote: string };

/** A note linking to another: from which line, and that line. */
export type Backlink = {
	readonly path: string;
	readonly name: string;
	readonly private: boolean;
	readonly line: number;
	readonly quote: string;
};

/** Where a note's link leads; `path` `null`: nowhere yet. */
export type Outgoing = { readonly target: string; readonly path: string | null; readonly line: number };

/** Notes and the links between them, by the notes' places in `notes`. */
export type NoteGraph = {
	readonly notes: readonly {
		readonly path: string;
		readonly name: string;
		readonly private: boolean;
		readonly links: number;
	}[];
	readonly links: readonly { readonly from: number; readonly to: number }[];
	/** How many more notes there are. */
	readonly more: number;
};

/** The longest line quoted. */
const QUOTE_MAX = 240;

/** A vault's index (see the file's head). */
export class VaultIndex {
	readonly #notes = new Map<string, Note>();
	readonly #files = new Set<string>();
	readonly #paths = new VaultPaths();
	#private: readonly string[] = [];
	#kept = 0;
	/** Who links to each file, by its path: made when first asked for after a change. */
	#backlinks: ReadonlyMap<string, readonly { readonly from: Note; readonly line: number }[]> | undefined;

	/** Takes in note `path` as its file holds it. */
	put(path: string, text: string, changed: number): void {
		this.delete(path);
		const room = this.#kept + text.length <= TEXT_MAX;
		this.#notes.set(path, {
			path,
			facts: noteFacts(path, text),
			text: room ? folded(text) : undefined,
			written: room ? text : undefined,
			changed,
		});
		if (room) this.#kept += text.length;
		this.#paths.add(path);
	}

	/** Takes in a file that is no note, or a note too large to read: links lead to it. */
	putFile(path: string): void {
		this.delete(path);
		this.#files.add(path);
		this.#paths.add(path);
	}

	/** Leaves out what was at `path`. */
	delete(path: string): void {
		this.#backlinks = undefined;
		this.#kept -= this.#notes.get(path)?.written?.length ?? 0;
		if (this.#notes.delete(path) || this.#files.delete(path)) this.#paths.delete(path);
	}

	/** Says which folders (from the vault, with `/`) are private. */
	setPrivate(folders: readonly string[]): void {
		this.#private = folders;
	}

	/** Whether `path` is in a private folder. */
	isPrivate(path: string): boolean {
		return below(path, this.#private);
	}

	/** How many notes there are for `sees`, and how many of them have no text to search. */
	count(sees: Sees): { readonly notes: number; readonly unread: number } {
		const seen = this.#seen(sees);
		return { notes: seen.length, unread: seen.filter(({ text }) => text === undefined).length };
	}

	/** Whether there is a note at `path` for `sees`. */
	has(path: string, sees: Sees): boolean {
		return this.#notes.has(path) && (sees === "all" || !this.isPrivate(path));
	}

	/** When the note at `path` last changed, for whoever reads it again only then. */
	changedAt(path: string): number | undefined {
		return this.#notes.get(path)?.changed;
	}

	/** Every file taken in. */
	paths(): readonly string[] {
		return [...this.#notes.keys(), ...this.#files];
	}

	/** What the note at `path` says of itself. */
	facts(path: string, sees: Sees): NoteFacts | undefined {
		return this.has(path, sees) ? this.#notes.get(path)?.facts : undefined;
	}

	/** The notes answering `text` (`note-query.ts`), the best first; every note, the newest first, for an empty one. */
	search(text: string, limit: number, sees: Sees): { readonly hits: readonly NoteHit[]; readonly total: number } {
		const query = noteQuery(text);
		const words = query.flatMap((term) => (term.kind === "text" && !term.not ? [term.text] : []));
		const found = this.#seen(sees)
			.map((note) => ({ note, score: scoreOf(query, note.path, note.facts, note.text ?? "") }))
			.filter(({ score }) => score > 0)
			.sort((a, b) => b.score - a.score || b.note.changed - a.note.changed || (a.note.path < b.note.path ? -1 : 1));
		return {
			total: found.length,
			hits: found.slice(0, limit).map(({ note }) => {
				const at = Math.min(...words.map((word) => note.text?.indexOf(word) ?? -1).filter((each) => each >= 0));
				const line = Number.isFinite(at) ? countLines(note.text!, at) : null;
				return { ...this.#row(note), line, quote: line === null ? "" : quoted(note, line) };
			}),
		};
	}

	/** The notes whose text is kept, for finding them by meaning: private ones too, and told apart when they are found. */
	texts(): readonly { readonly path: string; readonly name: string; readonly text: string }[] {
		return [...this.#notes.values()].flatMap(({ path, facts, written }) =>
			written === undefined ? [] : [{ path, name: facts.name, text: written }],
		);
	}

	/** The note at `path` as a list of them shows it. */
	row(path: string, sees: Sees): NoteRow | undefined {
		return this.has(path, sees) ? this.#row(this.#notes.get(path)!) : undefined;
	}

	/** Every tag with how many notes have it, tags above included, by name. */
	tags(sees: Sees): readonly { readonly tag: string; readonly notes: number }[] {
		const counts = new Map<string, { tag: string; notes: number }>();
		for (const { facts } of this.#seen(sees)) {
			const own = new Map<string, string>();
			for (const tag of facts.tags) {
				const parts = tag.split("/");
				for (let n = 1; n <= parts.length; n++) {
					const above = parts.slice(0, n).join("/");
					if (!own.has(folded(above))) own.set(folded(above), above);
				}
			}
			for (const [key, tag] of own) {
				const there = counts.get(key);
				if (there === undefined) counts.set(key, { tag, notes: 1 });
				else there.notes++;
			}
		}
		return [...counts.values()].sort((a, b) => a.tag.localeCompare(b.tag));
	}

	/** The notes linking to `path`, a line each, by their paths. */
	backlinks(path: string, sees: Sees): readonly Backlink[] {
		const all = this.#linked().get(path) ?? [];
		return all
			.filter(({ from }) => from.path !== path && this.has(from.path, sees))
			.map(({ from, line }) => ({ ...this.#named(from), line, quote: quoted(from, line) }))
			.sort((a, b) => (a.path === b.path ? a.line - b.line : a.path < b.path ? -1 : 1));
	}

	/** Where the links of note `path` lead. */
	outgoing(path: string, sees: Sees): readonly Outgoing[] {
		return (this.facts(path, sees)?.links ?? []).map(({ target, line }) => ({
			target,
			path: this.resolve(target, path, sees)?.path ?? null,
			line,
		}));
	}

	/** The file `target` leads to from note `from`, at the line of its `part` (a heading's or a block's). */
	resolve(
		target: string,
		from: string,
		sees: Sees,
		part = "",
	): { readonly path: string; readonly line: number | null } | undefined {
		const path = this.#paths.resolve(target, from);
		if (path === undefined || (sees === "public" && this.isPrivate(path))) return undefined;
		return { path, line: lineOfPart(this.#notes.get(path)?.facts, part) };
	}

	/** The shortest text of a link to `path`. */
	linkTo(path: string): string {
		return this.#paths.linkTo(path);
	}

	/** What a link can be completed to: every note with its aliases, and the other files. */
	names(sees: Sees): readonly { readonly path: string; readonly link: string; readonly aliases: readonly string[] }[] {
		const files = [...this.#files].filter((path) => sees === "all" || !this.isPrivate(path));
		return [
			...this.#seen(sees).map(({ path, facts }) => ({ path, link: this.linkTo(path), aliases: facts.aliases })),
			...files.map((path) => ({ path, link: this.linkTo(path), aliases: [] })),
		];
	}

	/** The notes and their links: all, or those within `steps` links of `around`; the best linked first, `limit` at most. */
	graph(around: string | null, steps: number, limit: number, sees: Sees): NoteGraph {
		const between = new Map<string, Set<string>>();
		const join = (a: string, b: string) => {
			const there = between.get(a);
			if (there === undefined) between.set(a, new Set([b]));
			else there.add(b);
		};
		for (const [to, links] of this.#linked()) {
			if (!this.has(to, sees)) continue;
			for (const { from } of links) {
				if (from.path === to || !this.has(from.path, sees)) continue;
				join(from.path, to);
				join(to, from.path);
			}
		}
		let chosen: readonly string[];
		if (around === null) chosen = this.#seen(sees).map(({ path }) => path);
		else {
			const near = new Set(this.has(around, sees) ? [around] : []);
			for (let step = 0; step < steps; step++)
				for (const path of [...near]) for (const next of between.get(path) ?? []) near.add(next);
			chosen = [...near];
		}
		const links = (path: string) => between.get(path)?.size ?? 0;
		const shown = [...chosen]
			.sort((a, b) => Number(b === around) - Number(a === around) || links(b) - links(a) || (a < b ? -1 : 1))
			.slice(0, limit);
		const places = new Map(shown.map((path, place) => [path, place]));
		const pairs: { from: number; to: number }[] = [];
		for (const [path, place] of places)
			for (const other of between.get(path) ?? []) {
				const end = places.get(other);
				if (end !== undefined && place < end) pairs.push({ from: place, to: end });
			}
		return {
			notes: shown.map((path) => ({ ...this.#named(this.#notes.get(path)!), links: links(path) })),
			links: pairs,
			more: chosen.length - shown.length,
		};
	}

	#seen(sees: Sees): readonly Note[] {
		const all = [...this.#notes.values()];
		return sees === "all" ? all : all.filter(({ path }) => !this.isPrivate(path));
	}

	#linked() {
		if (this.#backlinks !== undefined) return this.#backlinks;
		const found = new Map<string, { from: Note; line: number }[]>();
		for (const from of this.#notes.values())
			for (const { target, line } of from.facts.links) {
				const to = this.#paths.resolve(target, from.path);
				if (to === undefined) continue;
				const there = found.get(to);
				if (there === undefined) found.set(to, [{ from, line }]);
				else if (there.at(-1)?.from !== from || there.at(-1)?.line !== line) there.push({ from, line });
			}
		this.#backlinks = found;
		return found;
	}

	#named({ path, facts }: Note) {
		return { path, name: facts.name, private: this.isPrivate(path) };
	}

	#row(note: Note): NoteRow {
		return { ...this.#named(note), tags: note.facts.tags, changed: note.changed, source: note.facts.source ?? null };
	}
}

/** Whether `path` is one of `folders` or below one; compared without case, as Windows and macOS find files. */
export function below(path: string, folders: readonly string[]): boolean {
	const own = `${path.toLowerCase()}/`;
	return folders.some((folder) => own.startsWith(`${folder.toLowerCase()}/`));
}

/** The line of heading or block `part` in a note; `null` without one. A nested part (`A#B`) is its last heading. */
function lineOfPart(facts: NoteFacts | undefined, part: string): number | null {
	if (facts === undefined || part === "") return null;
	if (part.startsWith("^")) {
		const id = part.slice(1).toLowerCase();
		return facts.blocks.find((block) => block.id.toLowerCase() === id)?.line ?? null;
	}
	const wanted = plainHeading(part.split("#").at(-1) ?? "");
	return facts.headings.find(({ text }) => plainHeading(text) === wanted)?.line ?? null;
}

/** A heading as links write it: without the characters a link can't hold. */
function plainHeading(text: string): string {
	return folded(text)
		.replace(/[[\]|#^:]+/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

/** The 1-based line `at` is in. */
function countLines(text: string, at: number): number {
	let line = 1;
	for (let found = text.indexOf("\n"); found >= 0 && found < at; found = text.indexOf("\n", found + 1)) line++;
	return line;
}

function quoted({ written }: Note, line: number): string {
	return (written?.split("\n", line)[line - 1] ?? "").trim().slice(0, QUOTE_MAX);
}
