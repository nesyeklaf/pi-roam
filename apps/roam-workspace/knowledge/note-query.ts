// What a search of notes asks for: words, "a phrase", tag:name or #name, path:part, and -anything to leave out. Pure.

import type { NoteFacts } from "./note-facts.ts";

/** One thing a note must have, or must not (`not`). */
type Term =
	| { readonly kind: "text"; readonly text: string; readonly not: boolean }
	| { readonly kind: "tag"; readonly tag: string; readonly not: boolean }
	| { readonly kind: "path"; readonly path: string; readonly not: boolean };

/** What a search asks for (see the file's head). */
export type NoteQuery = readonly Term[];

/** The query `text` writes. */
export function noteQuery(text: string): NoteQuery {
	return [...text.matchAll(/(-?)(?:"([^"]*)"|(\S+))/g)].flatMap(([, minus, phrase, word = ""]): Term[] => {
		const not = minus === "-";
		if (phrase !== undefined) return phrase.trim() === "" ? [] : [{ kind: "text", text: folded(phrase), not }];
		const tag = /^(?:tag:#?|#)(.+)$/i.exec(word)?.[1];
		if (tag !== undefined) return [{ kind: "tag", tag: folded(tag).replace(/\/+$/, ""), not }];
		const path = /^path:(.+)$/i.exec(word)?.[1];
		if (path !== undefined) return [{ kind: "path", path: folded(path), not }];
		return word === "" ? [] : [{ kind: "text", text: folded(word), not }];
	});
}

/** `text` as it is compared: without case, its accents each written the one way. */
export function folded(text: string): string {
	return text.normalize("NFC").toLowerCase();
}

/** Whether a note with `tags` has `tag` or one below it (`a` has `a/b`). */
export function hasTag(tags: readonly string[], tag: string): boolean {
	return tags.some((each) => {
		const own = folded(each);
		return own === tag || own.startsWith(`${tag}/`);
	});
}

/** How well a note answers `query`, `0` when it doesn't; `text` is its whole text, folded. */
export function scoreOf(
	query: NoteQuery,
	path: string,
	{ name, aliases, tags, headings }: NoteFacts,
	text: string,
): number {
	let score = 1;
	for (const term of query) {
		const found = termScore(term, path, name, aliases, tags, headings, text);
		if (term.not ? found > 0 : found === 0) return 0;
		if (!term.not) score += found;
	}
	return score;
}

function termScore(
	term: Term,
	path: string,
	name: string,
	aliases: NoteFacts["aliases"],
	tags: NoteFacts["tags"],
	headings: NoteFacts["headings"],
	text: string,
): number {
	switch (term.kind) {
		case "tag":
			return hasTag(tags, term.tag) ? 5 : 0;
		case "path":
			return folded(path).includes(term.path) ? 1 : 0;
		case "text": {
			const named = [name, ...aliases].map(folded);
			if (named.includes(term.text)) return 100;
			if (named.some((each) => each.startsWith(term.text))) return 40;
			if (named.some((each) => each.includes(term.text))) return 20;
			if (headings.some((heading) => folded(heading.text).includes(term.text))) return 10;
			return text.includes(term.text) ? 2 : 0;
		}
	}
}
