// A note as it reads, in the editor: Markdown's marks are hidden but on the lines the person is on, headings are large, and
// links, embeds and tags are their words. The text stays what the file holds. A press follows a link; on the line being
// edited it takes the platform's command key, or that key with Enter at the caret.

import { syntaxTree } from "@codemirror/language";
import { type EditorState, Facet, Prec, type Range, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, keymap, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { fileLink, wikilinkOf } from "./note-facts.ts";
import { tagName } from "./note-grammar.ts";

/** What a press in a note leads to. */
export type Followed =
	| { readonly kind: "note"; readonly target: string; readonly part: string }
	| { readonly kind: "address"; readonly url: string }
	| { readonly kind: "tag"; readonly tag: string };

/** Follows what was pressed. */
export const follows = Facet.define<(to: Followed) => void>();

/** Says which targets of the note's links lead nowhere yet, in lower case. */
export const setMissing = StateEffect.define<ReadonlySet<string>>();

const MISSING = StateField.define<ReadonlySet<string>>({
	create: () => new Set(),
	update: (before, { effects }) => effects.find((effect) => effect.is(setMissing))?.value ?? before,
});

const HIDDEN = Decoration.replace({});
const LINK = Decoration.mark({ class: "cm-note-link" });
const LINK_MISSING = Decoration.mark({ class: "cm-note-link cm-note-missing" });
const TAG = Decoration.mark({ class: "cm-note-link cm-note-tag" });
const HEADINGS = [1, 2, 3, 4, 5, 6].map((level) => Decoration.line({ class: `cm-note-h${level}` }));

/** The lines the person is on; none while the editor hasn't the focus. */
function linesWorkedOn(view: EditorView): (from: number, to: number) => boolean {
	const { state, hasFocus } = view;
	const ranges = hasFocus
		? state.selection.ranges.map(({ from, to }) => [state.doc.lineAt(from).from, state.doc.lineAt(to).to] as const)
		: [];
	return (from, to) => ranges.some(([start, end]) => from <= end && to >= start);
}

function drawn(view: EditorView): DecorationSet {
	const { state } = view;
	const worked = linesWorkedOn(view);
	const missing = state.field(MISSING);
	const found: Range<Decoration>[] = [];
	const hide = (from: number, to: number) => {
		// A plugin may hide no line's end.
		if (from < to && !worked(from, to) && state.doc.lineAt(from).to >= to) found.push(HIDDEN.range(from, to));
	};
	const mark = (decoration: Decoration, from: number, to: number) => {
		if (from < to) found.push(decoration.range(from, to));
	};
	const lookOf = (target: string) => (missing.has(target.toLowerCase()) ? LINK_MISSING : LINK);
	for (const { from, to } of view.visibleRanges)
		syntaxTree(state).iterate({
			from,
			to,
			enter: ({ name, from: start, to: end, node }) => {
				const heading = /^(?:ATX|Setext)Heading(\d)$/.exec(name)?.[1];
				if (heading !== undefined) found.push(HEADINGS[Number(heading) - 1]!.range(state.doc.lineAt(start).from));
				switch (name) {
					case "HeaderMark":
						if (node.parent?.name.startsWith("ATX"))
							hide(start, state.sliceDoc(end, end + 1) === " " ? end + 1 : end);
						return;
					case "EmphasisMark":
					case "StrikethroughMark":
						return hide(start, end);
					case "CodeMark":
						if (node.parent?.name === "InlineCode") hide(start, end);
						return;
					case "Link": {
						const [open, close] = node.getChildren("LinkMark");
						const url = node.getChild("URL");
						if (open === undefined || close === undefined || url === null) return;
						const link = fileLink(state.sliceDoc(url.from, url.to));
						hide(open.from, open.to);
						mark(link === undefined ? LINK : lookOf(link.target), open.to, close.from);
						hide(close.from, end);
						return;
					}
					case "Wikilink":
					case "Embed": {
						const text = state.sliceDoc(start, end);
						const inner = start + text.indexOf("[[") + 2;
						const bar = text.indexOf("|");
						const words = bar < 0 ? inner : start + bar + 1;
						hide(start, words);
						mark(lookOf(wikilinkOf(text).target), words, end - 2);
						hide(end - 2, end);
						return;
					}
					case "Tag":
						return mark(TAG, start, end);
				}
			},
		});
	return Decoration.set(found, true);
}

const PREVIEW = ViewPlugin.fromClass(
	class {
		drawn: DecorationSet;
		constructor(view: EditorView) {
			this.drawn = drawn(view);
		}
		update({ docChanged, viewportChanged, selectionSet, focusChanged, startState, state, view }: ViewUpdate) {
			if (
				docChanged ||
				viewportChanged ||
				selectionSet ||
				focusChanged ||
				startState.field(MISSING) !== state.field(MISSING) ||
				syntaxTree(startState) !== syntaxTree(state)
			)
				this.drawn = drawn(view);
		}
	},
	{ decorations: (plugin) => plugin.drawn },
);

/** What the link, tag or address at `at` in `state` leads to. */
export function followedAt(state: EditorState, at: number): Followed | undefined {
	for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(at, 1); node !== null; node = node.parent) {
		const text = state.sliceDoc(node.from, node.to);
		switch (node.name) {
			case "Wikilink":
			case "Embed": {
				const { target, part } = wikilinkOf(text);
				return { kind: "note", target, part };
			}
			case "Tag": {
				const tag = tagName(text);
				return tag === undefined ? undefined : { kind: "tag", tag };
			}
			case "Link":
			case "Image":
			case "Autolink": {
				const url = node.getChild("URL");
				if (url === null) return undefined;
				const written = state.sliceDoc(url.from, url.to);
				const link = fileLink(written);
				return link === undefined ? { kind: "address", url: written } : { kind: "note", ...link };
			}
			case "URL":
				if (node.parent?.name === "Paragraph") return { kind: "address", url: text };
		}
	}
	return undefined;
}

function follow(state: EditorState, at: number): boolean {
	const to = followedAt(state, at);
	if (to === undefined) return false;
	for (const act of state.facet(follows)) act(to);
	return true;
}

/** The whole of it (see the file's head); `follows` says what a press does. */
export const livePreview = [
	MISSING,
	PREVIEW,
	EditorView.domEventHandlers({
		mousedown: (event, view) => {
			const link = event.target instanceof Element ? event.target.closest(".cm-note-link") : null;
			if (link === null || event.button !== 0 || event.shiftKey || event.altKey) return false;
			const at = view.posAtDOM(link);
			if (linesWorkedOn(view)(at, at) && !event.metaKey && !event.ctrlKey) return false;
			event.preventDefault();
			return follow(view.state, at);
		},
	}),
	Prec.high(keymap.of([{ key: "Mod-Enter", run: ({ state }) => follow(state, state.selection.main.head) }])),
	EditorView.theme({
		".cm-note-link": { color: "var(--semantic-color-text-link)", cursor: "pointer" },
		".cm-note-missing": { opacity: "0.65", textDecoration: "underline dotted" },
		".cm-note-h1": { fontSize: "1.6em", fontWeight: "bold" },
		".cm-note-h2": { fontSize: "1.35em", fontWeight: "bold" },
		".cm-note-h3": { fontSize: "1.2em", fontWeight: "bold" },
		".cm-note-h4, .cm-note-h5, .cm-note-h6": { fontWeight: "bold" },
	}),
];
