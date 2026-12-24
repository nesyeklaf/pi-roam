// One file open in the editor on this page: its text as the person has it, the text it started from, and what became of
// the file meanwhile. No React and no server here: the editor's component feeds it (`disk`, `saved`) and draws it.
//
// What the person typed is never replaced by what came to the disk. A change of the disk is taken over when nothing is
// unsaved, merged when it touches other lines (`merge.ts`), and else shown as a conflict the person settles.

import { EditorState, type Extension, Text, Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { changed, merged } from "./merge.ts";

/** What became of the file on the disk that the person has to settle. */
export type Trouble =
	| { readonly kind: "none" }
	| { readonly kind: "gone" }
	| { readonly kind: "conflict"; readonly text: string; readonly hash: string };

/** What the page shows of a buffer; a new object at each change. */
export type BufferShown = {
	readonly dirty: boolean;
	readonly trouble: Trouble;
	/** A change of the disk was merged into unsaved text since the last save. */
	readonly merged: boolean;
	/** The lines selected, and the caret's place. */
	readonly from: number;
	readonly to: number;
	readonly selecting: boolean;
	readonly line: number;
	readonly column: number;
};

/** What a buffer needs to be itself again after a reload: what it started from and what was typed. */
export type Draft = { readonly base: string; readonly hash: string | null; readonly text: string };

/** Marks a change that came from the disk: no typing of the person's. */
const NOT_TYPED = [Transaction.addToHistory.of(false), Transaction.remote.of(true)];

/** A file open in the editor (see the file's head). */
export class FileBuffer {
	/** The editor's state: the view's while one shows it. */
	#state: EditorState;
	#view: EditorView | undefined;
	#base: Text;
	#hash: string | null;
	/** Whether the file ends its lines with `\r\n`: the editor holds `\n` alone, a save writes them back. */
	readonly #windows: boolean;
	#shown: BufferShown;
	readonly #listeners = new Set<() => void>();
	/** The first place in sight, kept while no view shows it. */
	top = 0;
	/** Saves this buffer; set while its editor is there. */
	save: (() => void) | undefined;
	/** Shows or hides its changes since the last commit; set while its editor is there. */
	compare: (() => void) | undefined;

	/** A buffer of `text`, read when the disk's hash was `hash` (`null`: no file yet), with `extensions`. */
	constructor(text: string, hash: string | null, extensions: Extension, draft?: Draft) {
		const from = draft?.base ?? text;
		this.#windows = /\r\n/.test(from) && !/(^|[^\r])\n/.test(from);
		this.#base = this.#read(from);
		this.#hash = draft === undefined ? hash : draft.hash;
		this.#state = EditorState.create({ doc: this.#read(draft?.text ?? text), extensions });
		this.#shown = this.#look({ kind: "none" }, false);
		// What came to the disk since the draft was kept.
		if (draft !== undefined && draft.hash !== hash) this.disk(hash === null ? null : text, hash);
	}

	/** The hash of what the text started from. */
	get hash(): string | null {
		return this.#hash;
	}

	get state(): EditorState {
		return this.#view?.state ?? this.#state;
	}

	/** The view showing it, if one does. */
	get view(): EditorView | undefined {
		return this.#view;
	}

	readonly read = (): BufferShown => this.#shown;

	readonly subscribe = (listener: () => void): (() => void) => {
		this.#listeners.add(listener);
		return () => void this.#listeners.delete(listener);
	};

	/** The text as a save writes it. */
	text(): string {
		return this.#written(this.state.doc);
	}

	/** Puts the caret and the first place in sight where they were, as far as the text still goes. */
	restore(caret: number, top: number): void {
		const end = this.#state.doc.length;
		this.top = Math.min(top, end);
		this.#dispatch(this.state.update({ selection: { anchor: Math.min(caret, end) } }));
		this.edited();
	}

	/** What a reload needs, or `undefined` when nothing is unsaved. */
	draft(): Draft | undefined {
		if (!this.#shown.dirty) return undefined;
		return { base: this.#written(this.#base), hash: this.#hash, text: this.text() };
	}

	/** `view` shows the buffer from now on. */
	attach(view: EditorView): void {
		this.#view = view;
	}

	/** `view` shows it no more: its state stays here, its undo steps too. */
	detach(view: EditorView): void {
		if (this.#view !== view) return;
		this.#state = view.state;
		this.#view = undefined;
	}

	/** The view's text or selection changed. */
	edited(): void {
		this.#tell(this.#shown.trouble, this.#shown.merged);
	}

	/** The disk now holds `text` with `hash` (`null`: nothing is there). */
	disk(text: string | null, hash: string | null): void {
		if (hash === this.#hash && this.#shown.trouble.kind === "none") return;
		if (text === null || hash === null) {
			this.#tell({ kind: "gone" }, false);
			return;
		}
		const theirs = this.#read(text);
		const mine = this.state.doc;
		const typed = !mine.eq(theirs) && !mine.eq(this.#base);
		const result = typed ? merged(this.#base, mine, theirs) : undefined;
		if (result?.kind === "conflict") {
			this.#tell({ kind: "conflict", text, hash }, false);
			return;
		}
		this.#base = theirs;
		this.#hash = hash;
		if (!mine.eq(theirs)) this.#change(result?.changes ?? changed(mine, theirs));
		this.#tell({ kind: "none" }, typed);
	}

	/** `text` was written: the disk's hash is `hash`. What was typed since stays unsaved. */
	saved(text: string, hash: string): void {
		this.#base = this.#read(text);
		this.#hash = hash;
		this.#tell({ kind: "none" }, false);
	}

	/** Gives up what is unsaved, one undo away. */
	discard(): void {
		const { state } = this;
		this.#dispatch(state.update({ changes: [...changed(state.doc, this.#base)] }));
		this.edited();
	}

	/** `text` of a file as the editor holds it, to compare with. */
	held(text: string): Text {
		return this.#read(text);
	}

	/** Settles a conflict with the disk's text: the person's own goes, one undo away. */
	takeTheirs(): void {
		const { trouble } = this.#shown;
		if (trouble.kind !== "conflict") return;
		const theirs = this.#read(trouble.text);
		this.#base = theirs;
		this.#hash = trouble.hash;
		const { state } = this;
		this.#dispatch(state.update({ changes: [...changed(state.doc, theirs)] }));
		this.#tell({ kind: "none" }, false);
	}

	/** Settles it with the text as it is here: the person saw what the disk holds, so the next save may replace it. */
	keepMine(): void {
		const { trouble } = this.#shown;
		if (trouble.kind === "gone") this.#hash = null;
		if (trouble.kind === "conflict") {
			this.#base = this.#read(trouble.text);
			this.#hash = trouble.hash;
		}
		this.#tell({ kind: "none" }, false);
	}

	#change(changes: Parameters<EditorState["changes"]>[0]): void {
		this.#dispatch(this.state.update({ changes, annotations: NOT_TYPED }));
	}

	#dispatch(transaction: Transaction): void {
		if (this.#view === undefined) this.#state = transaction.state;
		else this.#view.dispatch(transaction);
	}

	#tell(trouble: Trouble, wasMerged: boolean): void {
		this.#shown = this.#look(trouble, wasMerged);
		for (const listener of [...this.#listeners]) listener();
	}

	#look(trouble: Trouble, wasMerged: boolean): BufferShown {
		const { doc, selection } = this.state;
		const { from, to, head, empty } = selection.main;
		const caret = doc.lineAt(head);
		return {
			// A file that is gone is unsaved until it is written again.
			dirty: trouble.kind === "gone" || this.#hash === null || !doc.eq(this.#base),
			trouble,
			merged: wasMerged,
			from: doc.lineAt(from).number,
			to: doc.lineAt(to).number,
			selecting: !empty,
			line: caret.number,
			column: head - caret.from + 1,
		};
	}

	#read(text: string): Text {
		return Text.of((this.#windows ? text.replaceAll("\r\n", "\n") : text).split("\n"));
	}

	#written(doc: Text): string {
		return doc.sliceString(0, doc.length, this.#windows ? "\r\n" : "\n");
	}
}
