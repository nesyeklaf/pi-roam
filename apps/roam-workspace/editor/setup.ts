// CodeMirror as the editor uses it: what it can do, its colours and look in Pi Roam's design tokens, a language by a
// file's name, and the completions and problems of the language services plugins add (`LanguageServices`).

import {
	autocompletion,
	type CompletionContext,
	closeBrackets,
	closeBracketsKeymap,
	completeAnyWord,
	completionKeymap,
} from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import {
	bracketMatching,
	foldGutter,
	foldKeymap,
	HighlightStyle,
	indentOnInput,
	syntaxHighlighting,
} from "@codemirror/language";
import { linter, lintKeymap } from "@codemirror/lint";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import {
	drawSelection,
	EditorView,
	highlightActiveLine,
	highlightActiveLineGutter,
	keymap,
	lineNumbers,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import type { LanguageService } from "../contract.web.ts";

/** Whether the person may write; reconfigured as it changes. */
export const WRITABLE = new Compartment();
/** The comparison with another text, while one shows. */
export const COMPARISON = new Compartment();
/** The editor's words: its name for a screen reader and the search panel's; reconfigured with the page's language. */
export const WORDS = new Compartment();
/** The language services for the file; reconfigured as plugins come and go. */
export const SERVICES = new Compartment();
/** What a note of a vault gets beside; reconfigured as its vault comes and goes. */
export const NOTES = new Compartment();
/** What the component listens with: another one at each mount. */
export const LISTENER = new Compartment();

/** The editor for file `name`. */
export function editorSetup(name: string): Extension {
	return [
		// Lines split at `\n` alone, so a lone `\r` stays the character it is.
		EditorState.lineSeparator.of("\n"),
		WRITABLE.of([]),
		WORDS.of([]),
		SERVICES.of([]),
		LISTENER.of([]),
		NOTES.of([]),
		COMPARISON.of([]),
		lineNumbers(),
		highlightActiveLineGutter(),
		highlightActiveLine(),
		foldGutter(),
		history(),
		drawSelection(),
		indentOnInput(),
		bracketMatching(),
		closeBrackets(),
		highlightSelectionMatches(),
		search({ top: true }),
		autocompletion(),
		// A word of the text completes in every language, beside the language's own.
		EditorState.languageData.of(() => [{ autocomplete: completeAnyWord }]),
		languageOf(name),
		syntaxHighlighting(COLOURS),
		keymap.of([
			...closeBracketsKeymap,
			...defaultKeymap,
			...searchKeymap,
			...historyKeymap,
			...foldKeymap,
			...completionKeymap,
			...lintKeymap,
			// Tab indents; Escape then Tab leaves the editor, as CodeMirror has it for keyboard users.
			indentWithTab,
		]),
		LOOK,
	];
}

/** The language of file `name`, by its extension; none for one CodeMirror has no package for here. */
export function languageOf(name: string): Extension {
	switch (name.slice(name.lastIndexOf(".") + 1).toLowerCase()) {
		case "ts":
		case "mts":
		case "cts":
			return javascript({ typescript: true });
		case "tsx":
			return javascript({ typescript: true, jsx: true });
		case "js":
		case "mjs":
		case "cjs":
		case "jsx":
			return javascript({ jsx: true });
		case "json":
		case "jsonc":
			return json();
		case "css":
			return css();
		case "html":
		case "htm":
		case "vue":
		case "svelte":
			return html();
		case "md":
		case "markdown":
		case "mdx":
			return markdown();
		case "py":
			return python();
		default:
			return [];
	}
}

/** The completions and problems of `services` for the file at `path`: what a language server's plugin plugs into. */
export function servicesOf(services: readonly LanguageService[], path: string): Extension {
	return services
		.filter((service) => service.takes(path))
		.map(({ complete, problems }) => [
			complete === undefined ? [] : completionsOf(complete, path),
			problems === undefined
				? []
				: linter(async (view) => [...(await problems({ path, text: view.state.doc.toString() }))], { delay: 600 }),
		]);
}

function completionsOf(complete: NonNullable<LanguageService["complete"]>, path: string): Extension {
	// One source for as long as the service is there: CodeMirror knows a running one by its identity, and another one at
	// each look would never be done.
	const data = [
		{
			autocomplete: async ({ state, pos }: CompletionContext) => {
				const found = await complete({ path, text: state.doc.toString(), offset: pos });
				return found === undefined ? null : { from: found.from, options: [...found.options] };
			},
		},
	];
	return EditorState.languageData.of(() => data);
}

const code = (name: string) => `var(--semantic-color-text-code-${name})`;

const COLOURS = HighlightStyle.define([
	{ tag: [tags.keyword, tags.modifier, tags.operatorKeyword, tags.heading], color: code("keyword") },
	{ tag: [tags.string, tags.special(tags.string), tags.regexp, tags.monospace], color: code("string") },
	{ tag: [tags.comment, tags.meta], color: code("comment") },
	{ tag: [tags.number, tags.bool, tags.null, tags.atom], color: code("number") },
	{ tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: code("function") },
	{ tag: [tags.typeName, tags.className, tags.tagName, tags.attributeName], color: code("type") },
	{ tag: [tags.punctuation, tags.operator, tags.processingInstruction], color: code("punctuation") },
	{ tag: [tags.link, tags.url], color: "var(--semantic-color-text-link)" },
	{ tag: tags.strong, fontWeight: "bold" },
	{ tag: tags.emphasis, fontStyle: "italic" },
	{ tag: tags.strikethrough, textDecoration: "line-through" },
	{ tag: tags.invalid, color: "var(--semantic-color-text-negative)" },
]);

const tint = (colour: string, share: number) => `color-mix(in srgb, ${colour} ${share}%, transparent)`;
const TEXT = "var(--semantic-color-text-primary)";
const ACCENT = "var(--semantic-color-text-link)";
const SURFACE_COLOUR = "var(--semantic-color-background-canvas)";

const LOOK = EditorView.theme({
	"&": { height: "100%", color: TEXT, backgroundColor: "transparent" },
	"&.cm-focused": { outline: "none" },
	".cm-content, .cm-line, .cm-gutters": {
		fontFamily: "var(--semantic-typography-code-primary-font-family)",
		fontSize: "var(--semantic-typography-code-primary-font-size)",
		lineHeight: "var(--semantic-typography-code-primary-line-height)",
	},
	".cm-content": { caretColor: TEXT, minHeight: "100%" },
	".cm-cursor": { borderLeftColor: TEXT },
	".cm-scroller": { overflow: "auto" },
	".cm-gutters": { backgroundColor: "transparent", border: "none", color: "var(--semantic-color-text-secondary)" },
	".cm-activeLine, .cm-activeLineGutter": { backgroundColor: tint(TEXT, 5) },
	"&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
		backgroundColor: tint(ACCENT, 25),
	},
	".cm-selectionMatch": { backgroundColor: tint(ACCENT, 15) },
	".cm-searchMatch": { backgroundColor: tint(ACCENT, 20), outline: `1px solid ${tint(ACCENT, 50)}` },
	".cm-panels, .cm-tooltip": {
		backgroundColor: SURFACE_COLOUR,
		color: TEXT,
		border: `1px solid ${tint(TEXT, 15)}`,
	},
	".cm-panel.cm-search": {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: "4px",
		padding: "6px 28px 6px 8px",
	},
	".cm-panel.cm-search br": { display: "none" },
	".cm-textfield": {
		background: "transparent",
		color: TEXT,
		border: `1px solid ${tint(TEXT, 25)}`,
		borderRadius: "4px",
	},
	".cm-button": {
		background: tint(TEXT, 8),
		color: TEXT,
		border: `1px solid ${tint(TEXT, 15)}`,
		borderRadius: "4px",
	},
	".cm-chunkButtons button[name=accept], .cm-chunkButtons button[name=reject]": {
		color: TEXT,
		background: tint(TEXT, 8),
		border: `1px solid ${tint(TEXT, 20)}`,
	},
	".cm-changedLine": { backgroundColor: tint("var(--semantic-color-text-positive)", 12) },
	".cm-deletedChunk": { backgroundColor: tint("var(--semantic-color-text-negative)", 12) },
});
