// What the editor adds for a note of a vault: Obsidian's Markdown, the live preview, `[[` and `#` completed from the vault,
// and links followed: to a note, made when it isn't there yet, to a file, a `workspace://` address or the web.

import type { CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import { commonmarkLanguage, markdown } from "@codemirror/lang-markdown";
import { EditorState, type Extension, Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { Context, SessionId } from "@earendil-works/pi-roam/v1";
import { useAction, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { opening } from "../context/ref-web.tsx";
import type { FileBuffer } from "../editor/buffer.ts";
import { type FileAt, fileKey, openFiles } from "../editor/open-files.ts";
import { useWorkspace } from "../editor/workspace-context.ts";
import { messages } from "../messages.ts";
import { type Followed, follows, livePreview, setMissing } from "./live-preview.ts";
import { NOTE_GRAMMAR } from "./note-grammar.ts";
import { localDay } from "./note-text.ts";
import { NotesShown, notesView } from "./notes-shown.ts";
import { noteOf, type PageVault, revisionOf, vaultsNow } from "./vaults-now.ts";

type Calls = Pick<PageVault, "read" | "write">;

/** What the editor of `file` adds, and what went wrong with a link; nothing for a file that is no note. */
export function useNoteEditing(
	session: SessionId,
	file: FileAt,
	buffer: FileBuffer,
): { readonly extension: Extension; readonly error: string | undefined } {
	const { t } = useMessages(messages);
	const vaults = useSyncExternalStore(vaultsNow.subscribe, vaultsNow.all);
	const note = useMemo(() => noteOf(vaults, file), [vaults, file]);
	const path = note !== undefined && /\.md$/i.test(note.path) ? note.path : undefined;
	const vault = path === undefined ? undefined : note?.vault;
	const { overlap, error } = useAction();
	const [said, setSaid] = useState<string>();
	const side = useSessionSide();
	const around = useWorkspace();
	const [, setShown] = usePageSlot(NotesShown, session);
	const act = async (to: Followed, ctx: Context): Promise<string | undefined> => {
		if (vault === undefined || path === undefined || side === undefined) return undefined;
		switch (to.kind) {
			case "tag":
				setShown((before) => ({ ...before, vault: vault.vault, view: "notes", query: `tag:${to.tag}` }));
				around?.open(notesView(), { focus: true });
				return undefined;
			case "address": {
				const open = opening(to.url, around?.location);
				if (open !== undefined) open(side);
				else if (/^(?:https?|mailto):/i.test(to.url)) window.open(to.url, "_blank", "noopener,noreferrer");
				else return t("linkNotOpened");
				return undefined;
			}
			case "note": {
				const { target, part } = to;
				const found = await vault.read.resolve({ target, part, from: path }, ctx);
				if (found !== null) {
					const at = { machine: vault.machine, path: found.full };
					if (found.line !== null) openFiles.reveal(fileKey(at), { line: found.line });
					side.open(FilePane, at, { pending: true });
					return undefined;
				}
				if (vault.write === undefined) return t("noteGone");
				// A new note goes where its link says from the vault's folder, as Obsidian does unless told otherwise.
				const made = await vault.write.make(
					{ note: { kind: "note", path: target, text: "" }, today: localDay(new Date()) },
					ctx,
				);
				side.open(FilePane, { machine: vault.machine, path: made.full });
				return undefined;
			}
		}
	};
	// The press as this render has it: the extension stays the same one, or the note would be read anew at each change.
	const pressed = useRef(act);
	useEffect(() => {
		pressed.current = act;
	});
	const calls = useRef<Calls>(undefined);
	useEffect(() => {
		calls.current = vault;
	});
	const known = vault !== undefined;
	const extension = useMemo((): Extension => {
		if (!known) return [];
		const complete = (context: CompletionContext) => {
			const read = calls.current?.read;
			return read === undefined ? null : completed(context, path ?? "", (ask) => overlap((ctx) => ask(read, ctx)));
		};
		const data = [{ autocomplete: complete }];
		return [
			// Before the language by the file's name.
			Prec.high(markdown({ base: commonmarkLanguage, extensions: NOTE_GRAMMAR })),
			EditorState.languageData.of(() => data),
			EditorView.lineWrapping,
			livePreview,
			follows.of((to) => {
				setSaid(undefined);
				void overlap((ctx) => pressed.current(to, ctx)).then((done) => done.kind === "done" && setSaid(done.value));
			}),
		];
	}, [known, path, overlap]);
	const read = vault?.read;
	const revision = revisionOf(vault);
	useEffect(() => {
		if (read === undefined || path === undefined || revision === 0) return;
		let left = false;
		void overlap((ctx) => read.note({ path }, ctx)).then((found) => {
			if (left || found.kind !== "done" || found.value === null) return;
			const missing = found.value.outgoing
				.filter((link) => link.path === null)
				.map(({ target }) => target.toLowerCase());
			buffer.view?.dispatch({ effects: setMissing.of(new Set(missing)) });
		});
		return () => {
			left = true;
		};
	}, [read, path, revision, buffer, overlap]);
	return { extension, error: error ?? said };
}

type Read = PageVault["read"];
type Asked = <T>(
	ask: (read: Read, ctx: Context) => Promise<T>,
) => Promise<{ readonly kind: string; readonly value?: T }>;

/** A link's target after `[[`, its heading after `#`, or a tag's name. */
async function completed(context: CompletionContext, path: string, asked: Asked): Promise<CompletionResult | null> {
	const link = context.matchBefore(/\[\[[^[\]|\n]*$/);
	if (link !== null) {
		const written = link.text.slice(2);
		const hash = written.indexOf("#");
		if (hash >= 0) {
			const headings = await asked(async (read, ctx) => {
				const at = await read.resolve({ target: written.slice(0, hash), part: "", from: path }, ctx);
				return at === null ? [] : ((await read.note({ path: at.path }, ctx))?.headings ?? []);
			});
			return {
				from: link.from + 2 + hash + 1,
				options: (headings.value ?? []).map(({ text }) => ({ label: text, apply: closing })),
				validFor: /^[^[\]|\n]*$/,
			};
		}
		const names = await asked((read, ctx) => read.names({}, ctx));
		return {
			from: link.from + 2,
			options: (names.value ?? []).flatMap(({ link: label, path: detail, aliases }) => [
				{ label, detail, apply: closing },
				...aliases.map((alias) => ({
					label: alias,
					detail,
					apply: (view: EditorView, _of: unknown, from: number, to: number) =>
						close(view, `${label}|${alias}`, from, to),
				})),
			]),
			validFor: /^[^[\]|#\n]*$/,
		};
	}
	const tag = context.matchBefore(/(?:^|\s)#[\p{L}\p{N}_/-]+$/u);
	if (tag === null) return null;
	const tags = await asked((read, ctx) => read.tags({}, ctx));
	return {
		from: tag.from + tag.text.indexOf("#") + 1,
		options: (tags.value ?? []).map(({ tag: label, notes }) => ({ label, detail: String(notes) })),
		validFor: /^[\p{L}\p{N}_/-]*$/u,
	};
}

function closing(view: EditorView, { label }: { readonly label: string }, from: number, to: number): void {
	close(view, label, from, to);
}

/** Puts `text` in a link and the caret behind the link's end, which may be there already. */
function close(view: EditorView, text: string, from: number, to: number): void {
	const end = view.state.sliceDoc(to, to + 2) === "]]" ? to + 2 : to;
	view.dispatch({
		changes: { from, to: end, insert: `${text}]]` },
		selection: { anchor: from + text.length + 2 },
		userEvent: "input.complete",
	});
}
