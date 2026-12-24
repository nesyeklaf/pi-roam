// What a note says of itself, read from its text: its title, properties, tags, headings, blocks and links. The index keeps
// these; the text stays the file's. Pure.

import { parser } from "@lezer/markdown";
import { parseDocument } from "yaml";
import { BODY_GRAMMAR, tagName } from "./note-grammar.ts";

/** A link a note writes: to `target` (`""`: the note itself), a heading or a block of it, at a 1-based line. */
export type NoteLink = {
	readonly target: string;
	/** What of the target: `Heading`, `Heading#Below it` or `^block`; `""`: all of it. */
	readonly part: string;
	/** The words it shows, when it names some. */
	readonly words: string | undefined;
	readonly embed: boolean;
	readonly line: number;
};

/** A heading: its level, its text and its line. */
export type Heading = { readonly level: number; readonly text: string; readonly line: number };

/** What a note says of itself (see the file's head). */
export type NoteFacts = {
	/** Its name: the file's, as Obsidian shows it. */
	readonly name: string;
	readonly aliases: readonly string[];
	/** Its tags as first written, each once. */
	readonly tags: readonly string[];
	readonly headings: readonly Heading[];
	/** The ids of its blocks, with their lines. */
	readonly blocks: readonly { readonly id: string; readonly line: number }[];
	readonly links: readonly NoteLink[];
	/** Where it was taken from, when it says so: a clip of a web page. */
	readonly source: string | undefined;
};

const PARSER = parser.configure(BODY_GRAMMAR);

/** The properties at a note's start, `---` to `---`. */
const FRONTMATTER = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)(?:^)---[ \t]*(?:\r?\n|$)/m;

/** What the note at `path` (from its vault, with `/`) says of itself in `text`. */
export function noteFacts(path: string, text: string): NoteFacts {
	const found = FRONTMATTER.exec(text);
	// Matched at the very start alone: `m` is there for the end's line.
	const front = found?.index === 0 ? found : null;
	const start = front?.[0].length ?? (text.startsWith("\uFEFF") ? 1 : 0);
	const body = text.slice(start);
	const lines = lineStarts(text);
	const at = (offset: number): number => lineAt(lines, start + offset);
	const { properties, ...given } = propertiesOf(front?.[1] ?? "");
	const links: NoteLink[] = [];
	const headings: Heading[] = [];
	const tags = new Map<string, string>();
	const tagged = (name: string) => {
		if (!tags.has(name.toLowerCase())) tags.set(name.toLowerCase(), name);
	};
	for (const name of given.tags) tagged(name);
	/** What holds no block's id. */
	const closed: { readonly from: number; readonly to: number }[] = [];
	PARSER.parse(body).iterate({
		enter: ({ name, from, to, node }) => {
			const written = () => body.slice(from, to);
			switch (name) {
				case "Wikilink":
				case "Embed":
					links.push({ ...wikilinkOf(written()), embed: name === "Embed", line: at(from) });
					return false;
				case "Tag": {
					const tag = tagName(written());
					if (tag !== undefined) tagged(tag);
					return false;
				}
				case "Link":
				case "Image": {
					const url = node.getChild("URL");
					const link = url === null ? undefined : fileLink(body.slice(url.from, url.to));
					if (link !== undefined) {
						const words = /^!?\[([\s\S]*?)\]\(/.exec(written())?.[1];
						links.push({ ...link, words: words || undefined, embed: name === "Image", line: at(from) });
					}
					return true;
				}
				case "FencedCode":
				case "CodeBlock":
				case "MathBlock":
				case "HTMLBlock":
				case "CommentBlock":
					closed.push({ from, to });
					return false;
			}
			const level = /^(?:ATX|Setext)Heading(\d)$/.exec(name)?.[1];
			if (level !== undefined) headings.push({ level: Number(level), text: headingText(written()), line: at(from) });
			return true;
		},
	});
	for (const [n, value] of propertyLinks(properties, front?.[1] ?? ""))
		links.push({ ...wikilinkOf(value), embed: false, line: n });
	return {
		name: nameOf(path),
		aliases: given.aliases,
		tags: [...tags.values()],
		headings,
		blocks: blocksOf(body, closed, at),
		links,
		source: given.source,
	};
}

/** A note's name: its file's without the folder and `.md`. */
export function nameOf(path: string): string {
	return path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");
}

/** What `[[target#part|words]]` (or its embed) names. */
export function wikilinkOf(written: string): Pick<NoteLink, "target" | "part" | "words"> {
	const inner = written.replace(/^!?\[\[/, "").replace(/\]\]$/, "");
	const bar = inner.indexOf("|");
	// In a table the bar is escaped.
	const to = (bar < 0 ? inner : inner.slice(0, bar)).replace(/\\$/, "");
	const words = bar < 0 ? undefined : inner.slice(bar + 1).trim();
	return { ...partsOf(to), words: words || undefined };
}

function partsOf(to: string): Pick<NoteLink, "target" | "part"> {
	const hash = to.indexOf("#");
	return hash < 0
		? { target: to.trim(), part: "" }
		: { target: to.slice(0, hash).trim(), part: to.slice(hash + 1).trim() };
}

/** What a Markdown link's address names in the vault; `undefined`: an address of the web or another program. */
export function fileLink(url: string): Pick<NoteLink, "target" | "part"> | undefined {
	const plain = url.replace(/^<|>$/g, "");
	if (/^[a-z][a-z0-9+.-]+:/i.test(plain) || plain.startsWith("//") || plain === "") return undefined;
	try {
		return partsOf(decodeURIComponent(plain));
	} catch {
		return partsOf(plain);
	}
}

/** A heading's text without its marks. */
function headingText(written: string): string {
	const [first = ""] = written.split(/\r?\n/);
	return first
		.replace(/^\s*#+(?:\s+|$)/, "")
		.replace(/\s+#+\s*$/, "")
		.trim();
}

/** The ids `^id` ending a line outside of code and math. */
function blocksOf(
	body: string,
	closed: readonly { readonly from: number; readonly to: number }[],
	at: (offset: number) => number,
): NoteFacts["blocks"] {
	const found: { id: string; line: number }[] = [];
	for (const match of body.matchAll(/(?:^|[ \t])\^([A-Za-z0-9-]+)[ \t]*\r?$/gm))
		if (!closed.some(({ from, to }) => match.index >= from && match.index < to))
			found.push({ id: match[1]!, line: at(match.index) });
	return found;
}

/** What a note's properties say; a text that is no YAML says nothing, as in Obsidian. */
function propertiesOf(yaml: string): {
	readonly properties: Readonly<Record<string, unknown>>;
	readonly aliases: readonly string[];
	readonly tags: readonly string[];
	readonly source: string | undefined;
} {
	const properties = recordIn(yaml);
	const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : [value]);
	const texts = (value: unknown) =>
		list(value).filter((each): each is string => typeof each === "string" && each !== "");
	const named = (name: string) =>
		Object.entries(properties).find(([key, value]) => key.toLowerCase() === name && value !== null)?.[1];
	return {
		properties,
		aliases: texts(named("aliases")),
		tags: texts(named("tags")).flatMap((each) => tagName(each.trim()) ?? []),
		source: typeof properties.source === "string" ? properties.source : undefined,
	};
}

/** The properties `yaml` writes: a file's text, so whatever it holds is looked at before it is used. */
function recordIn(yaml: string): Readonly<Record<string, unknown>> {
	if (yaml.trim() === "") return {};
	try {
		const document = parseDocument(yaml, { schema: "core", logLevel: "silent" });
		// The parser counts aliases (`*a`) and stops at 100: a few lines of them could grow to any size.
		const value: unknown = document.errors.length > 0 ? undefined : document.toJS();
		return typeof value === "object" && value !== null && !Array.isArray(value)
			? (value as Record<string, unknown>)
			: {};
	} catch {
		return {};
	}
}

/** The wikilinks that are a property's whole text, with their lines. */
function* propertyLinks(properties: Readonly<Record<string, unknown>>, yaml: string): Generator<[number, string]> {
	const lines = yaml.split("\n");
	for (const value of textsIn(properties)) {
		if (!/^\[\[[^\]\n]+\]\]$/.test(value)) continue;
		yield [
			Math.max(
				0,
				lines.findIndex((line) => line.includes(value)),
			) + 2,
			value,
		];
	}
}

/** Every text in `value`, however deep. */
function* textsIn(value: unknown): Generator<string> {
	if (typeof value === "string") yield value;
	else if (typeof value === "object" && value !== null) for (const each of Object.values(value)) yield* textsIn(each);
}

/** Where each line of `text` starts. */
function lineStarts(text: string): readonly number[] {
	const starts = [0];
	for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1)) starts.push(at + 1);
	return starts;
}

/** The 1-based line `offset` is in. */
function lineAt(starts: readonly number[], offset: number): number {
	let [low, high] = [0, starts.length - 1];
	while (low < high) {
		const middle = (low + high + 1) >> 1;
		if (starts[middle]! <= offset) low = middle;
		else high = middle - 1;
	}
	return low + 1;
}
