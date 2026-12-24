// Obsidian's Markdown as a grammar for Lezer: GitHub's, with frontmatter, wikilinks, embeds, tags and math. The index
// (`note-facts.ts`) and the editor read a note with the same one, so what is a link in one is a link in the other. What
// counts was taken from Obsidian 1.12.7 itself (docs/workspace-plan/phases/phase-06-pkm.md). Pure.

import { tags } from "@lezer/highlight";
import {
	type BlockContext,
	GFM,
	type InlineContext,
	type Line,
	type MarkdownConfig,
	type MarkdownExtension,
} from "@lezer/markdown";

/** Properties between two `---` lines, the first of them the note's first line. */
const FRONTMATTER: MarkdownConfig = {
	defineNodes: [{ name: "Frontmatter", block: true, style: tags.meta }],
	parseBlock: [
		{
			name: "Frontmatter",
			before: "HorizontalRule",
			parse: (cx, line) => {
				if (cx.lineStart !== 0 || !/^\uFEFF?---\s*$/.test(line.text)) return false;
				let to = 0;
				while (cx.nextLine()) {
					to = cx.lineStart + line.text.length;
					if (!/^---\s*$/.test(line.text)) continue;
					cx.nextLine();
					break;
				}
				cx.addElement(cx.elt("Frontmatter", 0, to));
				return true;
			},
		},
	],
};

const INLINE: MarkdownConfig = {
	defineNodes: [
		{ name: "MathBlock", block: true, style: tags.monospace },
		{ name: "Math", style: tags.monospace },
		{ name: "Wikilink", style: tags.link },
		{ name: "Embed", style: tags.link },
		{ name: "Tag", style: tags.labelName },
	],
	parseBlock: [{ name: "MathBlock", before: "FencedCode", parse: mathBlock, endLeaf: (_cx, line) => fence(line) }],
	parseInline: [
		{ name: "Wikilink", before: "Link", parse: wikilink },
		{ name: "Math", before: "Link", parse: math },
		{ name: "Tag", before: "Link", parse: tag },
	],
};

/** The grammar of a note's body: what follows its properties. */
export const BODY_GRAMMAR: MarkdownExtension = [GFM, INLINE];

/** The grammar of a whole note, as the editor reads it: properties never closed take the rest of the text. */
export const NOTE_GRAMMAR: MarkdownExtension = [BODY_GRAMMAR, FRONTMATTER];

/** Whether `line` opens math of its own: `$$` with nothing after its end, if that is on the line too. */
function fence(line: Line): boolean {
	return /^\$\$(?:(?!\$\$).)*(?:\$\$\s*)?$/.test(line.text.slice(line.pos));
}

/** `$$` to `$$`, on one line or several. */
function mathBlock(cx: BlockContext, line: Line): boolean {
	if (!fence(line)) return false;
	const from = cx.lineStart + line.pos;
	let closed = line.text.indexOf("$$", line.pos + 2) >= 0;
	let to = cx.lineStart + line.text.length;
	while (cx.nextLine() && !closed) {
		to = cx.lineStart + line.text.length;
		closed = line.text.includes("$$");
	}
	cx.addElement(cx.elt("MathBlock", from, to));
	return true;
}

/** A wikilink at a text's start; what stands between the brackets is the first group. */
const WIKILINK = /^\[\[((?:(?!\]\]|\[\[)[^\n])+)\]\]/;

const [BANG, BRACKET, DOLLAR, HASH] = [33, 91, 36, 35];

function wikilink(cx: InlineContext, next: number, at: number): number {
	const embed = next === BANG;
	const from = embed ? at + 1 : at;
	if (cx.char(from) !== BRACKET || cx.char(from + 1) !== BRACKET) return -1;
	const found = WIKILINK.exec(cx.slice(from, cx.end));
	return found === null ? -1 : cx.addElement(cx.elt(embed ? "Embed" : "Wikilink", at, from + found[0].length));
}

/** `$x$`, no space inside its ends and no digit after it, or `$$x$$` within a line. */
const MATH = /^\$\$[^\n]+?\$\$|^\$(?![\s$])(?:\\.|[^\\$\n])*?(?<!\s)\$(?!\d)/;

function math(cx: InlineContext, next: number, at: number): number {
	if (next !== DOLLAR) return -1;
	const found = MATH.exec(cx.slice(at, cx.end));
	return found === null ? -1 : cx.addElement(cx.elt("Math", at, at + found[0].length));
}

/** What ends a tag's name: spaces and punctuation, but for `-`, `_` and `/`. */
const TAG = /^#[^\u2000-\u206F\u2E00-\u2E7F'!"#$%&()*+,.:;<=>?@^`{|}~[\]\\\s]+/;

/** A tag starts a text, or follows a space, a mark of emphasis or another tag; never a letter, a bracket or a quote. */
function tag(cx: InlineContext, next: number, at: number): number {
	if (next !== HASH) return -1;
	const before = at === cx.offset ? "" : cx.slice(cx.offset, at);
	if (before !== "" && !/[\s*_~=[>\\]$/.test(before) && !/(?:^|\s)#[^\s#]+$/.test(before)) return -1;
	let name = TAG.exec(cx.slice(at, cx.end))?.[0];
	// `_#tag_` is a tag in italics.
	if (before.endsWith("_")) name = name?.replace(/_+$/, "");
	return name === undefined || tagName(name) === undefined ? -1 : cx.addElement(cx.elt("Tag", at, at + name.length));
}

/** The tag `text` writes, with or without its `#`; `undefined` when it is none: a number, or a character no tag has. */
export function tagName(text: string): string | undefined {
	const written = text.startsWith("#") ? text : `#${text}`;
	if (TAG.exec(written)?.[0] !== written) return undefined;
	const name = written
		.slice(1)
		.split("/")
		.filter((part) => part !== "")
		.join("/");
	return name === "" || /^\d+$/.test(name) ? undefined : name;
}
